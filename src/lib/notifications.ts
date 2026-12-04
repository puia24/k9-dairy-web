import { loadAppSettings } from './appSettings';

export type PushPermissionState = NotificationPermission | 'unsupported';

export interface InAppNotification {
  id: string;
  title: string;
  body: string;
  target: 'admin_orders' | 'my_orders' | 'catalog';
  createdAt: number;
}

export interface WatchContextPayload {
  isTeamMember: boolean;
  savedOrderIds: string[];
  customerPhone: string;
  soundEnabled: boolean;
  ordersBaselineReady?: boolean;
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
let lastWatchContext: WatchContextPayload | null = null;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function triggerHapticVibration(): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  if (!loadAppSettings().soundEnabled) return;
  try {
    navigator.vibrate([300, 150, 300, 150, 300]);
  } catch {
    // Ignore unsupported or blocked vibration
  }
}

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
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
        return reg;
      })
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const reg =
      (await registerNotificationServiceWorker()) ||
      (await navigator.serviceWorker.ready);
    if (!reg || !('pushManager' in reg)) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

let serverPushSynced = false;

function arraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export async function hasActivePushSubscription(): Promise<boolean> {
  if (!serverPushSynced) return false;
  const sub = await getActivePushSubscription();
  return Boolean(sub?.endpoint);
}

export async function ensureWebPushSubscription(
  contextOverride?: Partial<WatchContextPayload>
): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') {
    return false;
  }
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }

  try {
    await registerNotificationServiceWorker();
    const reg = await navigator.serviceWorker.ready;
    if (!reg || !('pushManager' in reg)) {
      return false;
    }

    const keyRes = await fetch('/api/push/vapid-public-key');
    if (!keyRes.ok) return false;
    const keyData = (await keyRes.json()) as { publicKey?: string };
    if (!keyData.publicKey) return false;

    const expectedKey = urlBase64ToUint8Array(keyData.publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options?.applicationServerKey) {
      const existingKey = new Uint8Array(sub.options.applicationServerKey);
      if (!arraysEqual(existingKey, expectedKey)) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKey as unknown as BufferSource,
      });
    }

    const ctx = {
      isTeamMember:
        contextOverride?.isTeamMember ?? lastWatchContext?.isTeamMember ?? false,
      customerPhone:
        contextOverride?.customerPhone ?? lastWatchContext?.customerPhone ?? '',
      savedOrderIds:
        contextOverride?.savedOrderIds ?? lastWatchContext?.savedOrderIds ?? [],
      soundEnabled:
        contextOverride?.soundEnabled ??
        lastWatchContext?.soundEnabled ??
        loadAppSettings().soundEnabled,
    };

    const syncRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        ...ctx,
      }),
    });

    serverPushSynced = syncRes.ok;
    return syncRes.ok;
  } catch {
    serverPushSynced = false;
    return false;
  }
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
  lastWatchContext = payload;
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
    if (isPushSupported() && Notification.permission === 'granted') {
      await ensureWebPushSubscription(payload);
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
      await ensureWebPushSubscription();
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
  triggerHapticVibration();

  const payload: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
    requireInteraction?: boolean;
  } = {
    body: options.body,
    tag: options.tag,
    icon: '/icon-192-v4.png',
    badge: '/notification-badge-v2.png',
    renotify: true,
    silent: !soundEnabled,
    requireInteraction: true,
    vibrate: soundEnabled ? [300, 150, 300, 150, 300] : undefined,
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

export async function sendTestSystemNotification(): Promise<{
  ok: boolean;
  via: 'server_push' | 'local' | 'none';
}> {
  triggerHapticVibration();

  try {
    const synced = await ensureWebPushSubscription();
    const sub = await getActivePushSubscription();
    if (synced && sub?.endpoint) {
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          soundEnabled: loadAppSettings().soundEnabled,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean };
        if (data.ok) {
          return { ok: true, via: 'server_push' };
        }
      }
    }
  } catch {
    // Fallback to direct Service Worker notification below
  }

  await triggerBrowserPushNotification({
    title: 'K9 Dairy Delights · System Alert Active',
    body: 'Order notifications will use your phone system sound & vibration even when the app is closed.',
    tag: `k9-test-alert-${Date.now()}`,
    url: '/',
  });
  return { ok: isPushSupported() && Notification.permission === 'granted', via: 'local' };
}
