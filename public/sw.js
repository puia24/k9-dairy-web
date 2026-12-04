const CACHE_NAME = 'k9-dairy-shell-v12';
const SW_STATE_CACHE = 'k9-sw-state';
const WATCH_CONTEXT_KEY = '/__k9_watch_context__';
const FIRESTORE_ORDERS_URL =
  'https://firestore.googleapis.com/v1/projects/k9-dairy-live/databases/(default)/documents/orders?pageSize=300';

const APP_SHELL_URLS = [
  '/',
  '/k9-logo.svg',
  '/k9-logo.svg?v=4',
  '/icon-192-v4.png',
  '/icon-512-v4.png',
  '/icon-1024-v4.png',
  '/icon-maskable-512-v4.png',
  '/notification-badge-v2.png',
  '/apple-touch-icon-v4.png',
  '/assets/aistudio/Sweet_Dhoi__1__9fa4181c.jpg',
  '/assets/aistudio/Plain_Dhoi__1__d6663c5e.jpg',
  '/assets/aistudio/Rasmalai__1__7e4fb15c.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== SW_STATE_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/.well-known/')) return;
  if (url.pathname === '/manifest.json') {
    event.respondWith(
      fetch(request).catch(() => caches.match(request))
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (
          response &&
          response.status === 200 &&
          (url.pathname === '/' ||
            url.pathname.endsWith('.png') ||
            url.pathname.endsWith('.jpg') ||
            url.pathname.endsWith('.svg'))
        ) {
          const cloned = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});

function normalizePhone(raw) {
  if (!raw) return '';
  const trimmed = String(raw).trim().toLowerCase();
  if (trimmed.includes('@')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : trimmed;
}

function readFsString(field) {
  if (!field) return '';
  if (typeof field.stringValue === 'string') return field.stringValue;
  return '';
}

function readFsNumber(field) {
  if (!field) return 0;
  if (field.integerValue !== undefined) return Number(field.integerValue) || 0;
  if (field.doubleValue !== undefined) return Number(field.doubleValue) || 0;
  return 0;
}

function readFsBool(field) {
  if (!field) return false;
  return field.booleanValue === true;
}

function parseFirestoreDoc(doc) {
  const fields = doc.fields || {};
  const docId = (doc.name || '').split('/').pop() || '';
  return {
    orderId: readFsString(fields.orderId) || docId,
    customerName: readFsString(fields.customerName) || 'Wholesale Shop',
    deliveryAddress: readFsString(fields.deliveryAddress) || '',
    phone: readFsString(fields.phone) || '',
    status: (readFsString(fields.status) || 'pending').toLowerCase(),
    deleted: readFsBool(fields.deleted),
    createdAt: readFsString(fields.createdAt) || '',
    scheduledDeliveryDate: readFsString(fields.scheduledDeliveryDate) || '',
    scheduledDeliveryTime: readFsString(fields.scheduledDeliveryTime) || '',
    cancelledBy: readFsString(fields.cancelledBy) || '',
    totalCups: readFsNumber(fields.totalCups),
    totalAmount: readFsNumber(fields.totalAmount),
  };
}

function isRecentOrder(createdAt, maxAgeMs = 12 * 60 * 60 * 1000) {
  if (!createdAt) return false;
  const ts = Date.parse(createdAt);
  if (Number.isNaN(ts)) return false;
  const age = Date.now() - ts;
  return age >= -5 * 60 * 1000 && age <= maxAgeMs;
}

async function loadWatchContext() {
  try {
    const cache = await caches.open(SW_STATE_CACHE);
    const res = await cache.match(WATCH_CONTEXT_KEY);
    if (!res) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function saveWatchContext(ctx) {
  try {
    const cache = await caches.open(SW_STATE_CACHE);
    await cache.put(
      WATCH_CONTEXT_KEY,
      new Response(JSON.stringify(ctx), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // Ignore storage errors
  }
}

async function showSystemNotification({ title, body, tag, url, soundEnabled }) {
  const useSound = soundEnabled !== false;
  await self.registration.showNotification(title, {
    body,
    tag,
    icon: '/icon-192-v4.png',
    badge: '/notification-badge-v2.png',
    renotify: true,
    silent: !useSound,
    requireInteraction: true,
    timestamp: Date.now(),
    vibrate: useSound ? [300, 150, 300, 150, 300] : undefined,
    data: { url: url || '/' },
  });
}

async function checkOrdersInBackground() {
  if (self.Notification && Notification.permission !== 'granted') return;

  // If a visible foreground tab is open, its real-time Firestore onSnapshot handles notifications.
  const allClients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  const hasVisibleClient = allClients.some(
    (c) => c.visibilityState === 'visible'
  );
  if (hasVisibleClient) return;

  const ctx = await loadWatchContext();
  if (!ctx) return;

  const res = await fetch(FIRESTORE_ORDERS_URL, { cache: 'no-store' });
  if (!res.ok) return;
  const data = await res.json();
  const docs = Array.isArray(data.documents) ? data.documents : [];
  const orders = docs.map(parseFirestoreDoc).filter((o) => !o.deleted);

  const prevMap = ctx.knownOrders || {};
  const hasBaseline =
    ctx.ordersBaselineReady === true || Object.keys(prevMap).length > 0;
  const nextMap = {};
  const savedIds = Array.isArray(ctx.savedOrderIds) ? ctx.savedOrderIds : [];
  const custPhone = normalizePhone(ctx.customerPhone);
  const soundEnabled = ctx.soundEnabled !== false;
  const notifiedIds = new Set(
    Array.isArray(ctx.notifiedNewOrderIds) ? ctx.notifiedNewOrderIds : []
  );

  for (const order of orders) {
    nextMap[order.orderId] = {
      status: order.status,
      scheduledDeliveryDate: order.scheduledDeliveryDate,
      scheduledDeliveryTime: order.scheduledDeliveryTime,
    };

    if (!hasBaseline) {
      continue;
    }

    const prev = prevMap[order.orderId];

    // 1. Admin / Staff alert only for genuinely new recent pending orders
    if (
      ctx.isTeamMember &&
      !prev &&
      order.status === 'pending' &&
      !notifiedIds.has(order.orderId) &&
      isRecentOrder(order.createdAt)
    ) {
      notifiedIds.add(order.orderId);
      await showSystemNotification({
        title: `New Wholesale Order #${order.orderId}`,
        body: `${order.customerName} (${order.deliveryAddress}) · ${order.totalCups} cups · ₹${order.totalAmount}`,
        tag: `k9-new-order-${order.orderId}`,
        url: '/?admin=1',
        soundEnabled,
      });
    }

    // 2. Customer alert for admin responses
    const isMine =
      savedIds.includes(order.orderId) ||
      (custPhone.length >= 10 && normalizePhone(order.phone) === custPhone);

    if (isMine && prev) {
      const scheduleChanged =
        Boolean(order.scheduledDeliveryDate) &&
        (order.scheduledDeliveryDate !== prev.scheduledDeliveryDate ||
          order.scheduledDeliveryTime !== prev.scheduledDeliveryTime ||
          (prev.status === 'pending' && order.status === 'confirmed'));

      if (scheduleChanged && order.status !== 'cancelled') {
        await showSystemNotification({
          title: `Delivery Scheduled · #${order.orderId}`,
          body: `K9 Dairy confirmed delivery for ${order.scheduledDeliveryDate} (${order.scheduledDeliveryTime}).`,
          tag: `k9-order-update-${order.orderId}`,
          url: '/',
          soundEnabled,
        });
      } else if (order.status === 'delivered' && prev.status !== 'delivered') {
        await showSystemNotification({
          title: `Order Delivered · #${order.orderId}`,
          body: `Your order (${order.totalCups} cups) has been marked delivered.`,
          tag: `k9-order-update-${order.orderId}`,
          url: '/',
          soundEnabled,
        });
      } else if (
        order.status === 'cancelled' &&
        prev.status !== 'cancelled' &&
        !order.cancelledBy.includes('(Shopkeeper)')
      ) {
        await showSystemNotification({
          title: `Order Cancelled · #${order.orderId}`,
          body: `Order #${order.orderId} was cancelled by ${order.cancelledBy || 'Admin'}.`,
          tag: `k9-order-update-${order.orderId}`,
          url: '/',
          soundEnabled,
        });
      }
    }
  }

  await saveWatchContext({
    ...ctx,
    ordersBaselineReady: true,
    knownOrders: nextMap,
    notifiedNewOrderIds: Array.from(notifiedIds).slice(-100),
    updatedAt: Date.now(),
  });
}

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'K9_SYNC_WATCH_CONTEXT' && msg.payload) {
    event.waitUntil(
      loadWatchContext().then((existing) =>
        saveWatchContext({
          ...msg.payload,
          notifiedNewOrderIds: existing?.notifiedNewOrderIds || [],
        })
      )
    );
  } else if (msg.type === 'K9_CHECK_ORDERS_NOW') {
    event.waitUntil(checkOrdersInBackground().catch(() => {}));
  }
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'k9-order-poll') {
    event.waitUntil(checkOrdersInBackground().catch(() => {}));
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'k9-order-sync') {
    event.waitUntil(checkOrdersInBackground().catch(() => {}));
  }
});

// Handle standard Web Push / FCM push messages even when the app is completely closed
self.addEventListener('push', (event) => {
  let title = 'K9 Dairy Delights';
  let body = 'You have a new wholesale order update.';
  let tag = 'k9-dairy-push';
  let url = '/';
  let payloadSound;

  if (event.data) {
    try {
      const payload = event.data.json();
      title =
        (payload.notification && payload.notification.title) ||
        payload.title ||
        title;
      body =
        (payload.notification && payload.notification.body) ||
        payload.body ||
        body;
      tag = payload.tag || tag;
      url = (payload.data && payload.data.url) || payload.url || url;
      if (typeof payload.soundEnabled === 'boolean') {
        payloadSound = payload.soundEnabled;
      }
    } catch {
      const text = event.data.text();
      if (text) body = text;
    }
  }

  event.waitUntil(
    loadWatchContext().then((ctx) => {
      const soundEnabled =
        payloadSound !== undefined
          ? payloadSound
          : ctx
          ? ctx.soundEnabled !== false
          : true;
      return showSystemNotification({
        title,
        body,
        tag,
        url,
        soundEnabled,
      });
    })
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keyRes = await fetch('/api/push/vapid-public-key');
        if (!keyRes.ok) return;
        const { publicKey } = await keyRes.json();
        if (!publicKey) return;
        const padding = '='.repeat((4 - (publicKey.length % 4)) % 4);
        const base64 = (publicKey + padding)
          .replace(/-/g, '+')
          .replace(/_/g, '/');
        const raw = atob(base64);
        const keyBytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) {
          keyBytes[i] = raw.charCodeAt(i);
        }

        const sub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes,
        });
        const ctx = (await loadWatchContext()) || {};
        await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription: sub.toJSON(),
            isTeamMember: Boolean(ctx.isTeamMember),
            customerPhone: ctx.customerPhone || '',
            savedOrderIds: ctx.savedOrderIds || [],
            soundEnabled: ctx.soundEnabled !== false,
          }),
        });
      } catch {
        // Ignore resubscribe failure when offline
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ('focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
