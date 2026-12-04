import type { SessionUser } from '../../../../shared/src/types/practice';

const universityPages = [
  ['analytics', 'Analytics'], ['users', 'Users'], ['teachers', 'Teacher approvals'], ['classes', 'Classes'],
  ['imports', 'Bulk import'], ['audit', 'Audit log'], ['roadmap', 'Roadmap'],
] as const;
const platformPages = [['universities', 'Universities'], ['admins', 'Admins']] as const;

export function adminPages(role?: SessionUser['role']) {
  if (role === 'SUPER_ADMIN') return [...universityPages, ...platformPages];
  if (role === 'ADMIN') return universityPages;
  return [];
}
