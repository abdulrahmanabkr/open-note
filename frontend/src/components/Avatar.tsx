import { assetUrl } from '../api/client';
import { initials } from '../lib/format';

interface AvatarProps {
  name: string | null | undefined;
  size?: 'sm' | 'md' | 'lg';
  tone?: number;
  /** Relative `/uploads/...` path (or absolute URL) of the user's picture. */
  src?: string | null;
}

export function Avatar({ name, size = 'md', tone, src }: AvatarProps) {
  const palette = ['sage', 'amber', 'clay', 'indigo', 'sand'];
  const index = tone ?? (name ? name.charCodeAt(0) % palette.length : 0);

  if (src) {
    return (
      <span className={`avatar avatar--${size} avatar--${palette[index]} avatar--photo`}>
        <img src={assetUrl(src)} alt={name ? `${name}'s profile picture` : 'Profile picture'} loading="lazy" />
      </span>
    );
  }

  return (
    <span className={`avatar avatar--${size} avatar--${palette[index]}`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
