import { Link } from 'react-router-dom';
import { ArrowRight, Bell, KeyRound, LayoutDashboard } from 'lucide-react';
import { useSession } from '../../app/session';
import { labelForRole, roleHome } from '../../app/nav';
import { RoleBadge } from '../../ui/Badge';
import { Card } from '../../ui/Card';
import { PageHeader } from '../../ui/PageHeader';
import './account.css';

/**
 * Staff account page. Learners keep their richer practice profile under Study;
 * teachers and administrators get a plain identity card instead of learner
 * progress widgets they cannot use.
 */
export function AccountProfile() {
  const { user } = useSession();
  if (!user) return null;
  return <main className="learn-page" data-testid="account-profile">
    <PageHeader
      title="Profile and settings"
      subtitle="Your CodeClub identity, role and account shortcuts."
      meta={<RoleBadge role={user.role} />}
      data-testid="account-profile-header"
    />
    <div className="learn-dash">
      <Card>
        <h2>Account</h2>
        <dl className="account-facts">
          <div><dt>Name</dt><dd>{user.name}</dd></div>
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Role</dt><dd>{labelForRole(user.role)}</dd></div>
        </dl>
        <p className="muted">Your role decides which pages and controls appear in CodeClub. Ask a platform administrator if your role needs to change.</p>
        <Link className="cc-btn cc-btn--secondary" to={roleHome(user.role)}>
          <LayoutDashboard size={16} aria-hidden="true" /><span className="cc-btn__label">Open workspace</span>
        </Link>
      </Card>
      <Card>
        <h2>Shortcuts</h2>
        <div className="account-links">
          <Link className="account-link" to="/practice/notifications">
            <Bell size={17} aria-hidden="true" /><span>Notifications</span><ArrowRight size={14} aria-hidden="true" />
          </Link>
          <Link className="account-link" to="/account">
            <KeyRound size={17} aria-hidden="true" /><span>Sign-in methods</span><ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </Card>
    </div>
  </main>;
}
