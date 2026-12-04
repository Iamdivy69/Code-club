import { useState } from 'react';
import type { AdminPagination, AdminUniversity, AdminUsers } from '../../../../shared/src/types/practice';
import { useResource } from '../platform/resource';

export const adminApi = '/practice/admin';

export function Pages({ pagination, change }: { pagination?: AdminPagination; change(page: number): void }) {
  if (!pagination || pagination.totalPages < 2) return null;
  const { page, totalPages } = pagination;
  return <div className="inline-controls">
    <button type="button" className="button" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button>
    <span>Page {page} of {totalPages}</span>
    <button type="button" className="button" disabled={page >= totalPages} onClick={() => change(page + 1)}>Next</button>
  </div>;
}

export function LoadState({ error, loading, retry }: { error: string; loading: boolean; retry(): void }) {
  if (error) return <p className="error" role="alert">{error} <button type="button" className="button" onClick={retry}>Retry</button></p>;
  return loading ? <p role="status">Loading...</p> : null;
}

export function UniversityOptions({ universities }: { universities?: AdminUniversity[] }) {
  return <><option value="">Choose a university</option>
    {universities?.filter((row) => row.isActive).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
  </>;
}

export function TeacherPicker({ universityId, current }: { universityId?: string; current?: { userId: string; name: string } | null }) {
  const [search, setSearch] = useState('');
  const [teacher, setTeacher] = useState(current?.userId ?? '');
  const query = new URLSearchParams({ role: 'TEACHER', isActive: 'true', approvalStatus: 'APPROVED', search });
  if (universityId) query.set('universityId', universityId);
  const results = useResource<AdminUsers>(adminApi + '/users?' + query);
  const teachers = results.data?.users.filter((user) => user.emailVerified) ?? [];
  return <>
    <label>Find a teacher
      <input type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
    </label>
    <label>Primary teacher
      <select name="teacherId" required value={teacher} onChange={(event) => setTeacher(event.target.value)}>
        <option value="">Choose an approved teacher</option>
        {current && !teachers.some((row) => row.userId === current.userId) && <option value={current.userId}>{current.name}</option>}
        {teachers.map((row) => <option key={row.userId} value={row.userId}>{row.name} ({row.email})</option>)}
      </select>
    </label>
    <LoadState error={results.error} loading={!results.data} retry={results.reload} />
  </>;
}
