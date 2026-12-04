import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { AdminStats, AdminUser, AdminUsers, AdminUserSummary } from '../../../../shared/src/types/practice';
import { api } from '../../app/api';
import { ActionForm } from '../platform/ActionForm';
import { useResource } from '../platform/resource';
import { adminApi, LoadState, Pages } from './controls';

const roles = { STUDENT: 'Student', TEACHER: 'Teacher', ADMIN: 'Admin', SUPER_ADMIN: 'Super admin' };

export function AdminUsersPage({ approvals = false, platform }: { approvals?: boolean; platform: boolean }) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState('');
  const query = new URLSearchParams(filters);
  query.set('page', String(page));
  if (approvals) {
    query.set('role', 'TEACHER');
    query.set('approvalStatus', 'PENDING');
  }
  const users = useResource<AdminUsers>(adminApi + '/users?' + query);
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim()) next.set(key, value.trim());
    }
    setPage(1);
    setFilters(next.toString());
  }
  return <section className="feature-card feature-form">
    <h2>{approvals ? 'Teachers awaiting approval' : 'Users'}</h2>
    {!approvals && <UserStats />}
    <form className="feature-form" onSubmit={search}>
      <label>Name or email<input name="search" type="search" maxLength={100} /></label>
      {!approvals && <div className="field-grid">
        <label>Role<select name="role"><option value="">All roles</option>
          {Object.entries(roles).filter(([key]) => platform || key === 'STUDENT' || key === 'TEACHER').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Account status<select name="isActive"><option value="">Any status</option><option value="true">Active</option><option value="false">Inactive</option></select></label>
      </div>}
      <button className="button" type="submit">Search</button>
    </form>
    <LoadState error={users.error} loading={!users.data} retry={users.reload} />
    {users.data?.users.length === 0 && <p className="muted">{approvals ? 'No teachers are awaiting approval.' : 'No users match these filters.'}</p>}
    {users.data?.users.map((user) => <div className="feature-row" key={user.userId}>
      <div className="account-identity"><strong>{user.name}</strong><p>{user.email}</p><UserState user={user} /></div>
      <Link className="button" to={'/practice/admin/users/' + user.userId}>{approvals ? 'Review' : 'View user'}</Link>
    </div>)}
    <Pages pagination={users.data?.pagination} change={setPage} />
  </section>;
}

function UserStats() {
  const stats = useResource<AdminStats>(adminApi + '/stats');
  return <>
    {stats.data && <p className="muted">{stats.data.total} users / {stats.data.active} active / {stats.data.pendingApprovals} teachers awaiting approval</p>}
    {stats.error && <LoadState error={stats.error} loading={false} retry={stats.reload} />}
  </>;
}

function UserState({ user }: { user: AdminUserSummary }) {
  return <p className="muted">{roles[user.role]} / {user.isActive ? 'Active' : 'Inactive'} / {user.approvalStatus.toLowerCase()} / {user.emailVerified ? 'Email verified' : 'Email unverified'}</p>;
}

export function UserDetails({ actorId }: { actorId: string }) {
  const { id } = useParams();
  const path = adminApi + '/users/' + id;
  const resource = useResource<AdminUser>(path);
  return <>
    <Link className="back-link" to="/practice/admin/users">Back to users</Link>
    <LoadState error={resource.error} loading={!resource.data} retry={resource.reload} />
    {resource.data && <UserEditor key={resource.data.updatedAt} user={resource.data} actorId={actorId} path={path} reload={resource.reload} />}
  </>;
}

function UserEditor({ user, actorId, path, reload }: { user: AdminUser; actorId: string; path: string; reload(): void }) {
  const canEdit = user.userId !== actorId && user.role !== 'SUPER_ADMIN';
  const canChangeRole = user.role === 'STUDENT' || user.role === 'TEACHER';
  const school = user.student?.university ?? user.teacher?.university ?? user.adminProfile?.university;
  const nextRole = user.role === 'TEACHER' ? 'STUDENT' : 'TEACHER';
  return <>
    <section className="feature-card">
      <h2>{user.name}</h2>
      <p className="account-identity">{user.email}</p>
      <UserState user={user} />
      {school && <p>{school.name}</p>}
      {user.student && <p>{user.student.registerNumber} / {user.student.degree} / {user.student.batch}</p>}
      {user.teacher?.department && <p>{user.teacher.department}</p>}
      {user.rejectionReason && <p className="muted">{user.rejectionReason}</p>}
    </section>
    {canEdit && <div className="feature-grid">
      <ActionForm submit="Save account" onDone={reload} action={async (fields) => {
        await api.put(path, { name: fields.get('name'), isActive: fields.get('active') === 'on' });
      }}>
        <h2>Edit account</h2>
        <label>Name<input name="name" defaultValue={user.name} required maxLength={100} /></label>
        <label className="inline-controls"><input type="checkbox" name="active" defaultChecked={user.isActive} /> Active account</label>
      </ActionForm>
      {canChangeRole && <ActionForm submit={'Change to ' + roles[nextRole].toLowerCase()} onDone={reload} action={async (fields) => {
        const student = nextRole === 'STUDENT' && fields.get('registerNumber') ? {
          registerNumber: fields.get('registerNumber'), degree: fields.get('degree'), batch: fields.get('batch'),
        } : undefined;
        await api.put(path + '/role', { role: nextRole, student });
      }}>
        <h2>Change role</h2>
        {nextRole === 'TEACHER' ? <p className="muted">The teacher will need approval before signing in.</p> : <>
          <p className="muted">Enter student details if this account has never been a student.</p>
          <label>Register number<input name="registerNumber" maxLength={50} /></label>
          <label>Degree<input name="degree" maxLength={100} /></label>
          <label>Batch<input name="batch" maxLength={20} /></label>
        </>}
      </ActionForm>}
      {user.role === 'TEACHER' && user.approvalStatus !== 'APPROVED' &&
        <ActionForm submit="Approve teacher" onDone={reload} action={async () => { await api.post(path + '/approve'); }}>
          <h2>Approve teacher</h2>
          {!user.emailVerified && <p className="muted">The teacher also needs to verify their email to manage classes.</p>}
        </ActionForm>}
      {user.role === 'TEACHER' && user.approvalStatus !== 'REJECTED' &&
        <ActionForm submit="Reject teacher" onDone={reload} action={async (fields) => { await api.post(path + '/reject', { reason: fields.get('reason') }); }}>
          <h2>Reject teacher</h2>
          <label>Reason (optional)<textarea name="reason" maxLength={500} /></label>
        </ActionForm>}
    </div>}
  </>;
}
