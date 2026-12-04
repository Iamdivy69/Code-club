import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { AdminClass, AdminClasses, AdminUniversity } from '../../../../shared/src/types/practice';
import { api } from '../../app/api';
import { ActionForm } from '../platform/ActionForm';
import { useResource } from '../platform/resource';
import { adminApi, LoadState, Pages, TeacherPicker, UniversityOptions } from './controls';

export function AdminClassesPage({ platform }: { platform: boolean }) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState('');
  const [creating, setCreating] = useState(false);
  const query = new URLSearchParams(filters);
  query.set('page', String(page));
  const classes = useResource<AdminClasses>(adminApi + '/classes?' + query);
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim()) next.set(key, value.trim());
    }
    setPage(1);
    setFilters(next.toString());
  }
  return <>
    <section className="feature-card feature-form">
      <div className="feature-row">
        <h2>Classes</h2>
        <button type="button" className="button" aria-expanded={creating} onClick={() => setCreating(!creating)}>{creating ? 'Close form' : 'Create class'}</button>
      </div>
      <form className="feature-form" onSubmit={search}>
        <div className="field-grid">
          <label>Class name or code<input type="search" name="search" maxLength={255} /></label>
          <label>Status<select name="isActive"><option value="">Any status</option><option value="true">Active</option><option value="false">Inactive or archived</option></select></label>
        </div>
        <button className="button" type="submit">Search</button>
      </form>
      <LoadState error={classes.error} loading={!classes.data} retry={classes.reload} />
      {classes.data?.classes.length === 0 && <p className="muted">No classes match these filters.</p>}
      {classes.data?.classes.map((row) => <div className="feature-row" key={row.id}>
        <div><strong>{row.name}</strong><p>{row.code} / {row.degree} / {row.batch}</p>
          <p className="muted">{row.university.name} / {row.enrollmentCount} enrolled / {row.archivedAt ? 'Archived' : row.isActive ? 'Active' : 'Inactive'}</p></div>
        <Link to={'/practice/admin/classes/' + row.id} className="button">View class</Link>
      </div>)}
      <Pages pagination={classes.data?.pagination} change={setPage} />
    </section>
    {creating && (platform
      ? <PlatformClassForm done={() => { classes.reload(); setCreating(false); }} />
      : <ClassForm done={() => { classes.reload(); setCreating(false); }} />)}
  </>;
}

function PlatformClassForm({ done }: { done(): void }) {
  const [universityId, setUniversity] = useState('');
  const schools = useResource<AdminUniversity[]>(adminApi + '/universities');
  return <>
    <section className="feature-card feature-form">
      <label>University<select value={universityId} onChange={(event) => setUniversity(event.target.value)}>
        <UniversityOptions universities={schools.data} />
      </select></label>
      <LoadState error={schools.error} loading={!schools.data} retry={schools.reload} />
    </section>
    {universityId && <ClassForm key={universityId} universityId={universityId} done={done} />}
  </>;
}

function ClassFields({ current }: { current?: AdminClass }) {
  return <>
    <label>Class name<input name="name" required minLength={2} maxLength={255} defaultValue={current?.name} /></label>
    <div className="field-grid">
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
  return <ActionForm submit="Create class" onDone={done} action={async (fields) => {
    await api.post(adminApi + '/classes', {
      ...readClassFields(fields), code: fields.get('code'), degree: fields.get('degree'), batch: fields.get('batch'),
      primaryTeacherId: fields.get('teacherId'), universityId,
    });
  }}>
    <h2>New class</h2>
    <ClassFields />
    <div className="field-grid">
      <label>Class code<input name="code" required minLength={2} maxLength={50} pattern={"[A-Za-z0-9\\-]+"} /></label>
      <label>Degree<input name="degree" required minLength={2} maxLength={100} /></label>
      <label>Batch<input name="batch" required maxLength={20} /></label>
    </div>
    <TeacherPicker universityId={universityId} />
  </ActionForm>;
}

export function ClassDetails() {
  const { id } = useParams();
  const path = adminApi + '/classes/' + id;
  const resource = useResource<AdminClass>(path);
  const row = resource.data;
  return <>
    <Link to="/practice/admin/classes" className="back-link">Back to classes</Link>
    <LoadState error={resource.error} loading={!row} retry={resource.reload} />
    {row && <>
      <section className="feature-card">
        <h2>{row.name}</h2><p>{row.code} / {row.degree} / {row.batch}</p>
        <p className="muted">{row.university.name} / {row.archivedAt ? 'Archived' : row.isActive ? 'Active' : 'Inactive'}</p>
        <p>Primary teacher {row.primaryTeacher?.name ?? 'Unavailable'}</p>
        <h3>Roster ({row.enrollments.length})</h3>
        {row.enrollments.length === 0 && <p className="muted">No students enrolled.</p>}
        {row.enrollments.map((student) => <div className="feature-row" key={student.studentId}>
          <strong>{student.studentName}</strong><span className="account-identity">{student.studentEmail}</span>
        </div>)}
      </section>
      {!row.archivedAt && <div className="feature-grid" key={row.updatedAt}>
        <ActionForm submit="Save class" onDone={resource.reload} action={async (fields) => {
          await api.put(path, { ...readClassFields(fields, row), isActive: fields.get('active') === 'on' });
        }}>
          <h2>Edit class</h2><ClassFields current={row} />
          <label className="inline-controls"><input type="checkbox" name="active" defaultChecked={row.isActive} /> Active class</label>
        </ActionForm>
        <ActionForm submit="Assign teacher" onDone={resource.reload} action={async (fields) => {
          await api.put(path + '/teacher', { teacherId: fields.get('teacherId') });
        }}>
          <h2>Assign a primary teacher</h2><TeacherPicker universityId={row.university.id} current={row.primaryTeacher} />
        </ActionForm>
        <ActionForm submit="Archive class" onDone={resource.reload} action={async () => { await api.delete(path); }}>
          <h2>Archive class</h2>
          <label className="inline-controls"><input type="checkbox" required /> Confirm archive</label>
        </ActionForm>
      </div>}
    </>}
  </>;
}
