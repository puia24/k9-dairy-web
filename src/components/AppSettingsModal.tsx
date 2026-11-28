import {
  Bell,
  BellRing,
  Check,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppFontScale, AppSettings, AppThemeId } from '../types';
import {
  APP_THEMES,
  DEFAULT_APP_SETTINGS,
} from '../lib/appSettings';
import {
  PushPermissionState,
  sendTestSystemNotification,
} from '../lib/notifications';

interface AppSettingsModalProps {
  settings: AppSettings;
  pushPermission: PushPermissionState;
  onUpdateSettings: (next: AppSettings) => void;
  onEnablePush: () => void;
  onClose: () => void;
}

export function AppSettingsModal({
  settings,
  pushPermission,
  onUpdateSettings,
  onEnablePush,
  onClose,
}: AppSettingsModalProps) {
  const handleSelectTheme = (themeId: AppThemeId) => {
    onUpdateSettings({
      ...settings,
      theme: themeId,
      hasCustomTheme: true,
    });
  };

  const handleSelectFontScale = (fontScale: AppFontScale) => {
    onUpdateSettings({
      ...settings,
      fontScale,
    });
  };

  const handleToggleSound = () => {
    const nextSound = !settings.soundEnabled;
    onUpdateSettings({
      ...settings,
      soundEnabled: nextSound,
    });
  };

  const handleSelectDefaultTab = (defaultTab: 'catalog' | 'my_orders') => {
    onUpdateSettings({
      ...settings,
      defaultTab,
    });
  };

  const handleReset = () => {
    onUpdateSettings({
      ...DEFAULT_APP_SETTINGS,
      hasCustomTheme: false,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#132B45]/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-settings-title"
    >
      <div className="w-full max-w-md bg-white rounded-3xl border border-[#D5E0EC] p-5 sm:p-6 shadow-xl space-y-5 my-auto max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#EAF0F6]">
          <div className="flex items-center gap-2.5 text-[#132B45]">
            <SlidersHorizontal className="w-5 h-5 text-[#1D4B7A] shrink-0" />
            <div>
              <h2 id="app-settings-title" className="text-lg font-bold">
                App Settings
              </h2>
              <p className="text-xs text-[#4E657E]">
                Customize app theme, text size, and notifications
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close app settings"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#4E657E] hover:bg-[#EAF2FA] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. Theme Selector */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#1D4B7A]" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#132B45]">
              App Theme
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-2">
            {APP_THEMES.map((theme) => {
              const active = settings.theme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => handleSelectTheme(theme.id)}
                  className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#1D4B7A] bg-[#FAF5E9] ring-1 ring-[#1D4B7A]/30'
                      : 'border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="flex items-center -space-x-1.5 shrink-0"
                      aria-hidden="true"
                    >
                      <span
                        className="w-5 h-5 rounded-full border border-black/15"
                        style={{ backgroundColor: theme.swatches.primary }}
                      />
                      <span
                        className="w-5 h-5 rounded-full border border-black/15"
                        style={{ backgroundColor: theme.swatches.bg }}
                      />
                      <span
                        className="w-5 h-5 rounded-full border border-black/15"
                        style={{ backgroundColor: theme.swatches.accent }}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#132B45] truncate">
                        {theme.name}
                      </p>
                      <p className="text-[11px] text-[#4E657E] truncate">
                        {theme.subtitle}
                      </p>
                    </div>
                  </div>

                  {active && (
                    <span className="w-6 h-6 rounded-full bg-[#1D4B7A] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Display / Text Size */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#132B45]">
            Display Text Size
          </h3>
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#EAF0F6] rounded-xl">
            {(
              [
                ['compact', 'Compact'],
                ['standard', 'Standard'],
                ['large', 'Large'],
              ] as [AppFontScale, string][]
            ).map(([scale, label]) => (
              <button
                key={scale}
                type="button"
                onClick={() => handleSelectFontScale(scale)}
                className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                  settings.fontScale === scale
                    ? 'bg-white text-[#132B45] shadow-sm'
                    : 'text-[#4E657E] hover:text-[#132B45]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* 3. Default Start Tab */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#132B45]">
            Default Opening View
          </h3>
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#EAF0F6] rounded-xl">
            <button
              type="button"
              onClick={() => handleSelectDefaultTab('catalog')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                settings.defaultTab === 'catalog'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              Wholesale Shop
            </button>
            <button
              type="button"
              onClick={() => handleSelectDefaultTab('my_orders')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                settings.defaultTab === 'my_orders'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              My Orders
            </button>
          </div>
        </div>

        {/* 4. Notifications & System Sound */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#132B45]">
            Alerts &amp; System Sound
          </h3>

          <button
            type="button"
            onClick={handleToggleSound}
            className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] flex items-center justify-between gap-3 cursor-pointer text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#1D4B7A] shrink-0" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#4E657E] shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#132B45]">
                  System Notification Sound
                </p>
                <p className="text-[11px] text-[#4E657E] truncate">
                  Uses your phone&apos;s default alert tone &amp; vibration
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-bold shrink-0 ${
                settings.soundEnabled ? 'text-[#166534]' : 'text-[#4E657E]'
              }`}
            >
              {settings.soundEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          {pushPermission !== 'unsupported' && (
            <div className="rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-xs font-semibold text-[#132B45]">
                {pushPermission === 'granted' ? (
                  <BellRing className="w-4 h-4 text-[#166534]" />
                ) : (
                  <Bell className="w-4 h-4 text-[#1D4B7A]" />
                )}
                Background &amp; Lockscreen Alerts
              </span>

              {pushPermission === 'granted' ? (
                <button
                  type="button"
                  onClick={() => sendTestSystemNotification()}
                  className="min-h-[32px] px-3 py-1 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#166534] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Test Alert
                </button>
              ) : pushPermission === 'denied' ? (
                <span className="text-xs font-semibold text-[#991B1B]">
                  Blocked
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onEnablePush}
                  className="min-h-[32px] px-3 py-1 rounded-lg bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Enable
                </button>
              )}
            </div>
          )}
        </div>

        <div className="pt-2 border-t border-[#EAF0F6] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-xs font-semibold text-[#4E657E] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
