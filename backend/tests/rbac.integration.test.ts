import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { requireApprovedTeacher, requireTeacherOrAdmin } from '../src/auth/rbac.js';
import { createDatabase } from '../src/database.js';

const connection = process.env.PRACTICE_TEST_DATABASE_URL;
const prefix = 'rbac-' + randomUUID();
const schoolA = randomUUID(), schoolB = randomUUID();
const classA = randomUUID(), classB = randomUUID();
const domainA = prefix + '.example.test', domainB = 'other-' + domainA;
const password = 'rbac-integration-password';
const base = '/api/practice/admin';
const studentHeader = 'name,email,registerNumber,degree,batch,password';
const teacherHeader = 'name,email,department,password';

describe.skipIf(!connection)('university RBAC with PostgreSQL', () => {
  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;
  type Actor = { id: string; email: string; token: string };
  let manager: Actor, otherManager: Actor, noScope: Actor, platform: Actor;
  let student: Actor, outsider: Actor, teacher: Actor, otherTeacher: Actor, unverified: Actor, pending: Actor;
  let passwordHash: string;
  const universityIds = [schoolA, schoolB];

  function login(email: string, value = password) {
    return app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: value } });
  }

  async function account(name: string, role: UserRole, universityId?: string, options: { verified?: boolean; pending?: boolean } = {}) {
    const email = prefix + '-' + name + '@' + (universityId === schoolB ? domainB : domainA);
    const row = await db.user.create({
      data: {
        name, email, role, passwordHash, emailVerified: options.verified ?? true,
        approvalStatus: options.pending ? 'PENDING' : 'APPROVED',
        ...(universityId && role === 'ADMIN' && { adminProfile: { create: { universityId } } }),
        ...(universityId && role === 'TEACHER' && { teacher: { create: { universityId } } }),
        ...(universityId && role === 'STUDENT' && { student: { create: {
          universityId, registerNumber: name, degree: 'Computing', batch: '2026',
        } } }),
      },
    });
    const auth = await login(email);
    expect(auth.statusCode).toBe(options.pending ? 401 : 200);
    return { id: row.id, email, token: auth.json().accessToken ?? '' };
  }

  beforeAll(async () => {
    const url = new URL(connection!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/practice_test') throw new Error('Use local practice_test.');
    db = createDatabase(connection!);
    passwordHash = await bcrypt.hash(password, 4);
    app = createApp(db, {
      NODE_ENV: 'test', PORT: 5010, DATABASE_URL: connection!, JWT_SECRET: 'university-rbac-test-signing-secret',
    }, async () => ({ status: 3, stdout: '', stderr: '', compileOutput: '', time: .01, memory: 1 }));
    await db.university.createMany({ data: [
      { id: schoolA, name: prefix + ' A', emailDomains: [domainA], maxStudents: 3, maxTeachers: 5 },
      { id: schoolB, name: prefix + ' B', emailDomains: [domainB] },
    ] });
    manager = await account('manager', 'ADMIN', schoolA);
    otherManager = await account('other-manager', 'ADMIN', schoolA);
    noScope = await account('no-scope', 'ADMIN');
    platform = await account('platform', 'SUPER_ADMIN');
    student = await account('learner', 'STUDENT', schoolA);
    outsider = await account('outsider', 'STUDENT', schoolB);
    teacher = await account('teacher', 'TEACHER', schoolA);
    otherTeacher = await account('other-teacher', 'TEACHER', schoolB);
    unverified = await account('unverified', 'TEACHER', schoolA, { verified: false });
    pending = await account('pending', 'TEACHER', schoolA, { pending: true });
    await db.class.createMany({ data: [
      { id: classA, name: 'University A', code: 'RBAC-A', degree: 'Computing', batch: '2026', universityId: schoolA, primaryTeacherId: teacher.id },
      { id: classB, name: 'University B', code: 'RBAC-B', degree: 'Computing', batch: '2026', universityId: schoolB, primaryTeacherId: otherTeacher.id },
    ] });
    await db.classStudent.createMany({ data: [
      { classId: classA, studentId: student.id }, { classId: classB, studentId: outsider.id },
    ] });
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    if (!db) return;
    const actors = (await db.user.findMany({ where: { email: { startsWith: prefix } }, select: { id: true } })).map(({ id }) => id);
    await db.auditLog.deleteMany({ where: { userId: { in: actors } } });
    await db.bulkImport.deleteMany({ where: { universityId: { in: universityIds } } });
    await db.class.deleteMany({ where: { universityId: { in: universityIds } } });
    await db.user.deleteMany({ where: { id: { in: actors } } });
    await db.university.deleteMany({ where: { id: { in: universityIds } } });
    await db.$disconnect();
  });

  type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  function request(method: Method, path: string, actor?: Actor, payload?: object) {
    return app.inject({ method, url: base + path, headers: actor ? { authorization: 'Bearer ' + actor.token } : {}, payload });
  }
  const userPath = (actor: Actor) => '/users/' + actor.id;
  const csv = (lines: string[]) => lines.join('\r\n');
  const email = (label: string) => prefix + '-' + label + '@' + domainA;

  it('refuses unauthenticated, non-admin, and unscoped admin requests for all management areas', async () => {
    for (const path of ['/users', '/classes', '/bulk/students/template', '/audit-logs', '/stats', '/stats/classes', '/accounts', '/audit']) {
      expect((await request('GET', path)).statusCode, path).toBe(401);
      for (const actor of [student, teacher, noScope]) expect((await request('GET', path, actor)).statusCode, path).toBe(403);
    }
    for (const path of ['/settings', '/problems', '/universities', '/admins']) {
      expect((await request('GET', path, manager)).statusCode, path).toBe(403);
    }
    expect((await request('GET', '/analytics', manager)).statusCode).toBe(200);
    expect((await request('GET', '/analytics', noScope)).statusCode).toBe(403);
    expect((await request('POST', '/universities', manager, { name: 'Denied' })).statusCode).toBe(403);
    expect((await request('POST', '/admins', manager, {})).statusCode).toBe(403);
    await expect(requireTeacherOrAdmin(db, manager.id)).resolves.toEqual({ universityId: schoolA });
    await expect(requireTeacherOrAdmin(db, platform.id)).resolves.toEqual({ universityId: '*' });
    await expect(requireTeacherOrAdmin(db, noScope.id)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('uses the database role for an already-issued access token', async () => {
    const stale = await account('stale-admin', 'ADMIN', schoolA);
    expect((await request('GET', '/users', stale)).statusCode).toBe(200);
    await db.user.update({ where: { id: stale.id }, data: { role: 'STUDENT' } });
    expect((await request('GET', '/users', stale)).statusCode).toBe(403);
    await db.user.update({ where: { id: stale.id }, data: { role: 'ADMIN' } });
    await db.adminProfile.delete({ where: { userId: stale.id } });
    expect((await request('GET', '/users', stale)).statusCode).toBe(403);
  });

  it('filters users and stats, conceals protected targets, and keeps platform-wide access', async () => {
    const response = await request('GET', '/users', manager);
    expect(response.statusCode).toBe(200);
    const ids = response.json().users.map((row: { userId: string }) => row.userId);
    expect(ids).toEqual(expect.arrayContaining([student.id, pending.id, teacher.id]));
    for (const target of [outsider, otherTeacher, otherManager, platform]) {
      expect(ids).not.toContain(target.id);
      for (const [method, suffix, body] of [
        ['GET', '', undefined], ['PUT', '', { name: 'Denied' }], ['PUT', '/role', { role: 'STUDENT' }],
        ['POST', '/approve', {}], ['PUT', '/reject', { reason: 'Denied' }], ['DELETE', '', undefined],
      ] as const) expect((await request(method, userPath(target) + suffix, manager, body)).statusCode, method + suffix).toBe(404);
      expect((await request('PATCH', '/accounts/' + target.id + '/access', manager, { access: 'suspended', reason: 'Denied' })).statusCode).toBe(404);
    }
    expect((await request('GET', '/accounts?before=' + outsider.id, manager)).statusCode).toBe(404);
    expect((await request('GET', '/users?universityId=' + schoolB, manager)).statusCode).toBe(404);
    expect((await request('GET', userPath(student), manager)).json()).toMatchObject({ userId: student.id, student: { university: { id: schoolA } } });
    expect((await request('GET', '/stats', manager)).json()).toMatchObject({
      total: 4, byRole: { STUDENT: 1, TEACHER: 3, ADMIN: 0, SUPER_ADMIN: 0 }, pendingApprovals: 1,
    });
    await db.student.create({ data: { userId: otherTeacher.id, universityId: schoolA, registerNumber: 'historic', degree: 'Test', batch: '2026' } });
    expect((await request('GET', userPath(otherTeacher), manager)).statusCode).toBe(404);
    const accounts = (await request('GET', '/accounts?role=TEACHER', manager)).json().accounts;
    expect(accounts.map((row: { id: string }) => row.id)).toContain(teacher.id);
    expect(accounts.map((row: { id: string }) => row.id)).not.toContain(otherTeacher.id);
    expect((await request('GET', userPath(outsider), platform)).statusCode).toBe(200);
    expect((await request('GET', '/settings', platform)).statusCode).toBe(200);
  });

  it('edits and deactivates users, revokes old sessions, and permits reactivation', async () => {
    expect((await request('PUT', userPath(student), manager, { name: 'Updated learner' })).json()).toMatchObject({ name: 'Updated learner' });
    expect((await request('PUT', userPath(student), manager, { emailVerified: true, role: 'ADMIN' })).statusCode).toBe(400);
    expect((await request('DELETE', userPath(student), manager)).statusCode).toBe(204);
    expect((await login(student.email)).statusCode).toBe(401);
    expect((await request('PUT', userPath(student), manager, { isActive: true })).json()).toMatchObject({ isActive: true });
    const stale = await app.inject({ url: '/api/auth/me', headers: { authorization: 'Bearer ' + student.token } });
    expect(stale.statusCode).toBe(401);
    student.token = (await login(student.email)).json().accessToken;
    expect(student.token).toBeTruthy();
    expect(await db.auditLog.count({ where: { eventType: 'ADMIN_DEACTIVATE_USER', resourceId: student.id } })).toBe(1);
  });

  it('locks teacher decisions and changes only between student and teacher roles', async () => {
    await expect(requireApprovedTeacher(db, pending.id)).rejects.toMatchObject({ statusCode: 403 });
    expect((await request('PUT', userPath(pending) + '/approve', manager, {})).json()).toMatchObject({ approvalStatus: 'APPROVED', approvedBy: manager.id });
    pending.token = (await login(pending.email)).json().accessToken;
    await expect(requireApprovedTeacher(db, pending.id)).resolves.toEqual({ universityId: schoolA });
    expect((await request('POST', userPath(pending) + '/reject', manager, { reason: 'Review needed' })).json())
      .toMatchObject({ approvalStatus: 'REJECTED', rejectionReason: 'Review needed', approvedAt: null });
    expect((await login(pending.email)).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/practice/placement/cohorts', headers: { authorization: 'Bearer ' + pending.token } })).statusCode).toBe(401);
    expect((await request('PUT', userPath(unverified) + '/approve', manager)).statusCode).toBe(200);
    await expect(requireTeacherOrAdmin(db, unverified.id)).rejects.toMatchObject({ statusCode: 403 });
    expect((await app.inject({ url: '/api/practice/placement/cohorts', headers: { authorization: 'Bearer ' + unverified.token } })).statusCode).toBe(403);
    expect((await request('POST', userPath(student) + '/approve', manager)).statusCode).toBe(409);
    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      expect((await request('PUT', userPath(student) + '/role', manager, { role })).statusCode).toBe(403);
    }
    expect((await request('PUT', userPath(student) + '/role', manager, { role: 'TEACHER' })).json())
      .toMatchObject({ role: 'TEACHER', approvalStatus: 'PENDING', teacher: { university: { id: schoolA } }, student: null });
    expect((await login(student.email)).statusCode).toBe(401);
    expect((await request('PUT', userPath(student) + '/role', manager, { role: 'STUDENT' })).json())
      .toMatchObject({ approvalStatus: 'APPROVED', student: { registerNumber: 'learner' }, teacher: null });
    student.token = (await login(student.email)).json().accessToken;
  });

  it('scopes classes and enrollments and allows assigning only eligible teachers in the same university', async () => {
    expect((await request('GET', '/classes', manager)).json().classes.map((row: { id: string }) => row.id)).toEqual([classA]);
    expect((await request('GET', '/classes?universityId=' + schoolB, manager)).statusCode).toBe(404);
    expect((await request('GET', '/stats/classes', manager)).json()).toMatchObject({ total: 1, active: 1, byDegree: { Computing: 1 } });
    expect((await request('GET', '/classes/' + classA, manager)).json().enrollments).toMatchObject([{ studentId: student.id }]);
    for (const [method, suffix, body] of [
      ['GET', '', undefined], ['PUT', '', { name: 'Denied' }],
      ['PUT', '/teacher', { teacherId: teacher.id }], ['DELETE', '', undefined],
    ] as const) expect((await request(method, '/classes/' + classB + suffix, manager, body)).statusCode).toBe(404);
    const input = { name: 'New class', code: 'ADD-RBAC', degree: 'Computing', batch: '2026', primaryTeacherId: teacher.id };
    expect((await request('POST', '/classes', manager, { ...input, universityId: schoolB })).statusCode).toBe(404);
    expect((await request('POST', '/classes', manager, { ...input, primaryTeacherId: otherTeacher.id })).statusCode).toBe(404);
    const created = await request('POST', '/classes', manager, input);
    expect(created.statusCode, created.body).toBe(201);
    const path = '/classes/' + created.json().id;
    expect((await request('POST', '/classes', manager, input)).statusCode).toBe(409);
    expect((await request('PUT', path, manager, { universityId: schoolB })).statusCode).toBe(400);
    expect((await request('PUT', path, manager, { name: 'Updated class' })).json()).toMatchObject({ name: 'Updated class' });
    for (const ineligible of [otherTeacher, pending, unverified, student]) {
      expect((await request('PUT', path + '/teacher', manager, { teacherId: ineligible.id })).statusCode).toBe(404);
    }
    const substitute = await account('substitute', 'TEACHER', schoolA);
    expect((await request('PUT', path + '/teacher', manager, { teacherId: substitute.id })).json()).toMatchObject({ primaryTeacher: { userId: substitute.id } });
    const cohort = (id: string, actor: Actor) => app.inject({
      url: '/api/practice/placement/cohorts/' + id, headers: { authorization: 'Bearer ' + actor.token },
    });
    expect((await cohort(classA, teacher)).json().roster).toMatchObject([{ id: student.id, solved: 0 }]);
    expect((await cohort(classB, teacher)).statusCode).toBe(404);
    expect((await cohort(created.json().id, teacher)).statusCode).toBe(404);
    expect((await cohort(created.json().id, substitute)).statusCode).toBe(200);
    const archives = await Promise.all([request('DELETE', path, manager), request('DELETE', path, otherManager)]);
    expect(archives.map((response) => response.json())).toEqual([{ success: true }, { success: true }]);
    expect(await db.class.findUniqueOrThrow({ where: { id: created.json().id } })).toMatchObject({ isActive: false });
    expect((await cohort(created.json().id, substitute)).json().cohort.archivedAt).toEqual(expect.any(String));
    expect((await request('GET', path, manager)).json()).toMatchObject({ isActive: false, archivedAt: expect.any(String) });
    expect((await request('PUT', path, manager, { isActive: true })).statusCode).toBe(409);
    expect((await request('GET', '/classes?isActive=true', manager)).json().classes.map((row: { id: string }) => row.id)).toEqual([classA]);
    expect(await db.auditLog.count({ where: { eventType: 'ADMIN_DELETE_CLASS', resourceId: created.json().id } })).toBe(1);
    expect((await request('GET', '/classes/' + classB, platform)).statusCode).toBe(200);
  });

  it('scopes audit by the university at write time, including platform administrator changes', async () => {
    expect((await request('PUT', userPath(outsider), platform, { name: 'University B learner' })).statusCode).toBe(200);
    const logs = (await request('GET', '/audit-logs?eventType=ADMIN_UPDATE_USER', manager)).json().logs;
    expect(logs).toEqual(expect.arrayContaining([expect.objectContaining({
      resourceId: student.id, metadata: expect.objectContaining({ universityId: schoolA }),
    })]));
    expect(logs.some((row: { resourceId: string }) => row.resourceId === outsider.id)).toBe(false);
    const other = (await request('GET', '/audit-logs?eventType=ADMIN_UPDATE_USER&userId=' + platform.id, platform)).json().logs
      .find((row: { resourceId: string }) => row.resourceId === outsider.id);
    expect(other).toBeDefined();
    expect((await request('GET', '/audit?before=' + other.id, manager)).statusCode).toBe(404);
    expect((await request('GET', '/audit?before=' + other.id, platform)).statusCode).toBe(200);
  });

  it('lets super admins create universities and provision one-university administrators', async () => {
    const response = await request('POST', '/universities', platform, {
      name: prefix + ' C', shortName: 'RBAC', emailDomains: ['NEW-' + domainA.toUpperCase()], maxStudents: 250, maxTeachers: 10,
    });
    expect(response.statusCode, response.body).toBe(201);
    const school = response.json();
    universityIds.push(school.id);
    expect(school).toMatchObject({ emailDomains: ['new-' + domainA], maxStudents: 250, maxTeachers: 10 });
    expect((await request('GET', '/universities', platform)).json()).toContainEqual(school);
    expect((await request('POST', '/universities', platform, { name: 'Conflict', emailDomains: [domainA] })).statusCode).toBe(409);
    const address = prefix + '-provisioned@new-' + domainA;
    const data = { universityId: school.id, name: 'Provisioned university admin', email: address, password };
    const created = await request('POST', '/admins', platform, data);
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ role: 'ADMIN', adminProfile: { university: { id: school.id } } });
    expect(created.body).not.toContain(password);
    expect((await request('POST', '/admins', platform, data)).statusCode).toBe(409);
    expect((await request('GET', '/admins', platform)).json()).toContainEqual(created.json());
    expect((await request('GET', '/users/' + created.json().id, manager)).statusCode).toBe(404);
    const challenge = (await login(address)).json();
    const completed = await app.inject({ method: 'POST', url: '/api/auth/first-login-reset',
      payload: { token: challenge.resetToken, newPassword: 'provisioned-admin-new-password' } });
    expect(completed.statusCode).toBe(200);
    expect((await request('GET', '/users', { id: created.json().id, email: address, token: completed.json().accessToken })).json().users).toEqual([]);
  });

  it('validates CSV rows, caps files at 2,000 rows, and refuses other universities', async () => {
    const path = '/bulk/students/validate-csv';
    const valid = ['"Student, New"', email('new'), 'unique-new', 'Computing', '2026', password].join(',');
    const upload = { csv: '\uFEFF' + csv([
      studentHeader, valid, 'Missing fields,bad', 'Duplicate,' + email('new').toUpperCase() + ',D,Computing,2026,',
      'Wrong domain,a@invalid.example,X,Computing,2026,', 'Existing,' + student.email + ',E,Computing,2026,',
      'Register,' + email('register') + ',learner,Computing,2026,',
      'Short password,' + email('short') + ',S,Computing,2026,short',
    ]) };
    const template = await request('GET', '/bulk/students/template', manager);
    expect(template.body.trim()).toBe(studentHeader);
    expect(template.headers['content-type']).toContain('text/csv');
    expect((await request('GET', '/bulk/teachers/template', manager)).body.trim()).toBe(teacherHeader);
    expect((await request('POST', path, student, upload)).statusCode).toBe(403);
    expect((await request('POST', path, manager, { ...upload, universityId: schoolB })).statusCode).toBe(404);
    expect((await request('POST', '/bulk/students/upload-csv', manager, { ...upload, universityId: schoolB })).statusCode).toBe(404);
    expect((await request('POST', path, platform, upload)).statusCode).toBe(400);
    const response = await request('POST', path, manager, upload);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.body).not.toContain(password);
    const report = response.json();
    expect(report.summary).toEqual({ total: 7, valid: 1, invalid: 6 });
    expect(report.valid[0]).toMatchObject({ row: 2, name: 'Student, New', email: email('new') });
    expect(report.invalid).toMatchObject([
      { row: 3, error: expect.stringMatching(/fields/) }, { row: 4, error: expect.stringMatching(/Duplicate/) },
      { row: 5, error: expect.stringMatching(/domain/) }, { row: 6, error: expect.stringMatching(/already exists/) },
      { row: 7, error: expect.stringMatching(/Register number/) }, { row: 8, error: expect.stringMatching(/password/) },
    ]);
    expect(await db.bulkImport.count({ where: { universityId: schoolA } })).toBe(0);
    const maximum = [studentHeader, ...Array.from({ length: 2_000 }, (_, index) =>
      'Student,' + email('limit-' + index) + ',R' + index + ',Computing,2026,')];
    const limit = await request('POST', path, manager, { csv: csv(maximum) });
    expect(limit.statusCode).toBe(200);
    expect(limit.json().summary).toEqual({ total: 2_000, valid: 2, invalid: 1_998 });
    expect((await request('POST', path, manager, { csv: csv([...maximum, valid]) })).statusCode).toBe(400);
    expect((await request('POST', path, manager, { csv: 'name,email\nBad,test@example.com' })).statusCode).toBe(400);
  });

  it('records both kinds of import and enforces duplicate and university capacity rules', async () => {
    const path = '/bulk/students/upload-csv';
    const upload = { fileName: 'roster.csv', csv: csv([
      studentHeader, 'Generated,' + email('generated') + ',G,Computing,2026,',
      'Provided,' + email('provided') + ',P,Computing,2026,' + password,
      'At capacity,' + email('capacity') + ',C,Computing,2026,',
    ]) };
    const response = await request('POST', path, manager, upload);
    expect(response.statusCode, response.body).toBe(201);
    const result = response.json();
    expect(result.summary).toEqual({ total: 3, successful: 2, failed: 1 });
    expect(result.failed).toEqual([{ row: 4, email: email('capacity'), error: expect.stringMatching(/limit/) }]);
    const [generated, provided] = result.success;
    expect(generated.temporaryPassword).toMatch(/^[a-f0-9]{48}$/);
    expect(provided.temporaryPassword).toBeUndefined();
    expect(response.body).not.toContain(password);
    expect(response.headers['cache-control']).toContain('no-store');
    const record = await db.bulkImport.findUniqueOrThrow({ where: { id: result.importId } });
    expect(record).toMatchObject({ universityId: schoolA, createdBy: manager.id, total: 3, successful: 2, failed: 1, status: 'completed_with_errors', failedRows: result.failed, durationMs: expect.any(Number) });
    expect(JSON.stringify(record)).not.toContain(generated.temporaryPassword);
    const user = await db.user.findUniqueOrThrow({ where: { id: generated.userId }, include: { student: true } });
    expect(user).toMatchObject({ emailVerified: true, mustResetPassword: true, approvalStatus: 'APPROVED', student: { universityId: schoolA } });
    expect(await bcrypt.compare(generated.temporaryPassword, user.passwordHash)).toBe(true);
    const retry = await request('POST', path, manager, { ...upload, csv: upload.csv.replace('Generated', 'Replacement') });
    expect(retry.json().summary).toEqual({ total: 3, successful: 0, failed: 3 });
    expect(retry.json().failed[0].error).toMatch(/already exists/);
    expect(await db.user.findUniqueOrThrow({ where: { id: generated.userId } })).toMatchObject({ name: 'Generated', passwordHash: user.passwordHash });

    const teachers = await request('POST', '/bulk/teachers/upload-csv', manager, { csv: csv([
      teacherHeader, 'First teacher,' + email('teacher-import') + ',Math,',
      'Second teacher,' + email('teacher-overflow') + ',Science,',
    ]) });
    expect(teachers.statusCode, teachers.body).toBe(201);
    expect(teachers.json().summary).toEqual({ total: 2, successful: 1, failed: 1 });
    const teacherId = teachers.json().success[0].userId;
    expect(await db.user.findUniqueOrThrow({ where: { id: teacherId }, include: { teacher: true } })).toMatchObject({
      role: 'TEACHER', approvalStatus: 'APPROVED', emailVerified: true, mustResetPassword: true,
      teacher: { universityId: schoolA, department: 'Math' },
    });
    expect(await db.auditLog.count({ where: { resourceId: result.importId, eventType: 'ADMIN_BULK_IMPORT' } })).toBe(1);
  });

  it('applies the university seat limit across concurrent imports from separate app instances', async () => {
    await db.university.update({ where: { id: schoolB }, data: { maxStudents: 2 } });
    const replica = createApp(db, {
      NODE_ENV: 'test', PORT: 5010, DATABASE_URL: connection!, JWT_SECRET: 'university-rbac-test-signing-secret',
    }, async () => ({ status: 3, stdout: '', stderr: '', compileOutput: '', time: .01, memory: 1 }));
    const path = '/bulk/students/upload-csv';
    function payload(register: string) {
      return { universityId: schoolB, csv: csv([
        studentHeader, ['Concurrent', prefix + '-' + register + '@' + domainB, register, 'Computing', '2026', ''].join(','),
      ]) };
    }
    try {
      const [left, right] = await Promise.all([
        request('POST', path, platform, payload('left')),
        replica.inject({ method: 'POST', url: base + path, headers: { authorization: 'Bearer ' + platform.token }, payload: payload('right') }),
      ]);
      expect([left.statusCode, right.statusCode]).toEqual([201, 201]);
      expect([left.json().summary.successful, right.json().summary.successful].sort()).toEqual([0, 1]);
      const rejected = [left, right].find((response) => response.json().summary.failed === 1)!;
      expect(rejected.json().failed[0].error).toMatch(/limit/);
      expect(await db.student.count({ where: { universityId: schoolB } })).toBe(2);
    } finally { await replica.close(); }
  });

  it('issues a short-lived, single-use first-login token and accepts only a different strong password', async () => {
    const address = email('provided');
    const user = await db.user.findUniqueOrThrow({ where: { email: address } });
    expect((await login(address, 'wrong-password')).statusCode).toBe(401);
    const original = await login(address);
    expect(original.json()).toMatchObject({ mustResetPassword: true, expiresIn: 600, resetToken: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(original.json().accessToken).toBeUndefined();
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
    const token = original.json().resetToken;
    const stored = await db.passwordResetToken.findFirstOrThrow({ where: { userId: user.id } });
    expect(stored.token).not.toContain(token);
    const headers = { authorization: 'Bearer ' + token };
    expect((await app.inject({ url: '/api/auth/me', headers })).statusCode).toBe(401);
    const change = (resetToken: string, newPassword: string, path = 'first-login-reset') => app.inject({
      method: 'POST', url: '/api/auth/' + path, payload: { token: resetToken, newPassword },
    });
    const nextPassword = 'different-long-password';
    expect((await change(token, nextPassword, 'reset-password')).statusCode).toBe(400);
    expect((await change(token, password)).json().error).toBe('PASSWORD_UNCHANGED');
    expect((await change(token, 'short')).statusCode).toBe(400);
    const replacement = (await login(address)).json().resetToken;
    expect((await change(token, nextPassword)).statusCode).toBe(400);
    await db.passwordResetToken.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(0) } });
    expect((await change(replacement, nextPassword)).statusCode).toBe(400);
    const current = (await login(address)).json().resetToken;
    const attempts = await Promise.all([change(current, nextPassword), change(current, nextPassword)]);
    expect(attempts.map((attempt) => attempt.statusCode).sort()).toEqual([200, 400]);
    const signedIn = attempts.find((attempt) => attempt.statusCode === 200)!;
    expect(signedIn.json().user.id).toBe(user.id);
    expect((await login(address)).statusCode).toBe(401);
    expect((await login(address, nextPassword)).json().user.id).toBe(user.id);
    expect(await db.passwordResetToken.count({ where: { userId: user.id } })).toBe(0);
  }, 15_000);
});
