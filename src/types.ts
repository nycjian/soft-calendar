export type ViewMode = 'week' | 'month';
export type Language = 'en' | 'zh';

export interface CalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  title: string;
  meta: string; // location or duration, e.g. "Home", "3h", "Rooftop"
  remind: boolean;
}

export interface AppSettings {
  language: Language;
  showLunar: boolean;
  alwaysOnTop: boolean;
  lockPosition: boolean;
  autoLaunch: boolean;
  scale: number;
}

export interface DesktopApi {
  isElectron: boolean;
  loadData: () => Promise<{
    events?: CalendarEvent[];
    settings?: Partial<AppSettings>;
    autoLaunch?: boolean;
  } | null>;
  saveData: (payload: {
    events: CalendarEvent[];
    settings: AppSettings;
  }) => Promise<boolean>;
  resizeWindow: (width: number, height: number) => Promise<void>;
  startWindowDrag: () => void;
  moveWindowDrag: (dx: number, dy: number) => void;
  endWindowDrag: () => void;
  setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
  setAutoLaunch: (enabled: boolean) => Promise<boolean>;
  hideWindow: () => Promise<void>;
  quitApp: () => Promise<void>;
  testNotification: (title: string, body: string) => Promise<boolean>;
  onSettingsSync: (callback: (patch: Partial<AppSettings>) => void) => () => void;
}

declare global {
  interface Window {
    desktopApi?: DesktopApi;
  }
}
