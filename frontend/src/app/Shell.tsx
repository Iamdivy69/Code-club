import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
} from 'lucide-react';
import { useSession } from './session';
import { useTheme } from './theme';
import { PublicAnnouncement } from '../features/platform/OperationalSettings';
import { NotificationLink } from '../features/platform/Notifications';
import { CommandPalette } from './CommandPalette';
import {
  accountNav,
  entryGroup,
  entryLabel,
  entryTo,
  matchesPath,
  primaryNav,
  roleHome,
  sectionsForRole,
  utilityNav,
  visibleEntries,
} from './nav';
import type { PageEntry, Role } from './nav';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { DropdownMenu } from '../ui/Dropdown';
import type { MenuItem } from '../ui/Dropdown';
import { IconButton } from '../ui/IconButton';
import { Kbd } from '../ui/Kbd';
import { RoleBadge } from '../ui/Badge';
import { Sheet } from '../ui/Sheet';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';
import { cx } from '../ui/utils';

const avatarTone: Record<Role, 'accent' | 'violet' | 'warning' | 'danger'> = {
  STUDENT: 'accent',
  TEACHER: 'violet',
  ADMIN: 'warning',
  SUPER_ADMIN: 'danger',
};

function workspaceName(role?: Role): string {
  if (role === 'TEACHER') return 'teaching';
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return 'administration';
  return 'practice';
}

export function Brand({ compact = false }: { compact?: boolean }) {
  const { user } = useSession();
  return (
    <Link className={cx('cc-brand', compact && 'cc-brand--compact')} to={roleHome(user?.role)} aria-label="CodeClub workspace home" data-testid="brand">
      <img src="/practice.svg" alt="" width="34" height="34" />
      {!compact && (
        <span className="cc-brand__text">
          <strong>CodeClub</strong>
          <small>{workspaceName(user?.role)}</small>
        </span>
      )}
    </Link>
  );
}

export function ThemeButton({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  return (
    <IconButton label={label} onClick={toggle} className={className} data-testid="theme-toggle">
      {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </IconButton>
  );
}

import { feedbackHref } from './feedback-url';

export function LegalLinks() {
  const feedback = feedbackHref(import.meta.env.VITE_FEEDBACK_URL);
  return (
    <nav className="public-footer" aria-label="Legal and feedback">
      <Link to="/privacy">Privacy</Link>
      <Link to="/terms">Terms</Link>
      {feedback ? <a href={feedback} target="_blank" rel="noopener noreferrer">Send feedback</a> : null}
    </nav>
  );
}

function NavItemLink({ item, role, active, onNavigate }: { item: PageEntry; role?: Role; active: boolean; onNavigate?(): void }) {
  const Icon = item.icon;
  return (
    <Link
      to={entryTo(item, role)}
      className={cx('cc-topnav__link', active && 'cc-topnav__link--active')}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
    >
      <Icon size={15} aria-hidden="true" className="cc-topnav__icon" />
      <span>{entryLabel(item, role)}</span>
    </Link>
  );
}

function DrawerLink({ item, role, active, onNavigate }: { item: PageEntry; role?: Role; active: boolean; onNavigate(): void }) {
  const Icon = item.icon;
  return (
    <Link
      to={entryTo(item, role)}
      className={cx('cc-drawer__link', active && 'cc-drawer__link--active')}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
    >
      <Icon size={18} aria-hidden="true" />
      <span>{entryLabel(item, role)}</span>
    </Link>
  );
}

function DrawerGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="cc-drawer__group">
      <h3>{title}</h3>
      <div className="cc-drawer__links">{children}</div>
    </section>
  );
}

