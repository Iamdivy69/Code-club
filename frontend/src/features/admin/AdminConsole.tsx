import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  FileUp,
  GraduationCap,
  History,
  Library,
  Map as MapIcon,
  ShieldCheck,
  UserCheck,
  UsersRound,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useSession } from '../../app/session';
import { AdminAnalytics } from '../platform/AdminAnalytics';
import { AdminAudit } from '../platform/AdminAudit';
import { problemBankPage } from '../practice/problem-bank-input';
import { AdminUsersPage, UserDetails } from './Users';
import { AdminClassesPage, ClassDetails } from './Classes';
import { BulkAccounts } from './BulkAccounts';
import { Universities, UniversityAdmins } from './Universities';
import { adminPages } from './admin-pages';
import AdminRoadmap from '../roadmap/AdminRoadmap';
import { PageHeader } from '../../ui/PageHeader';
import { RoleBadge } from '../../ui/Badge';
import { cx } from '../../ui/utils';
import './admin.css';

const icons: Record<string, LucideIcon> = {
  analytics: BarChart3,
  users: UsersRound,
  teachers: UserCheck,
  classes: GraduationCap,
  imports: FileUp,
  audit: History,
  roadmap: MapIcon,
  universities: Building2,
  admins: ShieldCheck,
};

const groups: Array<{ label: string; paths: string[] }> = [
  { label: 'Overview', paths: ['analytics'] },
  { label: 'People', paths: ['users', 'teachers'] },
  { label: 'Academics', paths: ['classes', 'universities', 'admins'] },
  { label: 'Operations', paths: ['imports', 'audit', 'roadmap'] },
];

export default function AdminConsole() {
  const { user } = useSession();
  const pages = adminPages(user?.role);
  const platform = user?.role === 'SUPER_ADMIN';
  if (!pages.length) return <Navigate replace to="/practice" />;

  return (
    <main className="admin-console" data-testid="admin-console">
      <PageHeader
        title="Administration"
        subtitle="People, classes, imports and platform activity. Every change is recorded in the audit log."
        meta={
          <>
            <RoleBadge role={user?.role ?? 'ADMIN'} />
            <span className="admin-console__scope">{platform ? 'Platform scope' : 'University scope'}</span>
          </>
        }
        data-testid="admin-header"
      />

      <div className="admin-console__layout">
        <aside className="admin-rail">
          <nav className="admin-rail__nav" aria-label="Administration sections">
            {groups.map((group) => {
              const available = pages.filter(([pagePath]) => group.paths.includes(pagePath));
              if (!available.length) return null;
              return (
                <section className="admin-rail__group" key={group.label}>
                  <h2 className="admin-rail__label">{group.label}</h2>
                  {available.map(([path, label]) => {
                    const Icon = icons[path] ?? ShieldCheck;
                    return (
                      <NavLink
                        key={path}
                        to={'/practice/admin/' + path}
                        className={({ isActive }) => cx('admin-rail__link', isActive && 'admin-rail__link--active')}
                      >
                        <Icon className="admin-rail__icon" size={17} aria-hidden="true" />
                        <span>{label}</span>
                      </NavLink>
                    );
                  })}
                </section>
              );
            })}
            <section className="admin-rail__group">
              <h2 className="admin-rail__label">Authoring</h2>
              <NavLink
                to={problemBankPage}
                className={({ isActive }) => cx('admin-rail__link', isActive && 'admin-rail__link--active')}
              >
                <Library className="admin-rail__icon" size={17} aria-hidden="true" />
                <span>Problem Bank</span>
              </NavLink>
              <p className="admin-rail__note">Upload, verify and publish problems across languages.</p>
            </section>
          </nav>
        </aside>

        <div className="admin-content">
          <Routes>
            <Route index element={<Navigate replace to={platform ? '/practice/admin/universities' : '/practice/admin/analytics'} />} />
            <Route path="analytics" element={<AdminAnalytics />} />
            <Route path="users" element={<AdminUsersPage key="users" platform={platform} />} />
            <Route path="users/:id" element={<UserDetails actorId={user!.id} />} />
            <Route path="teachers" element={<AdminUsersPage key="teachers" approvals platform={platform} />} />
            <Route path="classes" element={<AdminClassesPage platform={platform} />} />
            <Route path="classes/:id" element={<ClassDetails />} />
            <Route path="imports" element={<BulkAccounts platform={platform} />} />
            <Route path="audit" element={<AdminAudit />} />
            <Route path="roadmap" element={<AdminRoadmap />} />
            {platform && <Route path="universities" element={<Universities />} />}
            {platform && <Route path="admins" element={<UniversityAdmins />} />}
            <Route path="*" element={<Navigate replace to={platform ? '/practice/admin/universities' : '/practice/admin/analytics'} />} />
          </Routes>
        </div>
      </div>
    </main>
  );
}
