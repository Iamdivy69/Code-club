import { useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, GraduationCap, Plus, Search, UsersRound } from 'lucide-react';
import type {
  AdminClass, AdminClasses, AdminClassStats, AdminClassSummary, AdminUniversity,
} from '../../../../shared/src/types/practice';
import { api } from '../../app/api';
import { Badge, StatusBadge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { DataTable } from '../../ui/DataTable';
import type { DataColumn } from '../../ui/DataTable';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { EmptyState } from '../../ui/States';
import { useResource } from '../platform/resource';
import {
  adminApi, AdminForm, LoadState, MetricStrip, Pages, SectionHeader, TeacherPicker, UniversityOptions,
} from './controls';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

function classStatus(row: AdminClassSummary) {
  if (row.archivedAt) return { label: 'Archived', tone: 'neutral' as const };
  return row.isActive ? { label: 'Active', tone: 'success' as const } : { label: 'Inactive', tone: 'warning' as const };
}

export function AdminClassesPage({ platform }: { platform: boolean }) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState('');
  const [filterKey, setFilterKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const query = new URLSearchParams(filters);
  query.set('page', String(page));
  const classes = useResource<AdminClasses>(adminApi + '/classes?' + query);
  const stats = useResource<AdminClassStats>(adminApi + '/stats/classes');

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim()) next.set(key, value.trim());
    }
    setPage(1);
    setFilters(next.toString());
  }

  function clearFilters() {
    setFilters('');
    setFilterKey((value) => value + 1);
    setPage(1);
  }

  const rows = classes.data?.classes ?? [];
  const columns = useMemo<DataColumn<AdminClassSummary>[]>(() => [
    {
      key: 'name',
      header: 'Class',
      sortable: true,
      sortValue: (row) => row.name,
      render: (row) => (
        <div className="admin-class-cell">
          <strong>{row.name}</strong>
          <span>{row.code}</span>
        </div>
      ),
    },
    {
      key: 'cohort',
      header: 'Cohort',
      sortable: true,
      sortValue: (row) => row.degree + row.batch,
      render: (row) => (
        <div className="admin-class-cell">
          <strong>{row.degree}</strong>
          <span>Batch {row.batch}</span>
        </div>
      ),
    },
    {
      key: 'university',
      header: 'University',
      sortable: true,
      sortValue: (row) => row.university.name,
      render: (row) => <span className="admin-activity"><strong>{row.university.name}</strong>{row.startDate && <small>Starts {dateOnly.format(new Date(row.startDate))}</small>}</span>,
    },
    {
      key: 'teacher',
      header: 'Primary teacher',
      render: (row) => row.primaryTeacher
        ? <span className="admin-activity"><strong>{row.primaryTeacher.name}</strong><small>{row.primaryTeacher.email}</small></span>
        : <Badge tone="warning" size="sm">Needs a teacher</Badge>,
    },
    {
      key: 'students',
      header: 'Students',
      align: 'end',
      sortable: true,
      sortValue: (row) => row.enrollmentCount,
      render: (row) => <span className="admin-number">{row.enrollmentCount}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const status = classStatus(row);
        return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
      },
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'end',
      render: (row) => <Link className="cc-btn cc-btn--secondary cc-btn--sm" to={'/practice/admin/classes/' + row.id}>View class</Link>,
    },
  ], []);

  return <section className="admin-section" data-testid="admin-classes">
    <SectionHeader
      title="Classes"
      description="Cohorts group students for roadmap reports, assignments and exams. A class needs an approved primary teacher."
      meta={classes.data && <Badge tone="neutral">{classes.data.pagination.total} {classes.data.pagination.total === 1 ? 'class' : 'classes'}</Badge>}
      actions={<Button variant={creating ? 'ghost' : 'primary'} icon={creating ? undefined : <Plus size={15} />} onClick={() => setCreating(!creating)} aria-expanded={creating} aria-controls="class-create-panel">{creating ? 'Close form' : 'Create class'}</Button>}
    />

    {stats.data && <MetricStrip label="Class totals" items={[
      { label: 'Total classes', value: stats.data.total },
      { label: 'Active', value: stats.data.active, tone: 'success' },
      { label: 'Inactive or archived', value: stats.data.inactive },
      { label: 'Degrees', value: Object.keys(stats.data.byDegree).length, tone: 'accent' },
    ]} />}
    {stats.error && <LoadState error={stats.error} loading={false} retry={stats.reload} />}

    <form className="admin-filter" key={filterKey} onSubmit={search}>
      <div className="admin-filter__fields">
        <Input name="search" type="search" label="Search" placeholder="Class name or code" icon={<Search size={15} />} maxLength={255} />
        <Select name="isActive" label="Status" defaultValue="">
          <option value="">Any status</option><option value="true">Active</option><option value="false">Inactive or archived</option>
        </Select>
      </div>
      <div className="admin-filter__actions">
        <Button type="submit" variant="secondary" icon={<Search size={15} />}>Search</Button>
        <Button type="button" variant="ghost" onClick={clearFilters}>Clear</Button>
      </div>
    </form>

    {creating && <div id="class-create-panel">{(platform
      ? <PlatformClassForm done={() => { classes.reload(); stats.reload(); setCreating(false); }} />
      : <ClassForm done={() => { classes.reload(); stats.reload(); setCreating(false); }} />)}</div>}

    <LoadState error={classes.error} loading={!classes.data} retry={classes.reload} rows={5} />
    {classes.data && (rows.length > 0 ? <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        rowHeader="name"
        caption="Classes"
        data-testid="classes-table"
        className="admin-table--wide"
      /> : <EmptyState
        icon={<GraduationCap size={20} />}
        title="No classes match these filters"
        description="Create a class or clear the search to see every cohort."
        action={<Button size="sm" variant="secondary" onClick={clearFilters}>Clear filters</Button>}
      />)}
    <Pages pagination={classes.data?.pagination} change={setPage} />
  </section>;
}

