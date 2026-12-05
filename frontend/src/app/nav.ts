import {
  Award,
  BarChart3,
  Bell,
  BookOpenCheck,
  BriefcaseBusiness,
  CalendarCheck,
  ClipboardCheck,
  Code2,
  Compass,
  GraduationCap,
  KeyRound,
  Layers,
  ListChecks,
  MessagesSquare,
  Route as RouteIcon,
  Settings2,
  ShieldCheck,
  Terminal,
  Trophy,
  UserRound,
  UsersRound,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { SessionUser } from '../../../shared/src/types/practice';

export type NavGroup = 'Practice' | 'Learn' | 'Community' | 'Teaching' | 'Admin' | 'Account';
export type Role = SessionUser['role'];

export interface PageEntry {
  id: string;
  label: string;
  to: string;
  icon: LucideIcon;
  group: NavGroup;
  keywords?: string;
  roles?: Role[];
  end?: boolean;
  description?: string;
}

const staff: Role[] = ['TEACHER', 'ADMIN', 'SUPER_ADMIN'];
const admins: Role[] = ['ADMIN', 'SUPER_ADMIN'];

export const primaryNav: PageEntry[] = [
  { id: 'problems', label: 'Problems', to: '/practice', icon: ListChecks, group: 'Practice', end: true, keywords: 'problems catalogue solve practice' },
  { id: 'study', label: 'Study', to: '/practice/dashboard', icon: BookOpenCheck, group: 'Practice', keywords: 'dashboard progress streak analytics playlists profile' },
  { id: 'roadmap', label: 'Roadmap', to: '/practice/roadmap', icon: RouteIcon, group: 'Practice', roles: ['STUDENT', 'TEACHER'], keywords: 'chapters learning path' },
  { id: 'contests', label: 'Contests', to: '/practice/competitions', icon: Trophy, group: 'Practice', keywords: 'competitions battles event leaderboard' },
  { id: 'exams', label: 'Exams', to: '/practice/exams', icon: ClipboardCheck, group: 'Practice', keywords: 'exam lobby results proctoring' },
  { id: 'admin', label: 'Admin', to: '/practice/admin', icon: ShieldCheck, group: 'Admin', roles: admins, keywords: 'administration users classes imports audit' },
];

export const utilityNav: PageEntry[] = [
  { id: 'compiler', label: 'Compiler', to: '/practice/compiler', icon: Terminal, group: 'Learn', keywords: 'run code scratchpad playground' },
  { id: 'interviews', label: 'Mock interviews', to: '/practice/interviews', icon: MessagesSquare, group: 'Learn', keywords: 'interview practice transcript' },
  { id: 'leaderboard', label: 'Leaderboard', to: '/practice/leaderboard', icon: BarChart3, group: 'Learn', keywords: 'ranking xp streak' },
  { id: 'certifications', label: 'Certifications', to: '/practice/certifications', icon: Award, group: 'Learn', keywords: 'certificate award track' },
  { id: 'editions', label: 'Editions', to: '/practice/editions', icon: Layers, group: 'Learn', keywords: 'chapters missions guided' },
  { id: 'plans', label: 'Practice plans', to: '/practice/plans', icon: CalendarCheck, group: 'Learn', keywords: 'weekly review plan schedule' },
  { id: 'community', label: 'Community', to: '/practice/community', icon: UsersRound, group: 'Community', keywords: 'discussion members' },
  { id: 'placement', label: 'Placement', to: '/practice/placement', icon: BriefcaseBusiness, group: 'Community', keywords: 'jobs recruiters readiness' },
  { id: 'notifications', label: 'Notifications', to: '/practice/notifications', icon: Bell, group: 'Community', keywords: 'inbox unread alerts' },
  { id: 'problem-bank', label: 'Problem bank', to: '/practice/problem-bank', icon: Code2, group: 'Teaching', roles: staff, keywords: 'publish draft tests verification' },
  { id: 'teacher-problems', label: 'Contest problems', to: '/practice/competitions/my-problems', icon: GraduationCap, group: 'Teaching', roles: staff, keywords: 'teacher import contest problems' },
];

export const accountNav: PageEntry[] = [
  { id: 'my-practice', label: 'Your practice', to: '/practice/dashboard', icon: Compass, group: 'Account', keywords: 'dashboard' },
  { id: 'profile-settings', label: 'Profile and settings', to: '/practice/dashboard?tab=profile', icon: Settings2, group: 'Account', keywords: 'public profile handle leetcode weekly review' },
  { id: 'sign-in', label: 'Sign-in methods', to: '/account', icon: KeyRound, group: 'Account', keywords: 'google password account' },
];

export function canSee(entry: PageEntry, role?: Role): boolean {
  if (!entry.roles) return true;
  return Boolean(role && entry.roles.includes(role));
}

export function visibleEntries(entries: PageEntry[], role?: Role): PageEntry[] {
  return entries.filter((entry) => canSee(entry, role));
}

/** Adds the admin subpages to the palette without duplicating the console's own tabs. */
export function adminEntries(role?: Role, pages: ReadonlyArray<readonly [string, string]> = []): PageEntry[] {
  if (!role || !admins.includes(role)) return [];
  return pages.map(([path, label]) => ({
    id: `admin-${path}`,
    label,
    to: `/practice/admin/${path}`,
    icon: ShieldCheck,
    group: 'Admin' as const,
    keywords: `administration ${label.toLowerCase()}`,
  }));
}

export function searchablePages(role?: Role, adminPages: ReadonlyArray<readonly [string, string]> = []): PageEntry[] {
  const seen = new Set<string>();
  return [...primaryNav, ...adminEntries(role, adminPages), ...utilityNav, ...accountNav]
    .filter((entry) => {
      if (!canSee(entry, role)) return false;
      if (seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    });
}

export function matchesPath(entry: PageEntry, pathname: string, search = ''): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const [target, targetQuery] = entry.to.split('?');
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
