import type { Route } from './context';

export type IconName =
  | 'dashboard'
  | 'syllabus'
  | 'practice'
  | 'swot'
  | 'focus'
  | 'mentor'
  | 'settings'
  | 'lock'
  | 'bulb'
  | 'menu'
  | 'photo';

export const NAV: { id: Route; label: string; icon: IconName }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'syllabus', label: 'Syllabus', icon: 'syllabus' },
  { id: 'practice', label: 'Practice', icon: 'practice' },
  { id: 'swot', label: 'SWOT', icon: 'swot' },
  { id: 'mentor', label: 'Mentor', icon: 'mentor' },
  { id: 'focus', label: 'Study Mode', icon: 'focus' },
];