function PlatformClassForm({ done }: { done(): void }) {
  const [universityId, setUniversity] = useState('');
  const schools = useResource<AdminUniversity[]>(adminApi + '/universities');
  return <div className="admin-create">
    <section className="cc-card admin-form">
      <div className="admin-form__head">
        <h3>Choose a university</h3>
        <p>Classes belong to one university. Pick the school before filling in the cohort.</p>
      </div>
      <div className="admin-form__fields">
        <label>University<select value={universityId} onChange={(event) => setUniversity(event.target.value)}>
          <UniversityOptions universities={schools.data} />
        </select></label>
      </div>
      <LoadState error={schools.error} loading={!schools.data} retry={schools.reload} />
    </section>
    {universityId && <ClassForm key={universityId} universityId={universityId} done={done} />}
  </div>;
}

function ClassFields({ current }: { current?: AdminClass }) {
  return <>
    <label>Class name<input name="name" required minLength={2} maxLength={255} defaultValue={current?.name} /></label>
    <div className="admin-form-grid admin-form-grid--tight">
      <label>Semester<input name="semester" maxLength={20} defaultValue={current?.semester ?? ''} /></label>
      <label>Academic year<input name="academicYear" pattern="[0-9]{4}(-[0-9]{4})?" placeholder="2026-2027" maxLength={9} defaultValue={current?.academicYear ?? ''} /></label>
      <label>Start date<input name="startDate" type="date" defaultValue={current?.startDate?.slice(0, 10)} /></label>
      <label>End date<input name="endDate" type="date" defaultValue={current?.endDate?.slice(0, 10)} /></label>
      <label>Student limit<input name="maxStudents" type="number" min={1} max={500} required defaultValue={current?.maxStudents ?? 60} /></label>
    </div>
  </>;
}

function readClassFields(fields: FormData, current?: AdminClass) {
  function date(field: 'startDate' | 'endDate') {
    const value = fields.get(field);
    if (!value) return null;
    return current?.[field]?.slice(0, 10) === value ? current[field] : new Date(String(value)).toISOString();
  }
  return {
    name: fields.get('name'), semester: fields.get('semester') || null, academicYear: fields.get('academicYear') || null,
    startDate: date('startDate'), endDate: date('endDate'), maxStudents: Number(fields.get('maxStudents')),
  };
}

function ClassForm({ universityId, done }: { universityId?: string; done(): void }) {
  return <div className="admin-create">
    <AdminForm
      title="New class"
      description="Students and teachers will find this cohort by its code and degree."
      submit="Create class"
      testId="class-create-form"
      onDone={done}
      action={async (fields) => {
        await api.post(adminApi + '/classes', {
          ...readClassFields(fields), code: fields.get('code'), degree: fields.get('degree'), batch: fields.get('batch'),
          primaryTeacherId: fields.get('teacherId'), universityId,
        });
      }}
    >
      <ClassFields />
      <div className="admin-form-grid admin-form-grid--tight">
        <label>Class code<input name="code" required minLength={2} maxLength={50} pattern={"[A-Za-z0-9\\-]+"} /></label>
        <label>Degree<input name="degree" required minLength={2} maxLength={100} /></label>
        <label>Batch<input name="batch" required maxLength={20} /></label>
      </div>
      <TeacherPicker universityId={universityId} />
    </AdminForm>
  </div>;
}

