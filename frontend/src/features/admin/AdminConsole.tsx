import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { useSession } from '../../app/session';
import { AdminAnalytics } from '../platform/AdminAnalytics';
import { AdminAudit } from '../platform/AdminAudit';
import { AdminUsersPage, UserDetails } from './Users';
import { AdminClassesPage, ClassDetails } from './Classes';
import { BulkAccounts } from './BulkAccounts';
import { Universities, UniversityAdmins } from './Universities';
import { problemBankPage } from '../practice/problem-bank-input';
import { adminPages } from './admin-pages';
import AdminRoadmap from '../roadmap/AdminRoadmap';

export default function AdminConsole() {
  const { user } = useSession();
  const pages = adminPages(user?.role);
  const platform = user?.role === 'SUPER_ADMIN';
  if (!pages.length) return <Navigate replace to="/practice" />;
  return <main className="catalogue feature-page">
    <header className="catalogue-header"><h1>Administration</h1></header>
    <nav className="feature-tabs admin-tabs" aria-label="Administration">
      {pages.map(([path, label]) => <NavLink to={'/practice/admin/' + path} key={path}>{label}</NavLink>)}
      <NavLink to={problemBankPage}>Problem Bank</NavLink>
    </nav>
    <Routes>
      <Route index element={<Navigate replace to="/practice/admin/analytics" />} />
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
      <Route path="*" element={<Navigate replace to="/practice/admin/analytics" />} />
    </Routes>
  </main>;
}
