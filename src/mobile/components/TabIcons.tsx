import { memo } from 'react';

interface TabIconProps {
  active?: boolean;
  size?: number;
}

/** 首页：温润圆拱屋脊（未选精致轮廓，选中饱满实心 + 负空间微弧） */
export const HomeTabIcon = memo(function HomeTabIcon({ active = false, size = 22 }: TabIconProps) {
  if (active) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M10.42 3.74a2.5 2.5 0 0 1 3.16 0l6.25 5.1c.6.49.95 1.22.95 2v7.26a2.9 2.9 0 0 1-2.9 2.9H6.12a2.9 2.9 0 0 1-2.9-2.9v-7.26c0-.78.35-1.51.95-2l6.25-5.1ZM9.65 15.8a.95.95 0 0 0 0 1.9h4.7a.95.95 0 0 0 0-1.9h-4.7Z"
          fill="currentColor"
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4.2 10.6c0-.62.28-1.2.76-1.59l5.8-4.73a1.96 1.96 0 0 1 2.48 0l5.8 4.73c.48.39.76.97.76 1.59v7.1a2.4 2.4 0 0 1-2.4 2.4H6.6a2.4 2.4 0 0 1-2.4-2.4v-7.1Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M9.6 16.55h4.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
});

/** 榜单：无坐标轴三柱圆角音乐排行柱（中峰最高、左右错落律动） */
export const ChartsTabIcon = memo(function ChartsTabIcon({ active = false, size = 22 }: TabIconProps) {
  if (active) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.8" y="10.4" width="4.4" height="9.8" rx="2.2" fill="currentColor" opacity="0.82" />
        <rect x="9.8" y="4.2" width="4.4" height="16" rx="2.2" fill="currentColor" />
        <rect x="15.8" y="7.8" width="4.4" height="12.4" rx="2.2" fill="currentColor" opacity="0.9" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="4.1"
        y="10.8"
        width="3.8"
        height="9"
        rx="1.9"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <rect
        x="10.1"
        y="4.6"
        width="3.8"
        height="15.2"
        rx="1.9"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <rect
        x="16.1"
        y="8.2"
        width="3.8"
        height="11.6"
        rx="1.9"
        stroke="currentColor"
        strokeWidth="1.7"
      />
    </svg>
  );
});

/** 我的：温润闭合比例人物剪影（告别细瘦火柴小人） */
export const MyTabIcon = memo(function MyTabIcon({ active = false, size = 22 }: TabIconProps) {
  if (active) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="7.6" r="4.1" fill="currentColor" />
        <path
          d="M4.6 18.65c0-3.18 3.32-5.45 7.4-5.45s7.4 2.27 7.4 5.45c0 1.18-.96 2.05-2.15 2.05H6.75c-1.19 0-2.15-.87-2.15-2.05Z"
          fill="currentColor"
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle
        cx="12"
        cy="7.8"
        r="3.65"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M5.2 18.35c0-2.75 3.05-4.7 6.8-4.7s6.8 1.95 6.8 4.7c0 .95-.76 1.7-1.72 1.7H6.92c-.96 0-1.72-.75-1.72-1.7Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
});
