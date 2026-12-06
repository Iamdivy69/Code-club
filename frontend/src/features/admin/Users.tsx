import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Search,
  UserCheck,
  UsersRound,
} from 'lucide-react';
import type { AdminStats, AdminUser, AdminUsers, AdminUserSummary } from '../../../../shared/src/types/practice';
import { api } from '../../app/api';
import { useSession } from '../../app/session';
import { Avatar } from '../../ui/Avatar';
import { Badge, RoleBadge, StatusBadge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { DataTable } from '../../ui/DataTable';
import type { DataColumn } from '../../ui/DataTable';
import { Dialog } from '../../ui/Dialog';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { EmptyState } from '../../ui/States';
import { useToast } from '../../ui/Toast';
import { useResource } from '../platform/resource';
import { adminApi, AdminForm, LoadState, MetricStrip, Pages, SectionHeader } from './controls';

const roles = { STUDENT: 'Student', TEACHER: 'Teacher', ADMIN: 'Admin', SUPER_ADMIN: 'Super admin' };
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function lastActive(value: string | null | undefined) {
  return value ? date.format(new Date(value)) : 'Never';
}

function approvalTone(status: AdminUserSummary['approvalStatus']) {
  return status === 'APPROVED' ? 'success' : status === 'PENDING' ? 'warning' : 'danger';
}

export function AdminUsersPage({ approvals = false, platform }: { approvals?: boolean; platform: boolean }) {
  const { user: actor } = useSession();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState('');
  const [filterKey, setFilterKey] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<'deactivate' | 'reactivate' | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [statsVersion, setStatsVersion] = useState(0);
  const query = new URLSearchParams(filters);
  query.set('page', String(page));
  // Keep bulk actions inside the backend's 30 writes/minute budget.
  query.set('limit', '30');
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
    setSelected([]);
    setFilters(next.toString());
  }

  function clearFilters() {
    setFilters('');
    setFilterKey((value) => value + 1);
    setPage(1);
    setSelected([]);
  }

  const manageable = (row: AdminUserSummary) => row.userId !== actor?.id && row.role !== 'SUPER_ADMIN';
  const rows = users.data?.users ?? [];
  const selectable = rows.filter(manageable);
  const checkedRows = rows.filter((row) => selected.includes(row.userId));
  const allChecked = selectable.length > 0 && selectable.every((row) => selected.includes(row.userId));

  function toggle(row: AdminUserSummary, checked: boolean) {
    setSelected((current) => checked ? [...current, row.userId] : current.filter((id) => id !== row.userId));
  }

  function copyEmails() {
    const text = checkedRows.map((row) => row.email).join(', ');
    if (!navigator.clipboard) {
      toast.error('Clipboard is unavailable', { description: 'Select the addresses manually from the table.' });
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => toast.success('Email addresses copied', { description: checkedRows.length + (checkedRows.length === 1 ? ' address' : ' addresses') + ' on the clipboard.' }),
      () => toast.error('Could not copy addresses', { description: 'Select the addresses manually from the table.' }),
    );
  }

  async function changeActive(active: boolean) {
    if (!bulk) return;
    const targets = checkedRows.filter(manageable);
    setBulkBusy(true);
    const results = await Promise.allSettled(targets.map((row) => api.put(adminApi + '/users/' + row.userId, { isActive: active })));
    const failedRows = targets.filter((_row, index) => results[index]?.status === 'rejected');
    setBulkBusy(false);
    setBulk(null);
    setSelected([]);
    users.reload();
    setStatsVersion((value) => value + 1);
    if (failedRows.length === 0) toast.success(active ? 'Accounts reactivated' : 'Accounts deactivated', {
      description: targets.length + (targets.length === 1 ? ' account' : ' accounts') + ' updated.',
    });
    else toast.error('Some accounts were not updated', {
      description: failedRows.slice(0, 5).map((row) => row.email).join(', ') + (failedRows.length > 5 ? ` and ${failedRows.length - 5} more` : '') + ' failed to update.',
    });
  }

  const columns: DataColumn<AdminUserSummary>[] = [
    {
      key: 'select',
      header: (
        <input
          type="checkbox"
          aria-label="Select all manageable accounts on this page"
          checked={allChecked}
          disabled={selectable.length === 0}
          onChange={(event) => setSelected(event.target.checked ? selectable.map((row) => row.userId) : [])}
        />
      ),
      width: '44px',
      render: (row) => manageable(row)
        ? <input type="checkbox" aria-label={'Select ' + row.name} checked={selected.includes(row.userId)} onChange={(event) => toggle(row, event.target.checked)} />
        : <span className="admin-muted-mark" title="Administrator accounts are protected">—</span>,
    },
    {
      key: 'name',
      header: 'User',
      sortable: true,
      sortValue: (row) => row.name,
      render: (row) => (
        <div className="admin-user-cell">
          <Avatar name={row.name} size="sm" tone={row.role === 'TEACHER' ? 'violet' : row.role === 'ADMIN' || row.role === 'SUPER_ADMIN' ? 'warning' : 'accent'} />
          <div className="admin-user-cell__copy">
            <strong>{row.name}</strong>
            <span title={row.email}>{row.email}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      sortable: true,
      sortValue: (row) => row.role,
      render: (row) => <RoleBadge role={row.role} />,
    },
    {
      key: 'status',
      header: 'Account',
      sortable: true,
      sortValue: (row) => (row.isActive ? 'active' : 'inactive') + '-' + row.approvalStatus,
      render: (row) => (
        <div className="admin-status-cell">
          <StatusBadge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? 'Active' : 'Inactive'}</StatusBadge>
          <Badge tone={approvalTone(row.approvalStatus)} size="sm">{row.approvalStatus.toLowerCase()}</Badge>
        </div>
      ),
    },
    {
      key: 'verified',
      header: 'Email',
      sortable: true,
      sortValue: (row) => (row.emailVerified ? 'verified' : 'unverified'),
      render: (row) => row.emailVerified
        ? <span className="admin-verified"><CheckCircle2 size={14} aria-hidden="true" /> Verified</span>
        : <span className="admin-verified admin-verified--warn">Unverified</span>,
    },
    {
      key: 'activity',
      header: 'Last active',
      sortable: true,
      sortValue: (row) => row.lastLoginAt ?? '',
      render: (row) => (
        <span className="admin-activity">
          <strong>{lastActive(row.lastLoginAt)}</strong>
          <small>{row.loginCount} {row.loginCount === 1 ? 'sign-in' : 'sign-ins'}</small>
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'end',
      render: (row) => (
        <Link className="cc-btn cc-btn--secondary cc-btn--sm" to={'/practice/admin/users/' + row.userId}>
          {approvals ? 'Review' : 'View user'}
        </Link>
      ),
    },
  ];

  return (
    <section className="admin-section" data-testid={approvals ? 'admin-approvals' : 'admin-users'}>
      <SectionHeader
        title={approvals ? 'Teacher approvals' : 'Users'}
        description={approvals
          ? 'Review pending teacher accounts. Approving a teacher lets them manage classes and exams once their email is verified.'
          : 'Search accounts, check access and review a person’s full profile. Administrator accounts stay protected.'}
        meta={<Badge tone={approvals ? 'warning' : 'neutral'}>{users.data?.pagination.total ?? '—'} {approvals ? 'pending' : 'accounts'}</Badge>}
        actions={approvals
          ? <Link className="cc-btn cc-btn--secondary cc-btn--sm" to="/practice/admin/users">All users</Link>
          : <Link className="cc-btn cc-btn--secondary cc-btn--sm" to="/practice/admin/imports">Import accounts</Link>}
      />

      <UserStats key={statsVersion} approvals={approvals} />

      <form className="admin-filter" key={filterKey} onSubmit={search}>
        <div className="admin-filter__fields">
          <Input name="search" type="search" label="Search" placeholder="Name or email" icon={<Search size={15} />} maxLength={100} />
          {!approvals && (
            <Select name="role" label="Role" defaultValue="">
              <option value="">All roles</option>
              {Object.entries(roles).filter(([key]) => platform || key === 'STUDENT' || key === 'TEACHER').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          )}
          {!approvals && (
            <Select name="isActive" label="Account status" defaultValue="">
              <option value="">Any status</option><option value="true">Active</option><option value="false">Inactive</option>
            </Select>
          )}
        </div>
        <div className="admin-filter__actions">
          <Button type="submit" variant="secondary" icon={<Search size={15} />}>Search</Button>
          <Button type="button" variant="ghost" onClick={clearFilters}>Clear</Button>
        </div>
      </form>

      {selected.length > 0 && (
        <div className="admin-bulkbar" role="region" aria-label="Bulk actions">
          <p><strong>{selected.length}</strong> selected</p>
          <div className="admin-bulkbar__actions">
            <span className="admin-bulkbar__limit">Up to 30 per action</span>
            <Button size="sm" variant="secondary" icon={<Copy size={14} />} onClick={copyEmails}>Copy emails</Button>
            <Button size="sm" variant="danger" onClick={() => setBulk('deactivate')}>Deactivate</Button>
            <Button size="sm" variant="secondary" onClick={() => setBulk('reactivate')}>Reactivate</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
          </div>
        </div>
      )}

      <LoadState error={users.error} loading={!users.data} retry={users.reload} rows={5} />

      {users.data && (rows.length > 0 ? <DataTable
          rows={rows}
          columns={columns}
          rowKey={(row) => row.userId}
          rowHeader="name"
          caption={approvals ? 'Teacher accounts awaiting approval' : 'Practice accounts'}
          rowProps={(row) => ({ 'data-selected': selected.includes(row.userId) ? 'true' : undefined })}
          data-testid={approvals ? 'teacher-approvals-table' : 'users-table'}
          className="admin-table--wide"
        /> : <EmptyState
          icon={approvals ? <UserCheck size={20} /> : <UsersRound size={20} />}
          title={approvals ? 'No teachers waiting' : 'No accounts match these filters'}
          description={approvals ? 'New teacher accounts appear here as soon as they sign up and need review.' : 'Try a different name, role or account status.'}
          action={approvals ? undefined : <Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>}
        />)}

      <Pages pagination={users.data?.pagination} change={(next) => { setPage(next); setSelected([]); }} />

      <Dialog
        open={bulk !== null}
        onClose={() => { if (!bulkBusy) setBulk(null); }}
        title={bulk === 'reactivate' ? 'Reactivate selected accounts?' : 'Deactivate selected accounts?'}
        description={bulk === 'reactivate'
          ? 'These accounts will be able to sign in again. Their existing progress is kept.'
          : 'These accounts will be signed out and cannot sign in until an administrator reactivates them. Progress is kept.'}
        size="sm"
        dismissible={!bulkBusy}
        footer={<>
          <Button variant="ghost" onClick={() => setBulk(null)} disabled={bulkBusy}>Cancel</Button>
          <Button variant={bulk === 'deactivate' ? 'danger' : 'primary'} loading={bulkBusy} onClick={() => void changeActive(bulk === 'reactivate')}>
            {bulk === 'reactivate' ? 'Reactivate accounts' : 'Deactivate accounts'}
          </Button>
        </>}
      >
        <p className="admin-dialog-count">{checkedRows.length} {checkedRows.length === 1 ? 'account' : 'accounts'} selected</p>
        <ul className="admin-dialog-list">
          {checkedRows.slice(0, 6).map((row) => <li key={row.userId}><strong>{row.name}</strong><span>{row.email}</span></li>)}
          {checkedRows.length > 6 && <li className="muted">and {checkedRows.length - 6} more…</li>}
        </ul>
      </Dialog>
    </section>
  );
}

function UserStats({ approvals }: { approvals: boolean }) {
  const stats = useResource<AdminStats>(adminApi + '/stats');
  if (stats.error) return <LoadState error={stats.error} loading={false} retry={stats.reload} />;
  if (!stats.data) return <LoadState error="" loading retry={stats.reload} rows={1} />;
  return <MetricStrip label="Account totals" items={[
    { label: approvals ? 'Awaiting approval' : 'Total accounts', value: approvals ? stats.data.pendingApprovals : stats.data.total, tone: approvals ? 'warning' : 'neutral' },
    { label: 'Active', value: stats.data.active, tone: 'success' },
    { label: 'Inactive', value: stats.data.inactive },
    { label: 'Students', value: stats.data.byRole.STUDENT },
    { label: 'Teachers', value: stats.data.byRole.TEACHER, tone: 'accent' },
  ]} />;
}

export function UserDetails({ actorId }: { actorId: string }) {
  const { id } = useParams();
  const path = adminApi + '/users/' + id;
  const resource = useResource<AdminUser>(path);
  return <section className="admin-section" data-testid="user-detail">
    <Link className="back-link admin-back" to="/practice/admin/users"><ArrowLeft size={16} aria-hidden="true" /> Back to users</Link>
    <LoadState error={resource.error} loading={!resource.data} retry={resource.reload} rows={4} />
    {resource.data && <UserEditor key={resource.data.updatedAt} user={resource.data} actorId={actorId} path={path} reload={resource.reload} />}
  </section>;
}

function UserEditor({ user, actorId, path, reload }: { user: AdminUser; actorId: string; path: string; reload(): void }) {
  const canEdit = user.userId !== actorId && user.role !== 'SUPER_ADMIN';
  const canChangeRole = user.role === 'STUDENT' || user.role === 'TEACHER';
  const school = user.student?.university ?? user.teacher?.university ?? user.adminProfile?.university;
  const nextRole = user.role === 'TEACHER' ? 'STUDENT' : 'TEACHER';
  return <>
    <section className="cc-card admin-profile">
      <div className="admin-profile__identity">
        <Avatar name={user.name} size="xl" tone={user.role === 'TEACHER' ? 'violet' : user.role === 'STUDENT' ? 'accent' : 'warning'} />
        <div className="admin-profile__copy">
          <h2>{user.name}</h2>
          <p>{user.email}</p>
          <div className="admin-profile__badges">
            <RoleBadge role={user.role} />
            <StatusBadge tone={user.isActive ? 'success' : 'neutral'}>{user.isActive ? 'Active' : 'Inactive'}</StatusBadge>
            <Badge tone={approvalTone(user.approvalStatus)} size="sm">{user.approvalStatus.toLowerCase()}</Badge>
            {user.emailVerified
              ? <span className="admin-verified"><CheckCircle2 size={14} aria-hidden="true" /> Email verified</span>
              : <span className="admin-verified admin-verified--warn">Email unverified</span>}
          </div>
        </div>
      </div>
      <dl className="admin-facts">
        <div><dt>University</dt><dd>{school?.name ?? 'Not linked'}</dd></div>
        {user.student && <>
          <div><dt>Register number</dt><dd>{user.student.registerNumber}</dd></div>
          <div><dt>Degree</dt><dd>{user.student.degree}</dd></div>
          <div><dt>Batch</dt><dd>{user.student.batch}</dd></div>
        </>}
        {user.teacher && <div><dt>Department</dt><dd>{user.teacher.department || 'Not set'}</dd></div>}
        <div><dt>Sign-ins</dt><dd>{user.loginCount}</dd></div>
        <div><dt>Last active</dt><dd>{user.lastLoginAt ? dateTime.format(new Date(user.lastLoginAt)) : 'Never'}</dd></div>
        <div><dt>Joined</dt><dd>{date.format(new Date(user.createdAt))}</dd></div>
      </dl>
      {user.rejectionReason && <p className="admin-note admin-note--warning">Last rejection: {user.rejectionReason}</p>}
    </section>

    {canEdit && <div className="admin-form-grid">
      <AdminForm
        title="Edit account"
        description="Names are visible to teachers, classmates and on leaderboards."
        submit="Save account"
        testId="user-edit-form"
        onDone={reload}
        action={async (fields) => {
          await api.put(path, { name: fields.get('name'), isActive: fields.get('active') === 'on' });
        }}
      >
        <label>Name<input name="name" defaultValue={user.name} required maxLength={100} /></label>
        <label className="admin-check"><input type="checkbox" name="active" defaultChecked={user.isActive} /> Active account</label>
      </AdminForm>

      {canChangeRole && <AdminForm
        title="Change role"
        description={nextRole === 'TEACHER' ? 'The teacher will need approval before signing in.' : 'Enter student details if this account has never been a student.'}
        submit={'Change to ' + roles[nextRole].toLowerCase()}
        variant="secondary"
        onDone={reload}
        action={async (fields) => {
          const student = nextRole === 'STUDENT' && fields.get('registerNumber') ? {
            registerNumber: fields.get('registerNumber'), degree: fields.get('degree'), batch: fields.get('batch'),
          } : undefined;
          await api.put(path + '/role', { role: nextRole, student });
        }}
      >
        {nextRole === 'STUDENT' && <>
          <label>Register number<input name="registerNumber" maxLength={50} /></label>
          <label>Degree<input name="degree" maxLength={100} /></label>
          <label>Batch<input name="batch" maxLength={20} /></label>
        </>}
      </AdminForm>}

      {user.role === 'TEACHER' && user.approvalStatus !== 'APPROVED' && <AdminForm
        title="Approve teacher"
        description={user.emailVerified ? 'The account is verified and can manage classes once approved.' : 'The teacher also needs to verify their email to manage classes.'}
        submit="Approve teacher"
        onDone={reload}
        action={async () => { await api.post(path + '/approve'); }}
      >
        <p className="admin-note">Approving allows this teacher to create classes and exams for their university.</p>
      </AdminForm>}

      {user.role === 'TEACHER' && user.approvalStatus !== 'REJECTED' && <AdminForm
        title="Reject teacher"
        description="Rejecting revokes their sessions. A reason helps them understand what to fix."
        submit="Reject teacher"
        variant="danger"
        onDone={reload}
        action={async (fields) => { await api.post(path + '/reject', { reason: fields.get('reason') }); }}
      >
        <label>Reason (optional)<textarea name="reason" maxLength={500} /></label>
      </AdminForm>}
    </div>}
  </>;
}
