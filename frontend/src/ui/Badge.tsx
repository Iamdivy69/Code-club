import type { ReactNode } from 'react';
import { CheckCircle2, CircleDashed, Clock3, MemoryStick, OctagonAlert, TerminalSquare } from 'lucide-react';
import { cx } from './utils';

export type BadgeTone =
  | 'neutral'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'violet'
  | 'orange'
  | 'pink';

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  icon?: ReactNode;
  dot?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  title?: string;
}

export function Badge({ tone = 'neutral', children, icon, dot, size = 'md', className, title }: BadgeProps) {
  return (
    <span className={cx('cc-badge', `cc-badge--${tone}`, `cc-badge--${size}`, className)} title={title}>
      {dot && <span className="cc-badge__dot" aria-hidden="true" />}
      {icon}
      {children}
    </span>
  );
}

const difficultyTones: Record<string, BadgeTone> = {
  EASY: 'success',
  MEDIUM: 'warning',
  HARD: 'danger',
};

export function DifficultyBadge({ difficulty, className }: { difficulty: string; className?: string }) {
  const key = difficulty.toUpperCase();
  const label = key.charAt(0) + key.slice(1).toLowerCase();
  return <Badge tone={difficultyTones[key] ?? 'neutral'} size="sm" className={className}>{label}</Badge>;
}

const verdictMap: Array<{ match: RegExp; tone: BadgeTone; icon: ReactNode }> = [
  { match: /^accepted$/i, tone: 'success', icon: <CheckCircle2 size={12} aria-hidden="true" /> },
  { match: /^wrong answer$/i, tone: 'danger', icon: <OctagonAlert size={12} aria-hidden="true" /> },
  { match: /time limit/i, tone: 'warning', icon: <Clock3 size={12} aria-hidden="true" /> },
  { match: /memory limit/i, tone: 'violet', icon: <MemoryStick size={12} aria-hidden="true" /> },
  { match: /runtime error/i, tone: 'orange', icon: <TerminalSquare size={12} aria-hidden="true" /> },
  { match: /compil(?:e|ation) error/i, tone: 'pink', icon: <CircleDashed size={12} aria-hidden="true" /> },
];

export function VerdictBadge({ verdict, className }: { verdict: string; className?: string }) {
  const match = verdictMap.find((entry) => entry.match.test(verdict));
  return (
    <Badge tone={match?.tone ?? 'neutral'} icon={match?.icon} className={className}>
      {verdict}
    </Badge>
  );
}

const roleTones: Record<string, { tone: BadgeTone; label: string }> = {
  STUDENT: { tone: 'info', label: 'Student' },
  TEACHER: { tone: 'violet', label: 'Teacher' },
  ADMIN: { tone: 'warning', label: 'Admin' },
  SUPER_ADMIN: { tone: 'danger', label: 'Super admin' },
};

export function RoleBadge({ role, className }: { role: string; className?: string }) {
  const value = roleTones[role.toUpperCase()] ?? { tone: 'neutral' as BadgeTone, label: role };
  return <Badge tone={value.tone} size="sm" className={className}>{value.label}</Badge>;
}

export function StatusBadge({
  tone = 'neutral',
  children,
  dot = true,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return <Badge tone={tone} dot={dot} size="sm" className={className}>{children}</Badge>;
}