export function ClassDetails() {
  const { id } = useParams();
  const path = adminApi + '/classes/' + id;
  const resource = useResource<AdminClass>(path);
  const row = resource.data;
  const rosterColumns = useMemo<DataColumn<AdminClass['enrollments'][number]>[]>(() => [
    {
      key: 'studentName',
      header: 'Student',
      sortable: true,
      sortValue: (student) => student.studentName,
      render: (student) => <div className="admin-user-cell"><div className="admin-user-cell__copy"><strong>{student.studentName}</strong><span>{student.studentEmail}</span></div></div>,
    },
    {
      key: 'enrolledAt',
      header: 'Enrolled',
      align: 'end',
      sortable: true,
      sortValue: (student) => student.enrolledAt,
      render: (student) => <span className="admin-number">{date.format(new Date(student.enrolledAt))}</span>,
    },
  ], []);

  return <section className="admin-section" data-testid="class-detail">
    <Link to="/practice/admin/classes" className="back-link admin-back"><ArrowLeft size={16} aria-hidden="true" /> Back to classes</Link>
    <LoadState error={resource.error} loading={!row} retry={resource.reload} rows={4} />
    {row && <>
      <section className="cc-card admin-profile">
        <div className="admin-profile__identity">
          <span className="admin-profile__crest" aria-hidden="true"><Building2 size={24} /></span>
          <div className="admin-profile__copy">
            <h2>{row.name}</h2>
            <p>{row.code} · {row.degree} · Batch {row.batch}</p>
            <div className="admin-profile__badges">
              <StatusBadge tone={classStatus(row).tone}>{classStatus(row).label}</StatusBadge>
              <Badge tone="neutral" size="sm">{row.university.name}</Badge>
              <Badge tone="accent" size="sm">{row.enrollmentCount} students</Badge>
            </div>
          </div>
        </div>
        <dl className="admin-facts">
          <div><dt>Primary teacher</dt><dd>{row.primaryTeacher?.name ?? 'Not assigned'}</dd></div>
          {row.primaryTeacher && <div><dt>Teacher email</dt><dd>{row.primaryTeacher.email}</dd></div>}
          <div><dt>Semester</dt><dd>{row.semester || 'Not set'}</dd></div>
          <div><dt>Academic year</dt><dd>{row.academicYear || 'Not set'}</dd></div>
          <div><dt>Starts</dt><dd>{row.startDate ? dateOnly.format(new Date(row.startDate)) : 'Not set'}</dd></div>
          <div><dt>Ends</dt><dd>{row.endDate ? dateOnly.format(new Date(row.endDate)) : 'Not set'}</dd></div>
          <div><dt>Student limit</dt><dd>{row.maxStudents}</dd></div>
        </dl>
      </section>

      <section className="cc-card admin-panel">
        <div className="admin-panel__head">
          <div>
            <h3><UsersRound size={17} aria-hidden="true" /> Roster</h3>
            <p>{row.enrollments.length === 0 ? 'No students have enrolled yet.' : row.enrollments.length + ' enrolled students.'}</p>
          </div>
        </div>
        {row.enrollments.length > 0
          ? <DataTable
            rows={row.enrollments}
            columns={rosterColumns}
            rowKey={(student) => student.studentId}
            rowHeader="studentName"
            caption={'Students enrolled in ' + row.name}
            data-testid="class-roster-table"
            className="admin-table--medium"
          />
          : <EmptyState icon={<UsersRound size={20} />} title="No students enrolled" description="Students join a class with its code once a teacher shares it." />}
      </section>

      {!row.archivedAt && <div className="admin-form-grid" key={row.updatedAt}>
        <AdminForm
          title="Edit class"
          description="Changes apply to the roster immediately."
          submit="Save class"
          onDone={resource.reload}
          action={async (fields) => {
            await api.put(path, { ...readClassFields(fields, row), isActive: fields.get('active') === 'on' });
          }}
        >
          <ClassFields current={row} />
          <label className="admin-check"><input type="checkbox" name="active" defaultChecked={row.isActive} /> Active class</label>
        </AdminForm>

        <AdminForm
          title="Assign a primary teacher"
          description="Only approved, email-verified teachers at this university can own a class."
          submit="Assign teacher"
          onDone={resource.reload}
          action={async (fields) => {
            await api.put(path + '/teacher', { teacherId: fields.get('teacherId') });
          }}
        >
          <TeacherPicker universityId={row.university.id} current={row.primaryTeacher} />
        </AdminForm>

        <AdminForm
          title="Archive class"
          description="Archiving hides the class from active lists. The roster and history are kept."
          submit="Archive class"
          variant="danger"
          onDone={resource.reload}
          action={async () => { await api.delete(path); }}
        >
          <label className="admin-check"><input type="checkbox" required /> I understand this archives the class</label>
        </AdminForm>
      </div>}
    </>}
  </section>;
}
