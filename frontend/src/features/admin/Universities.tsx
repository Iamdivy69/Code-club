import type { AdminUniversity, UniversityAdmin } from '../../../../shared/src/types/practice';
import { api } from '../../app/api';
import { ActionForm } from '../platform/ActionForm';
import { useResource } from '../platform/resource';
import { adminApi, LoadState, UniversityOptions } from './controls';

export function Universities() {
  const schools = useResource<AdminUniversity[]>(adminApi + '/universities');
  return <div className="feature-grid">
    <section className="feature-card">
      <h2>Universities</h2>
      <LoadState error={schools.error} loading={!schools.data} retry={schools.reload} />
      {schools.data?.length === 0 && <p className="muted">No universities yet.</p>}
      {schools.data?.map((school) => <div className="feature-row" key={school.id}><div>
        <strong>{school.name}{school.shortName && ' (' + school.shortName + ')'}</strong>
        {!school.isActive && <p>Inactive</p>}
        <p>{school.emailDomains.join(', ') || 'Any email domain'}</p>
        <p className="muted">Student limit {school.maxStudents ?? 'unlimited'} / Teacher limit {school.maxTeachers ?? 'unlimited'}</p>
      </div></div>)}
    </section>
    <ActionForm submit="Create university" onDone={schools.reload} action={async (fields) => {
      const limit = (key: string) => fields.get(key) === '' ? null : Number(fields.get(key));
      await api.post(adminApi + '/universities', {
        name: fields.get('name'), shortName: fields.get('shortName') || null,
        emailDomains: String(fields.get('emailDomains')).split(/[\s,]+/).filter(Boolean),
        maxStudents: limit('maxStudents'), maxTeachers: limit('maxTeachers'),
      });
    }}>
      <h2>New university</h2>
      <label>Name<input name="name" required minLength={2} maxLength={200} /></label>
      <label>Short name<input name="shortName" maxLength={20} /></label>
      <label>Email domains<textarea name="emailDomains" aria-describedby="domains-help" /></label>
      <p className="muted" id="domains-help">Separate multiple domains with commas or line breaks.</p>
      <div className="field-grid">
        <label>Student limit<input name="maxStudents" type="number" min={0} max={2147483647} /></label>
        <label>Teacher limit<input name="maxTeachers" type="number" min={0} max={2147483647} /></label>
      </div>
      <p className="muted">Leave a limit blank for unlimited seats.</p>
    </ActionForm>
  </div>;
}

export function UniversityAdmins() {
  const schools = useResource<AdminUniversity[]>(adminApi + '/universities');
  const admins = useResource<UniversityAdmin[]>(adminApi + '/admins');
  return <div className="feature-grid">
    <section className="feature-card">
      <h2>University admins</h2>
      <LoadState error={admins.error} loading={!admins.data} retry={admins.reload} />
      {admins.data?.length === 0 && <p className="muted">No university admins yet.</p>}
      {admins.data?.map((admin) => <div className="feature-row" key={admin.id}><div className="account-identity">
        <strong>{admin.name}</strong><p>{admin.email}</p>
        <p className="muted">{admin.adminProfile?.university.name ?? 'University profile missing'} / {admin.isActive ? 'Active' : 'Inactive'}</p>
      </div></div>)}
    </section>
    <ActionForm submit="Create admin" onDone={admins.reload} action={async (fields) => {
      await api.post(adminApi + '/admins', {
        name: fields.get('name'), email: fields.get('email'), password: fields.get('password'), universityId: fields.get('universityId'),
      });
    }}>
      <h2>New university admin</h2>
      <label>Name<input name="name" required maxLength={100} /></label>
      <label>Email<input name="email" required type="email" maxLength={254} /></label>
      <label>University<select name="universityId" required><UniversityOptions universities={schools.data} /></select></label>
      <LoadState error={schools.error} loading={!schools.data} retry={schools.reload} />
      <label>Temporary password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={72} /></label>
      <p className="muted">Share the temporary password securely. The admin will replace it at first sign-in.</p>
    </ActionForm>
  </div>;
}
