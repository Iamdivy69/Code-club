import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import Papa from 'papaparse';
import { z } from 'zod';
import { newPassword } from '../../auth/account-state.js';
import { requireAdmin } from '../../auth/rbac.js';
import { AppError } from '../../errors.js';
import { rosterAddress, rosterByteLimit } from '../placement/cohort-roster.js';
import type { PracticeOptions } from '../practice/routes.js';
import { recordPracticeAudit } from './audit.js';
import { lockAdminScope, lockUniversity, missing, selectedUniversity, userScope } from './scope.js';

const rowLimit = 2_000;
const columns = {
  students: ['name', 'email', 'registerNumber', 'degree', 'batch', 'password'],
  teachers: ['name', 'email', 'department', 'password'],
} as const;
const kindInput = z.object({ kind: z.enum(['students', 'teachers']) });
const input = z.strictObject({
  csv: z.string(), universityId: z.uuid().optional(),
  fileName: z.string().trim().min(1).max(255).regex(/^[^\u0000-\u001f/\\]+$/).default('accounts.csv'),
});
const required = (length: number) => z.string().trim().min(1).max(length);
const temporaryPassword = z.string().transform((value) => value.trim() ? value : '').pipe(z.union([z.literal(''), newPassword]));
const common = z.object({ name: required(100), email: rosterAddress, password: temporaryPassword });
const student = common.extend({ registerNumber: required(50), degree: required(100), batch: required(20) });
const teacher = common.extend({ department: required(100) });

type Kind = keyof typeof columns;
type Data = z.infer<typeof student> | z.infer<typeof teacher>;
type Row = { row: number; data: Data };
type Failure = { row: number; email: string; error: string };
type Batch = { rows: Row[]; invalid: Failure[] };
type Prepared = Row & { passwordHash: string; temporaryPassword?: string };

function invalidFile(message: string): never {
  throw new AppError(400, 'CSV_PARSE_ERROR', message);
}

function parseCsv(kind: Kind, source: string): Batch {
  if (source.includes('\0') || Buffer.byteLength(source) > rosterByteLimit) invalidFile('Choose a UTF-8 CSV file under 2 MB.');
  const batch: Batch = { rows: [], invalid: [] };
  const requiredColumns = columns[kind];
  const csv = source.replace(/^\uFEFF/, '');
  let headers: string[] | undefined;
  let currentLine = 1, previous = 0, count = 0;
  Papa.parse<string[]>(csv, {
    delimiter: ',',
    step(result) {
      const row = currentLine;
      currentLine += csv.slice(previous, result.meta.cursor).match(/\r\n|\n|\r/g)?.length ?? 0;
      previous = result.meta.cursor;
      const values = result.data;
      if (result.errors.some(({ code }) => code === 'MissingQuotes')) invalidFile('The CSV contains an unclosed quoted field.');
      if (values.length === 1 && !values[0]?.trim() && !result.errors.length) return;
      if (!headers) {
        headers = values.map((value) => value.trim());
        if (result.errors.length || headers.length !== requiredColumns.length ||
            !requiredColumns.every((name) => headers!.includes(name))) {
          invalidFile('Use the CSV template for this account type.');
        }
        return;
      }
      if (++count > rowLimit) invalidFile('The CSV exceeds 2,000 rows.');
      const record = Object.fromEntries(headers.map((name, i) => [name, values[i] ?? '']));
      const parsed = (kind === 'students' ? student : teacher).safeParse(record);
      const email = rosterAddress.safeParse(record.email).data ?? '';
      if (result.errors.length || values.length !== headers.length) {
        batch.invalid.push({ row, email, error: 'The row has invalid quoting or the wrong number of fields.' });
      } else if (!parsed.success) {
        const fields = [...new Set(parsed.error.issues.map(({ path }) => path[0]))].join(', ');
        batch.invalid.push({ row, email, error: 'Check the following fields: ' + fields + '.' });
      } else {
        batch.rows.push({ row, data: parsed.data });
      }
    },
  });
  if (!count) invalidFile('Add at least one account row.');
  return batch;
}

