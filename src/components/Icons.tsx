// Inline stroke icons, matching the icon weight of the design reference.
// No icon dependency: they inherit currentColor and invert on the black nav pill.

import type { IconName } from '../nav';

const PATHS: Record<IconName, string> = {
  dashboard: 'M4 4.5h5.5V10H4zM14.5 4.5H20V10h-5.5zM4 14h5.5v5.5H4zM14.5 14H20v5.5h-5.5z',
  syllabus: 'M12 6.5C10.5 5.2 8.4 4.6 5 4.6v13c3.4 0 5.5.6 7 1.9 1.5-1.3 3.6-1.9 7-1.9v-13c-3.4 0-5.5.6-7 1.9zM12 6.5v13',
  practice: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.5 12.2l2.4 2.4 4.6-4.8',
  swot: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4zM12 11.4a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2z',
  mentor: 'M20 12.4c0 3.4-3.6 6.1-8 6.1-.9 0-1.8-.1-2.6-.3L5 20l1-3.4c-1.2-1.1-2-2.5-2-4.2 0-3.4 3.6-6.1 8-6.1s8 2.7 8 6.1z',
  focus: 'M12 8.2a5.6 5.6 0 1 0 0 11.2 5.6 5.6 0 0 0 0-11.2zM12 11.8v3l1.7 1.2M9.8 4.4h4.4M12 4.4v3.8',
  settings: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1M13 5v4M7 10v4M15 15v4',
  lock: 'M7.5 10.5V8a4.5 4.5 0 0 1 9 0v2.5M5.5 10.5h13v9h-13z',
  bulb: 'M12 3.5a5.5 5.5 0 0 0-3.3 9.9v2.1h6.6v-2.1A5.5 5.5 0 0 0 12 3.5zM9.5 18.5h5M10.5 21h3',
  menu: 'M4 7h16M4 12h16M4 17h16',
  photo: 'M4 6.5h16v11H4zM8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM5 16l4.5-4 3 2.5 2.5-2 4 3.5',
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: 'none' }}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
