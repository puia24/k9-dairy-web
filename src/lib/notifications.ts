import { loadAppSettings } from './appSettings';

export type PushPermissionState = NotificationPermission | 'unsupported';

export interface InAppNotification {
  id: string;
  title: string;
  body: string;
  target: 'admin_orders' | 'my_orders';
  createdAt: number;
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function isPushSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getPushPermission(): PushPermissionState {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => reg)
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export async function requestPushPermission(): Promise<PushPermissionState> {
  if (!isPushSupported()) return 'unsupported';
  await registerNotificationServiceWorker();
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function playNotificationChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };

    playTone(587.33, now, 0.14); // D5
    playTone(880.0, now + 0.13, 0.24); // A5

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

export async function triggerBrowserPushNotification(options: {
  title: string;
  body: string;
  tag: string;
  url?: string;
}): Promise<void> {
  if (loadAppSettings().soundEnabled) {
    playNotificationChime();
  }

  if (!isPushSupported() || Notification.permission !== 'granted') {
    return;
  }

  const payload: NotificationOptions & { renotify?: boolean } = {
    body: options.body,
    tag: options.tag,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    renotify: true,
    data: { url: options.url || '/' },
  };

  try {
    const reg = await registerNotificationServiceWorker();
    if (reg && 'showNotification' in reg) {
      await reg.showNotification(options.title, payload);
      return;
    }
  } catch {
    // Fall back to window Notification below
  }

  try {
    new Notification(options.title, payload);
  } catch {
    // Ignore environments where window.Notification constructor is disallowed
  }
}
