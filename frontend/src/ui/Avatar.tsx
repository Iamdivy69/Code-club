import type { CSSProperties } from 'react';
import { cx, initials } from './utils';

export type AvatarTone = 'accent' | 'success' | 'violet' | 'warning' | 'danger' | 'neutral';
export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

export interface AvatarProps {
  name: string;
  src?: string | null;
  size?: AvatarSize;
  tone?: AvatarTone;
  className?: string;
  style?: CSSProperties;
}

/** Initials avatar. Decorative by default; the surrounding control supplies the label. */
export function Avatar({ name, src, size = 'md', tone = 'accent', className, style }: AvatarProps) {
  return (
    <span
      className={cx('cc-avatar', `cc-avatar--${size}`, `cc-avatar--${tone}`, className)}
      aria-hidden="true"
      style={style}
    >
      {src ? <img src={src} alt="" /> : <span>{initials(name)}</span>}
    </span>
  );
}
