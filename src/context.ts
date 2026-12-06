import { createContext, useContext } from 'react';

export type Route = 'dashboard' | 'syllabus' | 'practice' | 'swot' | 'focus' | 'mentor' | 'settings';

export interface AppCtx {
  version: number;
  refresh: () => void;
  toast: (message: string) => void;
  navigate: (route: Route) => void;
}

export const AppContext = createContext<AppCtx>({
  version: 0,
  refresh: () => undefined,
  toast: () => undefined,
  navigate: () => undefined,
});

export function useApp(): AppCtx {
  return useContext(AppContext);
}