function roleFor(kind: Kind) {
  return kind === 'students' ? 'STUDENT' as const : 'TEACHER' as const;
}

async function validate<T extends Row>(db: Prisma.TransactionClient, kind: Kind, universityId: string, rows: T[], errors: Failure[]) {
  const school = await db.university.findUnique({
    where: { id: universityId, isActive: true }, select: { emailDomains: true, maxStudents: true, maxTeachers: true },
  });
  if (!school) missing('University');
  const role = roleFor(kind);
  const limit = role === 'STUDENT' ? school.maxStudents : school.maxTeachers;
  const accounts = await db.user.findMany({
    where: { email: { in: rows.map(({ data }) => data.email), mode: 'insensitive' } }, select: { email: true },
  });
  const registers = kind === 'students' ? await db.student.findMany({
    where: { universityId, registerNumber: { in: rows.flatMap(({ data }) => 'registerNumber' in data ? [data.registerNumber] : []) } },
    select: { registerNumber: true },
  }) : [];
  const used = limit === null ? 0 : await db.user.count({ where: { ...userScope({ universityId }), role } });
  const domains = new Set(school.emailDomains.map((domain) => domain.trim().toLowerCase()));
  const existing = new Set(accounts.map(({ email }) => email.toLowerCase()));
  const usedRegisters = new Set(registers.map(({ registerNumber }) => registerNumber));
  const emails = new Set<string>();
  const valid: T[] = [];
  const invalid = [...errors];
  for (const row of rows) {
    const { email } = row.data;
    const register = 'registerNumber' in row.data ? row.data.registerNumber : undefined;
    let error: string | undefined;
    if (domains.size && !domains.has(email.slice(email.lastIndexOf('@') + 1))) error = 'Email domain is outside the university.';
    else if (existing.has(email)) error = 'Email already exists.';
    else if (emails.has(email)) error = 'Duplicate email in this file.';
    else if (register && usedRegisters.has(register)) error = 'Register number is already in use.';
    else if (limit !== null && used + valid.length >= limit) error = 'University account limit reached.';
    if (error) invalid.push({ row: row.row, email, error });
    else {
      valid.push(row);
      if (register) usedRegisters.add(register);
    }
    emails.add(email);
  }
  invalid.sort((a, b) => a.row - b.row);
  return { valid, invalid };
}

async function prepare(rows: Row[]) {
  const prepared: Prepared[] = [];
  // Temporary credentials must be replaced at sign-in. Keep bcrypt work bounded but parallel.
  for (let offset = 0; offset < rows.length; offset += 8) {
    const batch = await Promise.all(rows.slice(offset, offset + 8).map(async (row) => {
      const temporaryPassword = row.data.password ? undefined : randomBytes(24).toString('hex');
      const passwordHash = await bcrypt.hash(temporaryPassword ?? row.data.password, 10);
      return { ...row, passwordHash, temporaryPassword };
    }));
    prepared.push(...batch);
  }
  return prepared;
}

function previewData({ password: _password, ...data }: Data) { return data; }

