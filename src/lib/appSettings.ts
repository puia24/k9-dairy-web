import { AppFontScale, AppSettings, AppThemeId } from '../types';

const APP_SETTINGS_KEY = 'k9_dairy_app_settings';

export interface ThemeOption {
  id: AppThemeId;
  name: string;
  subtitle: string;
  themeColor: string;
  swatches: {
    bg: string;
    card: string;
    primary: string;
    accent: string;
  };
}

export const APP_THEMES: ThemeOption[] = [
  {
    id: 'classic',
    name: 'K9 Classic Navy',
    subtitle: 'Clean milk-blue & cream',
    themeColor: '#1D4B7A',
    swatches: {
      bg: '#F6F9FC',
      card: '#FFFFFF',
      primary: '#1D4B7A',
      accent: '#FAF5E9',
    },
  },
  {
    id: 'warm_cream',
    name: 'Fresh Buttercream',
    subtitle: 'Warm dairy gold & navy',
    themeColor: '#1E3A8A',
    swatches: {
      bg: '#FFFBEB',
      card: '#FFFFFF',
      primary: '#1E3A8A',
      accent: '#FEF3C7',
    },
  },
  {
    id: 'meadow_green',
    name: 'Meadow Dairy',
    subtitle: 'Fresh pasture emerald',
    themeColor: '#14532D',
    swatches: {
      bg: '#F3FAF6',
      card: '#FFFFFF',
      primary: '#166534',
      accent: '#DCFCE7',
    },
  },
  {
    id: 'royal_plum',
    name: 'Royal Berry',
    subtitle: 'Rich plum & soft cream',
    themeColor: '#6B21A8',
    swatches: {
      bg: '#FAF5FF',
      card: '#FFFFFF',
      primary: '#6B21A8',
      accent: '#F3E8FF',
    },
  },
  {
    id: 'midnight_dark',
    name: 'Midnight Dark',
    subtitle: 'Low-glare night theme',
    themeColor: '#0B1320',
    swatches: {
      bg: '#0B1320',
      card: '#131F33',
      primary: '#3B82F6',
      accent: '#1E293B',
    },
  },
];

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'classic',
  hasCustomTheme: false,
  fontScale: 'standard',
  soundEnabled: true,
  defaultTab: 'catalog',
};

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(APP_SETTINGS_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const validTheme = APP_THEMES.some((t) => t.id === parsed.theme)
      ? (parsed.theme as AppThemeId)
      : DEFAULT_APP_SETTINGS.theme;
    const validScale: AppFontScale =
      parsed.fontScale === 'compact' ||
      parsed.fontScale === 'standard' ||
      parsed.fontScale === 'large'
        ? parsed.fontScale
        : DEFAULT_APP_SETTINGS.fontScale;

    return {
      theme: validTheme,
      hasCustomTheme: Boolean(parsed.hasCustomTheme),
      fontScale: validScale,
      soundEnabled:
        parsed.soundEnabled !== undefined ? Boolean(parsed.soundEnabled) : true,
      defaultTab: parsed.defaultTab === 'my_orders' ? 'my_orders' : 'catalog',
    };
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function saveAppSettings(settings: AppSettings) {
  try {
    localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function applyAppSettingsToDom(settings: AppSettings) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  if (settings.theme === 'classic') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', settings.theme);
  }

  root.style.fontSize =
    settings.fontScale === 'compact'
      ? '15px'
      : settings.fontScale === 'large'
      ? '17px'
      : '16px';

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const themeDef = APP_THEMES.find((t) => t.id === settings.theme);
  if (themeMeta && themeDef) {
    themeMeta.setAttribute('content', themeDef.themeColor);
  }
}
