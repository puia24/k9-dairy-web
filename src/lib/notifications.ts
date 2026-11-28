import { loadAppSettings } from './appSettings';

export type PushPermissionState = NotificationPermission | 'unsupported';

export interface InAppNotification {
  id: string;
  title: string;
  body: string;
  target: 'admin_orders' | 'my_orders';
  createdAt: number;
}

export interface WatchContextPayload {
  isTeamMember: boolean;
  savedOrderIds: string[];
  customerPhone: string;
  soundEnabled: boolean;
  knownOrders: Record<
    string,
    {
      status: string;
      scheduledDeliveryDate?: string;
      scheduledDeliveryTime?: string;
    }
  >;
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null =
  null;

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
      .then((reg) => {
        reg.update().catch(() => {});
        return reg;
      })
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export async function registerBackgroundOrderSync(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg =
      (await registerNotificationServiceWorker()) ||
      (await navigator.serviceWorker.ready);
    if (!reg) return;

    const regWithSync = reg as ServiceWorkerRegistration & {
      periodicSync?: {
        register: (tag: string, opts: { minInterval: number }) => Promise<void>;
      };
      sync?: {
        register: (tag: string) => Promise<void>;
      };
    };

    if (regWithSync.periodicSync && 'permissions' in navigator) {
      try {
        const status = await navigator.permissions.query({
          name: 'periodic-background-sync' as PermissionName,
        });
        if (status.state === 'granted') {
          await regWithSync.periodicSync.register('k9-order-poll', {
            minInterval: 15 * 60 * 1000,
          });
        }
      } catch {
        // Periodic background sync not granted or unsupported on this browser
      }
    }

    if (regWithSync.sync) {
      await regWithSync.sync.register('k9-order-sync').catch(() => {});
    }
  } catch {
    // Ignore background sync registration errors
  }
}

export async function syncWatchContextToServiceWorker(
  payload: WatchContextPayload
): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await registerNotificationServiceWorker();
    const target = navigator.serviceWorker.controller || reg?.active;
    if (target) {
      target.postMessage({
        type: 'K9_SYNC_WATCH_CONTEXT',
        payload,
      });
    }
  } catch {
    // Ignore messaging errors
  }
}

export async function requestPushPermission(): Promise<PushPermissionState> {
  if (!isPushSupported()) return 'unsupported';
  await registerNotificationServiceWorker();
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      await registerBackgroundOrderSync();
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function triggerBrowserPushNotification(options: {
  title: string;
  body: string;
  tag: string;
  url?: string;
}): Promise<void> {
  if (!isPushSupported() || Notification.permission !== 'granted') {
    return;
  }

  const { soundEnabled } = loadAppSettings();

  // Setting silent: !soundEnabled ensures the device plays its native OS system notification sound
  const payload: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
    requireInteraction?: boolean;
  } = {
    body: options.body,
    tag: options.tag,
    icon: '/icon-192.png',
    badge: '/notification-badge.png',
    renotify: true,
    silent: !soundEnabled,
    requireInteraction: true,
    vibrate: soundEnabled ? [250, 100, 250] : undefined,
    data: { url: options.url || '/' },
  };

  try {
    const reg =
      (await registerNotificationServiceWorker()) ||
      ('serviceWorker' in navigator
        ? await navigator.serviceWorker.ready
        : null);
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

export async function sendTestSystemNotification(): Promise<void> {
  await triggerBrowserPushNotification({
    title: 'K9 Dairy Delights · System Alert Active',
    body: 'Order notifications will use your phone system sound even when the screen is off.',
    tag: `k9-test-alert-${Date.now()}`,
    url: '/',
  });
}