export const adminBulkRoutes: FastifyPluginAsync<Omit<PracticeOptions, 'execute'>> = async (app, { db, authenticate }) => {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  let importing = false;

  app.get('/bulk/:kind/template', async (request, reply) => {
    await requireAdmin(db, (await authenticate(request)).id);
    const { kind } = kindInput.parse(request.params);
    return reply.type('text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="' + kind + '_import_template.csv"')
      .send(columns[kind].join(',') + '\r\n');
  });

  app.post('/bulk/:kind/validate-csv', { bodyLimit: rosterByteLimit }, async (request) => {
    const scope = await requireAdmin(db, (await authenticate(request)).id);
    const { kind } = kindInput.parse(request.params);
    const { csv, universityId: requested } = input.parse(request.body);
    const universityId = selectedUniversity(scope, requested);
    const batch = parseCsv(kind, csv);
    const { valid, invalid } = await validate(db, kind, universityId, batch.rows, batch.invalid);
    return {
      valid: valid.map(({ row, data }) => ({ ...previewData(data), row })), invalid,
      summary: { total: valid.length + invalid.length, valid: valid.length, invalid: invalid.length },
    };
  });

  app.post('/bulk/:kind/upload-csv', { bodyLimit: rosterByteLimit, config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (request, reply) => {
    const started = Date.now();
    const actor = (await authenticate(request)).id;
    const scope = await requireAdmin(db, actor);
    const { kind } = kindInput.parse(request.params);
    const { csv, fileName, universityId: requested } = input.parse(request.body);
    const universityId = selectedUniversity(scope, requested);
    const batch = parseCsv(kind, csv);
    if (importing) throw new AppError(429, 'IMPORT_BUSY', 'An account import is in progress. Try again shortly.');
    importing = true;
    try {
      const first = await validate(db, kind, universityId, batch.rows, batch.invalid);
      const prepared = await prepare(first.valid);
      const result = await db.$transaction(async (tx) => {
        // Cross-replica guard: the process-local `importing` flag only protects one instance.
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'practice-bulk-import:' + universityId}, 0))`;
        await lockUniversity(tx, universityId);
        if (selectedUniversity(await lockAdminScope(tx, actor), requested) !== universityId) missing('University');
        const { valid, invalid: failed } = await validate(tx, kind, universityId, prepared, first.invalid);
        const now = new Date();
        const created = await tx.user.createManyAndReturn({
          data: [...valid].sort((a, b) => a.data.email.localeCompare(b.data.email)).map(({ data, passwordHash }) => ({
            name: data.name, email: data.email, passwordHash, role: roleFor(kind), emailVerified: true,
            emailVerifiedAt: now, mustResetPassword: true, approvalStatus: 'APPROVED', approvedAt: now, approvedBy: actor,
          })),
          select: { id: true, email: true }, skipDuplicates: true,
        });
        const ids = new Map(created.map(({ email, id }) => [email, id]));
        const students: Prisma.StudentCreateManyInput[] = [];
        const teachers: Prisma.TeacherCreateManyInput[] = [];
        const success = [];
        for (const { row, data, temporaryPassword } of valid) {
          const userId = ids.get(data.email);
          if (!userId) {
            failed.push({ row, email: data.email, error: 'Email already exists.' });
            continue;
          }
          if ('registerNumber' in data) {
            students.push({ userId, universityId, registerNumber: data.registerNumber, degree: data.degree, batch: data.batch });
          } else teachers.push({ userId, universityId, department: data.department });
          success.push({ row, userId, name: data.name, email: data.email, ...(temporaryPassword && { temporaryPassword }) });
        }
        await tx.student.createMany({ data: students });
        await tx.teacher.createMany({ data: teachers });
        failed.sort((a, b) => a.row - b.row);
        const summary = { total: success.length + failed.length, successful: success.length, failed: failed.length };
        const record = await tx.bulkImport.create({
          data: { ...summary, createdBy: actor, universityId, fileName, failedRows: failed,
            status: failed.length ? 'completed_with_errors' : 'completed', durationMs: Date.now() - started, requestId: request.id },
          select: { id: true },
        });
        await recordPracticeAudit(tx, actor, 'ADMIN_BULK_IMPORT', {
          id: record.id, type: 'BulkImport', label: fileName, universityId, state: roleFor(kind),
        });
        return { importId: record.id, success, failed, summary, mustResetPassword: true as const };
      }, { timeout: 15_000 });
      return reply.code(201).send(result);
    } finally {
      importing = false;
    }
  });
};
