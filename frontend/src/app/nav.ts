import {
  Award,
  BarChart3,
  Bell,
  BookOpenCheck,
  BriefcaseBusiness,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  Code2,
  FileUp,
  GraduationCap,
  History,
  KeyRound,
  Layers,
  ListChecks,
  Map as MapIcon,
  MessagesSquare,
  Route as RouteIcon,
  Settings2,
  ShieldCheck,
  Terminal,
  Trophy,
  UserCheck,
  UserRound,
  UsersRound,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { SessionUser } from '../../../shared/src/types/practice';
import { adminPages } from '../features/admin/admin-pages';

export type NavGroup = 'Practice' | 'Learn' | 'Community' | 'Teaching' | 'Problem library' | 'Administration' | 'Tools' | 'Account';
export type Role = SessionUser['role'];

export interface PageEntry {
  id: string;
  label: string;
  to: string;
  icon: LucideIcon;
  group: NavGroup;
  /** Every page names the roles that may see it. There is no implicit "everyone". */
  roles: Role[];
  groupByRole?: Partial<Record<Role, NavGroup>>;
  labelByRole?: Partial<Record<Role, string>>;
  /** Account pages can live at different routes for learners and staff. */
  toByRole?: Partial<Record<Role, string>>;
  keywords?: string;
  end?: boolean;
  description?: string;
}

const student: Role[] = ['STUDENT'];
const teacher: Role[] = ['TEACHER'];
const admins: Role[] = ['ADMIN', 'SUPER_ADMIN'];
const staff: Role[] = ['TEACHER', 'ADMIN', 'SUPER_ADMIN'];
const everyone: Role[] = ['STUDENT', 'TEACHER', 'ADMIN', 'SUPER_ADMIN'];

/**
 * Primary top-bar entries, in the order each role should read them. Entries a
 * role may not see are filtered out instead of being hidden with CSS.
 */
export const primaryNav: PageEntry[] = [
  { id: 'classes', label: 'My classes', to: '/practice/classes', icon: GraduationCap, group: 'Teaching', roles: teacher, keywords: 'classes students roadmap progress exams' },
  { id: 'problems', label: 'Problems', to: '/practice', icon: ListChecks, group: 'Practice', roles: ['STUDENT', 'TEACHER'], end: true, groupByRole: { TEACHER: 'Problem library' }, keywords: 'problems catalogue solve practice library' },
  { id: 'study', label: 'Study', to: '/practice/dashboard', icon: BookOpenCheck, group: 'Practice', roles: student, keywords: 'dashboard progress streak analytics playlists profile' },
  { id: 'roadmap', label: 'Roadmap', to: '/practice/roadmap', icon: RouteIcon, group: 'Practice', roles: student, keywords: 'chapters learning path' },
  { id: 'admin', label: 'Admin console', to: '/practice/admin', icon: ShieldCheck, group: 'Administration', roles: admins, labelByRole: { SUPER_ADMIN: 'Platform console' }, keywords: 'administration users classes imports audit analytics universities' },
  { id: 'contests', label: 'Contests', to: '/practice/competitions', icon: Trophy, group: 'Practice', roles: ['STUDENT', 'TEACHER'], groupByRole: { TEACHER: 'Teaching' }, keywords: 'competitions battles event leaderboard' },
  { id: 'exams', label: 'Exams', to: '/practice/exams', icon: ClipboardCheck, group: 'Practice', roles: ['STUDENT', 'TEACHER', 'ADMIN'], groupByRole: { TEACHER: 'Teaching', ADMIN: 'Administration' }, keywords: 'exam lobby results proctoring build grading' },
  { id: 'problem-bank', label: 'Problem bank', to: '/practice/problem-bank', icon: Code2, group: 'Problem library', roles: staff, groupByRole: { ADMIN: 'Administration', SUPER_ADMIN: 'Administration' }, keywords: 'publish draft tests verification library' },
  { id: 'audit', label: 'Audit log', to: '/practice/admin/audit', icon: History, group: 'Administration', roles: ['SUPER_ADMIN'], keywords: 'audit activity changes history' },
  { id: 'analytics', label: 'Analytics', to: '/practice/admin/analytics', icon: BarChart3, group: 'Administration', roles: ['SUPER_ADMIN'], keywords: 'analytics platform usage universities' },
];

/** Secondary "More" pages, mobile drawer groups and the command palette. */
export const utilityNav: PageEntry[] = [
  { id: 'compiler', label: 'Compiler', to: '/practice/compiler', icon: Terminal, group: 'Learn', roles: ['STUDENT', 'TEACHER'], groupByRole: { TEACHER: 'Tools' }, keywords: 'run code scratchpad playground' },
  { id: 'interviews', label: 'Mock interviews', to: '/practice/interviews', icon: MessagesSquare, group: 'Learn', roles: student, keywords: 'interview practice transcript' },
  { id: 'leaderboard', label: 'Leaderboard', to: '/practice/leaderboard', icon: BarChart3, group: 'Learn', roles: student, keywords: 'ranking xp streak' },
  { id: 'certifications', label: 'Certifications', to: '/practice/certifications', icon: Award, group: 'Learn', roles: student, keywords: 'certificate award track' },
  { id: 'editions', label: 'Editions', to: '/practice/editions', icon: Layers, group: 'Learn', roles: student, keywords: 'chapters missions guided' },
  { id: 'plans', label: 'Practice plans', to: '/practice/plans', icon: CalendarCheck, group: 'Learn', roles: student, keywords: 'weekly review plan schedule' },
  { id: 'community', label: 'Community', to: '/practice/community', icon: UsersRound, group: 'Community', roles: student, keywords: 'discussion members' },
  { id: 'placement', label: 'Placement', to: '/practice/placement', icon: BriefcaseBusiness, group: 'Community', roles: student, keywords: 'jobs recruiters readiness' },
  { id: 'teacher-problems', label: 'Contest problems', to: '/practice/competitions/my-problems', icon: GraduationCap, group: 'Problem library', roles: teacher, keywords: 'teacher import contest problems' },
  { id: 'roadmap-editor', label: 'Roadmap editor', to: '/practice/admin/roadmap', icon: MapIcon, group: 'Administration', roles: admins, keywords: 'chapters roadmap authoring' },
  { id: 'notifications', label: 'Notifications', to: '/practice/notifications', icon: Bell, group: 'Community', roles: everyone, groupByRole: { TEACHER: 'Account', ADMIN: 'Account', SUPER_ADMIN: 'Account' }, keywords: 'inbox unread alerts' },
];

export const accountNav: PageEntry[] = [
  {
    id: 'profile-settings',
    label: 'Profile and settings',
    to: '/practice/dashboard?tab=profile',
    toByRole: { TEACHER: '/account/profile', ADMIN: '/account/profile', SUPER_ADMIN: '/account/profile' },
    icon: Settings2,
    group: 'Account',
    roles: everyone,
    keywords: 'public profile handle account settings',
  },
  { id: 'sign-in', label: 'Sign-in methods', to: '/account', icon: KeyRound, group: 'Account', roles: everyone, keywords: 'google password account' },
];

export function canSee(entry: PageEntry, role?: Role): boolean {
  return Boolean(role && entry.roles.includes(role));
}

export function visibleEntries(entries: PageEntry[], role?: Role): PageEntry[] {
  return entries.filter((entry) => canSee(entry, role));
}

export function entryTo(entry: PageEntry, role?: Role): string {
  return (role && entry.toByRole?.[role]) ?? entry.to;
}

export function entryLabel(entry: PageEntry, role?: Role): string {
  return (role && entry.labelByRole?.[role]) ?? entry.label;
}

export function entryGroup(entry: PageEntry, role?: Role): NavGroup {
  return (role && entry.groupByRole?.[role]) ?? entry.group;
}

export const roleHome = (role?: Role): string => {
  switch (role) {
    case 'TEACHER': return '/practice/classes';
    case 'ADMIN':
    case 'SUPER_ADMIN': return '/practice/admin';
    default: return '/practice';
  }
};

/** Administration subpages are owned by the admin console module and filtered by role here. */
export function adminEntries(role?: Role): PageEntry[] {
  if (!role || !admins.includes(role)) return [];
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
  return adminPages(role).map(([path, label]) => ({
    id: `admin-${path}`,
    label,
    to: `/practice/admin/${path}`,
    icon: icons[path] ?? ShieldCheck,
    group: 'Administration' as const,
    roles: admins,
    keywords: `administration ${label.toLowerCase()}`,
  }));
}

/** Every page a role may search or open, deduplicated by destination. */
export function searchablePages(role?: Role): PageEntry[] {
  if (!role) return [];
  const main = [...visibleEntries(primaryNav, role), ...visibleEntries(utilityNav, role), ...visibleEntries(accountNav, role)];
  const seen = new Set(main.map((entry) => entryTo(entry, role)));
  return [...main, ...adminEntries(role).filter((entry) => !seen.has(entry.to))];
}

export interface NavSection {
  id: NavGroup;
  label: NavGroup;
  entries: PageEntry[];
}

/** Mobile drawer sections, ordered by the first group a role encounters. */
export function sectionsForRole(role?: Role): NavSection[] {
  if (!role) return [];
  const entries = [...visibleEntries(primaryNav, role), ...visibleEntries(utilityNav, role), ...visibleEntries(accountNav, role)];
  const sections: NavSection[] = [];
  for (const entry of entries) {
    const group = entryGroup(entry, role);
    let section = sections.find((item) => item.id === group);
    if (!section) {
      section = { id: group, label: group, entries: [] };
      sections.push(section);
    }
    section.entries.push(entry);
  }
  return sections;
}

const browseProblems: Role[] = ['STUDENT', 'TEACHER'];
const examPages: Role[] = ['STUDENT', 'TEACHER', 'ADMIN'];

/**
 * The route guard. Returns the role's home when the page is outside the
 * approved matrix, otherwise null. Public deep links and unknown paths fall
 * through unchanged.
 */
export function guardTarget(role: Role | undefined, pathname: string, search = ''): string | null {
  if (!role) return null;
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const deny = () => roleHome(role);
  const allow = () => null;

  if (clean === '/account' || clean.startsWith('/account/')) return allow();
  // The solver is shared by the problem bank, exams and practice. Opening a
  // problem from an authorised staff page is a legitimate deep link.
  if (clean.startsWith('/solve/')) return allow();
  if (clean === '/practice/solve' || clean.startsWith('/practice/solve/')) return allow();
  if (clean === '/practice') return browseProblems.includes(role) ? allow() : deny();
  if (clean === '/practice/dashboard') return role === 'STUDENT' ? allow() : deny();
  if (clean === '/practice/roadmap') return role === 'STUDENT' ? allow() : deny();
  if (clean === '/practice/roadmap/classes' || clean.startsWith('/practice/roadmap/classes/')) {
    return role === 'TEACHER' ? allow() : deny();
  }
  if (clean === '/practice/competitions') {
    return ['STUDENT', 'TEACHER'].includes(role) ? allow() : deny();
  }
  if (clean === '/practice/competitions/my-problems') return role === 'TEACHER' ? allow() : deny();
  if (clean.startsWith('/practice/competitions/')) {
    return ['STUDENT', 'TEACHER'].includes(role) ? allow() : deny();
  }
  if (clean === '/practice/exams' || clean.startsWith('/practice/exams/')) {
    if (clean.startsWith('/practice/exams/staff')) return role === 'TEACHER' || role === 'ADMIN' ? allow() : deny();
    return examPages.includes(role) ? allow() : deny();
  }
  if (clean === '/practice/compiler') return ['STUDENT', 'TEACHER'].includes(role) ? allow() : deny();
  if (clean === '/practice/interviews' || clean.startsWith('/practice/interviews/')) return role === 'STUDENT' ? allow() : deny();
  if (clean === '/practice/leaderboard') return role === 'STUDENT' ? allow() : deny();
  if (clean === '/practice/certifications') return role === 'STUDENT' ? allow() : deny();
  if (clean === '/practice/editions') return role === 'STUDENT' ? allow() : deny();
  if (clean === '/practice/plans') return role === 'STUDENT' ? allow() : deny();
  if (clean === '/practice/community') return role === 'STUDENT' ? allow() : deny();
  if (clean === '/practice/placement') {
    if (role === 'STUDENT') return allow();
    // Staff keep their existing college, team and review tools through deep
    // links; the learner and recruiter views are not part of a staff workspace.
    const view = new URLSearchParams(search).get('view') ?? 'student';
    const teacherViews = ['college', 'team', 'institution', 'verification', 'reports'];
    const platformViews = ['review', 'team', 'officer-reviews', 'institution-reviews', 'reports'];
    if (role === 'TEACHER' && teacherViews.includes(view)) return allow();
    if (role === 'SUPER_ADMIN' && platformViews.includes(view)) return allow();
    return deny();
  }
  if (clean === '/practice/classes' || clean.startsWith('/practice/classes/')) return role === 'TEACHER' ? allow() : deny();
  if (clean === '/practice/problem-bank') return staff.includes(role) ? allow() : deny();
  if (clean === '/practice/notifications') return allow();
  if (clean === '/practice/admin' || clean.startsWith('/practice/admin/')) return admins.includes(role) ? allow() : deny();

  // Public profiles and verification pages are readable by everyone; unknown
  // paths fall through to the normal not-found screen instead of a redirect.
  if (clean.startsWith('/practice/p/') || clean.startsWith('/practice/verify/') || clean.startsWith('/practice/verify-profile/')) return allow();
  return null;
}

export function matchesPath(entry: PageEntry, pathname: string, search = '', role?: Role): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const [target, targetQuery] = entryTo(entry, role).split('?');
  if (targetQuery) {
    const params = new URLSearchParams(search);
    const match = targetQuery.split('&').every((part) => {
      const [key, value = ''] = part.split('=');
      return params.get(key) === value;
    });
    return clean === target && match;
  }
  if (entry.end) {
    if (target === '/practice') {
      return clean === '/practice' || clean.startsWith('/practice/solve/') || clean.startsWith('/solve/');
    }
    return clean === target;
  }
  return clean === target || clean.startsWith(target + '/');
}

export function labelForRole(role?: Role): string {
  switch (role) {
    case 'STUDENT': return 'Student';
    case 'TEACHER': return 'Teacher';
    case 'ADMIN': return 'Admin';
    case 'SUPER_ADMIN': return 'Super admin';
    default: return 'Guest';
  }
}

export const roleIcon: Record<string, LucideIcon> = {
  STUDENT: UserRound,
  TEACHER: GraduationCap,
  ADMIN: ShieldCheck,
  SUPER_ADMIN: ShieldCheck,
};

export function accountIcon(role?: Role): LucideIcon {
  return (role && roleIcon[role]) || UserRound;
}
