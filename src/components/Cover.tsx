import { memo, useState, type ReactNode } from 'react';
import { Music2 } from 'lucide-react';

export const Cover = memo(function Cover({
  url,
  alt = '',
  className = '',
  iconSize = 18,
  loading = 'lazy',
}: {
  url: string | null | undefined;
  alt?: string;
  className?: string;
  iconSize?: number;
  loading?: 'lazy' | 'eager';
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(url) && failedUrl !== url;

  return (
    <div className={`cover ${className}`}>
      {showImage ? (
        <img
          src={url!}
          alt={alt}
          draggable={false}
          loading={loading}
          decoding="async"
          onError={() => setFailedUrl(url ?? null)}
        />
      ) : (
        <span className="cover-fallback">
          <Music2 size={iconSize} aria-hidden="true" />
        </span>
      )}
    </div>
  );
});

export const PlatformDot = memo(function PlatformDot({
  platform,
  size = 6,
  dim = false,
}: {
  platform: 'netease' | 'qqmusic';
  size?: number;
  dim?: boolean;
}) {
  return (
    <span
      className={`platform-dot${dim ? ' dim' : ''}`}
      data-platform={platform}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
});

export const EmptyState = memo(function EmptyState({
  text,
  actionLabel,
  onAction,
  icon,
}: {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <p>{text}</p>
      {actionLabel && onAction && (
        <button type="button" className="pill-btn" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
});
