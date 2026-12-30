import { memo } from 'react';
import type { PlaybackMode } from '../../state/store';

interface IconProps {
  size?: number;
  active?: boolean;
}

/** 歌词：圆润引号气泡（未选精炼轮廓 + 实心双引号，选中切换饱满实心反白） */
export const LyricsDockIcon = memo(function LyricsDockIcon({ size = 21, active = false }: IconProps) {
  if (active) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 3.4C6.95 3.4 3.2 6.85 3.2 11.35c0 2.02.8 3.85 2.13 5.22-.18 1.25-.68 2.48-1.45 3.4-.28.34-.02.84.42.78 1.72-.22 3.36-.88 4.62-1.76.96.26 1.99.41 3.08.41 5.05 0 8.8-3.45 8.8-7.95S17.05 3.4 12 3.4Zm-1.35 8.15c0 1.46-.84 2.52-2.25 2.9-.32.09-.64-.14-.64-.47v-.36c0-.22.15-.41.36-.47.62-.19 1-.66 1.04-1.35h-.56c-.66 0-1.15-.49-1.15-1.15v-.6c0-.66.49-1.15 1.15-1.15h.9c.66 0 1.15.49 1.15 1.15v1.5Zm5.95 0c0 1.46-.84 2.52-2.25 2.9-.32.09-.64-.14-.64-.47v-.36c0-.22.15-.41.36-.47.62-.19 1-.66 1.04-1.35h-.56c-.66 0-1.15-.49-1.15-1.15v-.6c0-.66.49-1.15 1.15-1.15h.9c.66 0 1.15.49 1.15 1.15v1.5Z"
          fill="currentColor"
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 4.1c-4.55 0-8 3.12-8 7.2 0 1.84.72 3.52 1.94 4.78.18.18.25.44.19.69-.18.8-.52 1.62-.98 2.31 1.24-.22 2.42-.68 3.38-1.31.22-.14.48-.18.73-.12.87.22 1.79.35 2.74.35 4.55 0 8-3.12 8-7.2s-3.45-6.7-8-6.7Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.55 9.35h1.05c.5 0 .9.4.9.9v1.3c0 1.1-.62 1.94-1.66 2.28"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <rect x="7.85" y="9.1" width="2.7" height="2.65" rx="0.85" fill="currentColor" />
      <path
        d="M14.15 9.35h1.05c.5 0 .9.4.9.9v1.3c0 1.1-.62 1.94-1.66 2.28"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <rect x="13.45" y="9.1" width="2.7" height="2.65" rx="0.85" fill="currentColor" />
    </svg>
  );
});

/** 播放模式：圆润流线循环 / 单曲循环(1) / S 型随机播放 */
export const ModeDockIcon = memo(function ModeDockIcon({
  mode,
  size = 21,
}: {
  mode: PlaybackMode;
  size?: number;
}) {
  if (mode === 'shuffle') {
    return (
      <span key="shuffle" className="mode-glyph" aria-hidden="true">
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M3.75 7.5h2.35c1.75 0 3.05.92 4.1 2.4l3.55 5.05c1.05 1.48 2.35 2.3 4.1 2.3h1.4"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
          <path
            d="M3.75 17.25h2.35c1.75 0 3.05-.82 4.1-2.3l.72-1.02m2.2-3.12.63-.91c1.05-1.48 2.35-2.4 4.1-2.4h1.4"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
          <path
            d="M17.4 4.85 20.85 7.5l-3.45 2.65V4.85Z"
            fill="currentColor"
          />
          <path
            d="M17.4 14.6 20.85 17.25l-3.45 2.65V14.6Z"
            fill="currentColor"
          />
        </svg>
      </span>
    );
  }

  return (
    <span key={mode} className="mode-glyph" aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M4.25 11.4V10c0-1.93 1.57-3.5 3.5-3.5h9.1"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
        />
        <path
          d="M16.25 3.95 20 6.5l-3.75 2.55V3.95Z"
          fill="currentColor"
        />
        <path
          d="M19.75 12.6V14c0 1.93-1.57 3.5-3.5 3.5H7.15"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
        />
        <path
          d="M7.75 20.05 4 17.5l3.75-2.55v5.1Z"
          fill="currentColor"
        />
        {mode === 'single' && (
          <path
            d="M11.15 10.55 12.45 9.6v4.85"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </span>
  );
});

/** 播放队列：Apple Music 风格上胶囊曲目块 + 匀称圆润队列条 */
export const QueueDockIcon = memo(function QueueDockIcon({ size = 21, active = false }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="4"
        y="4.5"
        width="16"
        height="4.4"
        rx="2.2"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <circle cx="5.2" cy="13.5" r="1.15" fill="currentColor" />
      <path
        d="M9 13.5h10.75"
        stroke="currentColor"
        strokeWidth={active ? '2.05' : '1.85'}
        strokeLinecap="round"
      />
      <circle cx="5.2" cy="18.25" r="1.15" fill="currentColor" />
      <path
        d="M9 18.25h7.6"
        stroke="currentColor"
        strokeWidth={active ? '2.05' : '1.85'}
        strokeLinecap="round"
      />
    </svg>
  );
});

/** 评论：有机圆润气泡 + 双短语线（取代方角方框，选中切换饱满实心反白） */
export const CommentsDockIcon = memo(function CommentsDockIcon({
  size = 21,
  active = false,
}: IconProps) {
  if (active) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 3.6c-4.95 0-8.6 3.32-8.6 7.6 0 1.98.78 3.77 2.08 5.1-.18 1.2-.65 2.38-1.38 3.26-.28.34-.02.84.42.78 1.66-.22 3.24-.85 4.46-1.7.95.25 1.96.38 3.02.38 4.95 0 8.6-3.32 8.6-7.62S16.95 3.6 12 3.6ZM8.6 9.35a.9.9 0 0 0 0 1.8h6.8a.9.9 0 0 0 0-1.8H8.6Zm0 3.45a.9.9 0 0 0 0 1.8h4.2a.9.9 0 0 0 0-1.8H8.6Z"
          fill="currentColor"
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 4.1c-4.55 0-8 3.06-8 7.05 0 1.82.72 3.48 1.92 4.72.18.18.25.44.19.68-.18.78-.5 1.58-.96 2.26 1.22-.22 2.38-.66 3.34-1.28.22-.14.48-.18.73-.12.86.22 1.78.34 2.78.34 4.55 0 8-3.06 8-7.05S16.55 4.1 12 4.1Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.75 9.85h6.5M8.75 13.35h4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
});