function AccountIdentity({ name, email, role }: { name: string; email: string; role?: Role }) {
  return (
    <div className="cc-account-identity">
      <Avatar name={name} tone={role ? avatarTone[role] : 'neutral'} size="lg" />
      <div className="cc-account-identity__copy">
        <strong>{name}</strong>
        <span>{email}</span>
        {role && <RoleBadge role={role} />}
      </div>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useSession();
  const { theme, toggle } = useTheme();
  const { pathname, search } = useLocation();
  const toast = useToast();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const role = user?.role;
  const primary = visibleEntries(primaryNav, role);
  const utility = visibleEntries(utilityNav, role);
  const account = visibleEntries(accountNav, role);
  const sections = sectionsForRole(role);
  const canBrowseProblems = role === 'STUDENT' || role === 'TEACHER';
  const activePrimary = primary.find((item) => matchesPath(item, pathname, search, role));
  const moreActive = !activePrimary && utility.some((item) => matchesPath(item, pathname, search, role));
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } catch {
      toast.error('Could not sign out', { description: 'Your session is still active. Check your connection and try again.' });
    } finally {
      setSigningOut(false);
    }
  }

  const moreItems: MenuItem[] = utility.map((entry, index) => {
    const Icon = entry.icon;
    return {
      id: entry.id,
      label: entryLabel(entry, role),
      icon: <Icon size={16} />,
      to: entryTo(entry, role),
      separatorBefore: index > 0 && entryGroup(utility[index - 1], role) !== entryGroup(entry, role),
    };
  });

  const accountItems: MenuItem[] = [
    ...account.map((entry) => {
      const Icon = entry.icon;
      return { id: entry.id, label: entryLabel(entry, role), icon: <Icon size={16} />, to: entryTo(entry, role) };
    }),
    {
      id: 'sign-out',
      label: signingOut ? 'Signing out…' : 'Sign out',
      icon: <LogOut size={16} />,
      danger: true,
      disabled: signingOut,
      separatorBefore: true,
      onSelect: () => { void signOut(); },
    },
  ];

  const identity = user
    ? <AccountIdentity name={user.name} email={user.email} role={user.role} />
    : null;

  return (
    <div className="cc-shell">
      <a className="cc-skip-link" href="#cc-main">Skip to content</a>
      <header className="cc-topbar" data-testid="app-topbar">
        <div className="cc-topbar__inner">
          <Brand />
          <nav className="cc-topnav" aria-label="Primary" data-testid="primary-nav">
            {primary.map((item) => (
              <NavItemLink key={item.id} item={item} role={role} active={matchesPath(item, pathname, search, role)} />
            ))}
            {utility.length > 0 && (
              <DropdownMenu
                label="More pages"
                align="start"
                trigger={<><span>More</span><ChevronDown size={13} aria-hidden="true" /></>}
                triggerClassName={cx('cc-topnav__more', moreActive && 'cc-topnav__more--active')}
                items={moreItems}
                data-testid="more-menu"
              />
            )}
          </nav>
          <div className="cc-topbar__actions">
            <button
              type="button"
              className="cc-search-trigger"
              onClick={() => setPaletteOpen(true)}
              aria-label={canBrowseProblems ? 'Search problems and pages, Control K' : 'Search pages, Control K'}
              aria-haspopup="dialog"
              aria-expanded={paletteOpen}
              aria-keyshortcuts="Control+K Meta+K"
              data-testid="search-trigger"
            >
              <Search size={16} aria-hidden="true" />
              <span className="cc-search-trigger__text">Search</span>
              <span className="cc-search-trigger__keys" aria-hidden="true"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
            </button>
            <NotificationBell />
            <ThemeButton className="cc-topbar__icon" />
            <DropdownMenu
              label="Account menu"
              align="end"
              header={identity}
              trigger={<><Avatar name={user?.name ?? 'Account'} tone={user?.role ? avatarTone[user.role] : 'neutral'} size="sm" /><ChevronDown size={13} aria-hidden="true" className="cc-account-trigger__chevron" /></>}
              triggerClassName="cc-account-trigger"
              items={accountItems}
              data-testid="account-menu"
            />
            <IconButton label="Open menu" className="cc-topbar__menu" onClick={() => setDrawerOpen(true)} data-testid="mobile-menu-button">
              <Menu size={19} />
            </IconButton>
          </div>
        </div>
      </header>

      <PublicAnnouncement />
      <div className="cc-shell__content" id="cc-main" tabIndex={-1}>
        {children}
        <footer className="cc-footer">
          <p className="cc-footer__note">CodeClub {workspaceName(role)}</p>
          <LegalLinks />
        </footer>
      </div>

      <CommandPalette open={paletteOpen} onOpen={() => setPaletteOpen(true)} onClose={() => setPaletteOpen(false)} />

      <Sheet
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Menu"
        side="left"
        className="cc-drawer"
        bodyClassName="cc-drawer__body"
        data-testid="mobile-drawer"
      >
        {identity && <div className="cc-drawer__identity">{identity}</div>}
        <button
          type="button"
          className="cc-drawer__search"
          onClick={() => { setDrawerOpen(false); setPaletteOpen(true); }}
        >
          <Search size={16} aria-hidden="true" />
          <span>{canBrowseProblems ? 'Search problems and pages' : 'Search pages'}</span>
          <Kbd>Ctrl K</Kbd>
        </button>

        {sections.map((section) => (
          <DrawerGroup key={section.id} title={section.label}>
            {section.entries.map((item) => (
              <DrawerLink key={item.id} item={item} role={role} active={matchesPath(item, pathname, search, role)} onNavigate={() => setDrawerOpen(false)} />
            ))}
          </DrawerGroup>
        ))}

        <div className="cc-drawer__settings">
          <Switch checked={theme === 'dark'} onCheckedChange={() => toggle()} label="Dark theme" />
        </div>
        <Button
          variant="secondary"
          block
          loading={signingOut}
          onClick={() => { setDrawerOpen(false); void signOut(); }}
          icon={<LogOut size={16} />}
        >
          Sign out
        </Button>
      </Sheet>
    </div>
  );
}

function NotificationBell() {
  return <span data-testid="notifications-bell"><NotificationLink className="cc-icon-btn cc-topbar__bell" compact /></span>;
}
