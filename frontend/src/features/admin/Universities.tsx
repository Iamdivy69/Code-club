import { useMemo } from 'react';
import { Building2, KeyRound, ShieldCheck } from 'lucide-react';
import type { AdminUniversity, UniversityAdmin } from '../../../../shared/src/types/practice';
import { api } from '../../app/api';
import { Badge, StatusBadge } from '../../ui/Badge';
import { EmptyState } from '../../ui/States';
import { useResource } from '../platform/resource';
import { adminApi, AdminForm, LoadState, SectionHeader, UniversityOptions } from './controls';

function UniversityCard({ school }: { school: AdminUniversity }) {
  return <article className="cc-card admin-university">
    <div className="admin-university__head">
      <span className="admin-university__crest" aria-hidden="true"><Building2 size={20} /></span>
      <div className="admin-university__copy">
        <h3>{school.name} {school.shortName && <span className="muted">({school.shortName})</span>}</h3>
        <p>{school.emailDomains.length ? school.emailDomains.join(' · ') : 'Any email domain'}</p>
      </div>
      <StatusBadge tone={school.isActive ? 'success' : 'neutral'}>{school.isActive ? 'Active' : 'Inactive'}</StatusBadge>
    </div>
    <dl className="admin-university__facts">
      <div><dt>Student limit</dt><dd>{school.maxStudents ?? 'Unlimited'}</dd></div>
      <div><dt>Teacher limit</dt><dd>{school.maxTeachers ?? 'Unlimited'}</dd></div>
    </dl>
  </article>;
}

export function Universities() {
  const schools = useResource<AdminUniversity[]>(adminApi + '/universities');
  const active = useMemo(() => schools.data?.filter((school) => school.isActive).length ?? 0, [schools.data]);
  return <section className="admin-section" data-testid="admin-universities">
    <SectionHeader
      title="Universities"
      description="Each university owns its classes, teachers and students. Email domains decide who can join."
      meta={<Badge tone="neutral">{schools.data?.length ?? '—'} registered</Badge>}
    />

    <div className="admin-split">
      <div className="admin-split__main">
        {schools.error && <LoadState error={schools.error} loading={false} retry={schools.reload} />}
        {!schools.data && !schools.error && <LoadState error="" loading retry={schools.reload} rows={3} />}
        {schools.data?.length === 0 && <EmptyState icon={<Building2 size={20} />} title="No universities yet" description="Create the first university to start onboarding students and teachers." />}
        {schools.data && schools.data.length > 0 && <>
          <div className="admin-list-summary"><span>{active} active</span><span>{schools.data.length - active} inactive</span></div>
          <div className="admin-university-list">
            {schools.data.map((school) => <UniversityCard key={school.id} school={school} />)}
          </div>
        </>}
      </div>

      <aside className="admin-split__side">
        <AdminForm
          title="New university"
          description="Set the email domains before inviting students or teachers."
          submit="Create university"
          testId="university-create-form"
          onDone={schools.reload}
          action={async (fields) => {
            const limit = (key: string) => fields.get(key) === '' ? null : Number(fields.get(key));
            await api.post(adminApi + '/universities', {
              name: fields.get('name'), shortName: fields.get('shortName') || null,
              emailDomains: String(fields.get('emailDomains')).split(/[\s,]+/).filter(Boolean),
              maxStudents: limit('maxStudents'), maxTeachers: limit('maxTeachers'),
            });
          }}
        >
          <label>Name<input name="name" required minLength={2} maxLength={200} /></label>
          <label>Short name<input name="shortName" maxLength={20} /></label>
          <label>Email domains<textarea name="emailDomains" aria-describedby="domains-help" /></label>
          <p className="admin-field-help" id="domains-help">Separate multiple domains with commas or line breaks.</p>
          <div className="admin-form-grid admin-form-grid--tight">
            <label>Student limit<input name="maxStudents" type="number" min={0} max={2147483647} /></label>
            <label>Teacher limit<input name="maxTeachers" type="number" min={0} max={2147483647} /></label>
          </div>
          <p className="admin-field-help">Leave a limit blank for unlimited seats.</p>
        </AdminForm>
      </aside>
    </div>
  </section>;
}

export function UniversityAdmins() {
  const schools = useResource<AdminUniversity[]>(adminApi + '/universities');
  const admins = useResource<UniversityAdmin[]>(adminApi + '/admins');
  return <section className="admin-section" data-testid="admin-university-admins">
    <SectionHeader
      title="University admins"
      description="University admins manage people, classes and analytics inside one university. Super admins can create them here."
      meta={<Badge tone="neutral">{admins.data?.length ?? '—'} {admins.data?.length === 1 ? 'admin' : 'admins'}</Badge>}
    />

    <div className="admin-split">
      <div className="admin-split__main">
        {admins.error && <LoadState error={admins.error} loading={false} retry={admins.reload} />}
        {!admins.data && !admins.error && <LoadState error="" loading retry={admins.reload} rows={3} />}
        {admins.data?.length === 0 && <EmptyState icon={<ShieldCheck size={20} />} title="No university admins yet" description="Create an admin account for a university so it can manage its own people." />}
        {admins.data && admins.data.length > 0 && <div className="admin-admin-list">
          {admins.data.map((admin) => <article className="cc-card admin-admin" key={admin.id}>
            <span className="admin-admin__avatar" aria-hidden="true"><ShieldCheck size={18} /></span>
            <div className="admin-admin__copy">
              <strong>{admin.name}</strong>
              <span>{admin.email}</span>
              <small>{admin.adminProfile?.university.name ?? 'University profile missing'}</small>
            </div>
            <StatusBadge tone={admin.isActive ? 'success' : 'neutral'}>{admin.isActive ? 'Active' : 'Inactive'}</StatusBadge>
          </article>)}
        </div>}
      </div>

      <aside className="admin-split__side">
        <AdminForm
          title="New university admin"
          description="Temporary passwords are shared securely; the admin replaces it at first sign-in."
          submit="Create admin"
          testId="admin-create-form"
          onDone={admins.reload}
          action={async (fields) => {
            await api.post(adminApi + '/admins', {
              name: fields.get('name'), email: fields.get('email'), password: fields.get('password'), universityId: fields.get('universityId'),
            });
          }}
        >
          <label>Name<input name="name" required maxLength={100} /></label>
          <label>Email<input name="email" required type="email" maxLength={254} /></label>
          <label>University<select name="universityId" required><UniversityOptions universities={schools.data} /></select></label>
          <LoadState error={schools.error} loading={!schools.data} retry={schools.reload} rows={1} />
          <label>Temporary password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={72} /></label>
          <p className="admin-field-help"><KeyRound size={13} aria-hidden="true" /> Minimum 12 characters. The admin must replace it at first sign-in.</p>
        </AdminForm>
      </aside>
    </div>
  </section>;
}
