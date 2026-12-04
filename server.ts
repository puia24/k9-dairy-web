import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type * as WebPushTypes from 'web-push';
import { initializeApp, getApps, getApp } from 'firebase/app';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof WebPushTypes;
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  deleteField,
  onSnapshot,
} from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

const firebaseConfig = {
  apiKey: 'AIzaSyBV9dUtaqXEEZqOCg4m4MkgCJfcGEdkSS0',
  authDomain: 'k9-dairy-live.firebaseapp.com',
  projectId: 'k9-dairy-live',
  storageBucket: 'k9-dairy-live.firebasestorage.app',
  messagingSenderId: '7266420727',
  appId: '1:7266420727:web:b868dcaa96b550bae290f2',
  measurementId: 'G-D9F7V9DCN0',
};

const firebaseApp =
  getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);

interface PushSubscriptionPayload {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

interface StoredPushSub {
  id: string;
  subscription: PushSubscriptionPayload;
  isTeamMember: boolean;
  customerPhone: string;
  savedOrderIds: string[];
  soundEnabled: boolean;
  updatedAt: string;
}

interface ServerOrderSnapshot {
  orderId: string;
  customerName: string;
  deliveryAddress: string;
  phone: string;
  status: string;
  deleted: boolean;
  createdAt: string;
  scheduledDeliveryDate: string;
  scheduledDeliveryTime: string;
  cancelledBy: string;
  itemsAdjustedAt: string;
  totalCups: number;
  totalAmount: number;
}

function normalizeIdentifier(raw: unknown): string {
  if (!raw) return '';
  const trimmed = String(raw).trim().toLowerCase();
  if (trimmed.includes('@')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : trimmed;
}

function subscriptionDocId(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

function normalizeOrder(
  raw: Record<string, unknown>,
  docId: string
): ServerOrderSnapshot {
  const orderId =
    typeof raw.orderId === 'string' && raw.orderId.trim()
      ? raw.orderId.trim()
      : docId;
  return {
    orderId,
    customerName: String(raw.customerName || 'Wholesale Shop'),
    deliveryAddress: String(raw.deliveryAddress || ''),
    phone: String(raw.phone || ''),
    status: String(raw.status || 'pending').toLowerCase(),
    deleted: raw.deleted === true,
    createdAt: String(raw.createdAt || ''),
    scheduledDeliveryDate: String(raw.scheduledDeliveryDate || ''),
    scheduledDeliveryTime: String(raw.scheduledDeliveryTime || ''),
    cancelledBy: String(raw.cancelledBy || ''),
    itemsAdjustedAt: String(raw.itemsAdjustedAt || ''),
    totalCups: Number(raw.totalCups || 0) || 0,
    totalAmount: Number(raw.totalAmount || 0) || 0,
  };
}

let vapidPublicKey = process.env.VAPID_PUBLIC_KEY || '';
let vapidPrivateKey = process.env.VAPID_PRIVATE_KEY || '';
let vapidReadyPromise: Promise<string> | null = null;

async function ensureVapidReady(): Promise<string> {
  if (vapidPublicKey && vapidPrivateKey) {
    return vapidPublicKey;
  }
  if (!vapidReadyPromise) {
    vapidReadyPromise = (async () => {
      try {
        const ref = doc(db, 'settings', 'webPushVapid');
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const data = snap.data() as {
            publicKey?: string;
            privateKey?: string;
          };
          if (data.publicKey && data.privateKey) {
            vapidPublicKey = data.publicKey;
            vapidPrivateKey = data.privateKey;
            webpush.setVapidDetails(
              'mailto:admin@k9dairydelights.com',
              vapidPublicKey,
              vapidPrivateKey
            );
            return vapidPublicKey;
          }
        }

        const generated = webpush.generateVAPIDKeys();
        vapidPublicKey = generated.publicKey;
        vapidPrivateKey = generated.privateKey;
        await setDoc(ref, {
          publicKey: vapidPublicKey,
          privateKey: vapidPrivateKey,
          createdAt: new Date().toISOString(),
        }).catch(() => {});

        webpush.setVapidDetails(
          'mailto:admin@k9dairydelights.com',
          vapidPublicKey,
          vapidPrivateKey
        );
        return vapidPublicKey;
      } catch (err) {
        vapidReadyPromise = null;
        throw err;
      }
    })();
  }
  return vapidReadyPromise;
}

const subscriptionsMap = new Map<string, StoredPushSub>();
const recentlyNotified = new Map<string, number>();
let subscriptionsLoadedPromise: Promise<void> | null = null;
let lastSubscriptionsFetchAt = 0;

function applySubscriptionsRecord(raw: Record<string, unknown> | undefined) {
  if (!raw) return;
  const subsObj = (raw.subscriptions && typeof raw.subscriptions === 'object'
    ? raw.subscriptions
    : {}) as Record<string, Partial<StoredPushSub>>;

  const next = new Map<string, StoredPushSub>();
  for (const [id, data] of Object.entries(subsObj)) {
    if (data && data.subscription?.endpoint && data.subscription.keys?.p256dh) {
      next.set(id, {
        id,
        subscription: data.subscription,
        isTeamMember: Boolean(data.isTeamMember),
        customerPhone: String(data.customerPhone || ''),
        savedOrderIds: Array.isArray(data.savedOrderIds)
          ? data.savedOrderIds
          : [],
        soundEnabled: data.soundEnabled !== false,
        updatedAt: String(data.updatedAt || ''),
      });
    }
  }
  subscriptionsMap.clear();
  for (const [k, v] of next.entries()) {
    subscriptionsMap.set(k, v);
  }
  lastSubscriptionsFetchAt = Date.now();
}

async function ensureSubscriptionsLoaded(forceRefresh = false): Promise<void> {
  const isStale = Date.now() - lastSubscriptionsFetchAt > 30_000;
  if (!forceRefresh && !isStale && subscriptionsLoadedPromise) {
    return subscriptionsLoadedPromise;
  }

  subscriptionsLoadedPromise = (async () => {
    try {
      const snap = await getDoc(doc(db, 'settings', 'pushSubscriptions'));
      if (snap.exists()) {
        applySubscriptionsRecord(snap.data() as Record<string, unknown>);
      }
    } catch {
      // Keep any in-memory subscriptions if Firestore fetch temporarily fails
    }
  })();

  return subscriptionsLoadedPromise;
}

function isDuplicateEvent(eventKey: string): boolean {
  const now = Date.now();
  for (const [key, ts] of recentlyNotified.entries()) {
    if (now - ts > 5 * 60 * 1000) {
      recentlyNotified.delete(key);
    }
  }
  if (recentlyNotified.has(eventKey)) {
    return true;
  }
  recentlyNotified.set(eventKey, now);
  return false;
}

async function dispatchWebPush(
  targets: StoredPushSub[],
  payload: {
    title: string;
    body: string;
    tag: string;
    url: string;
  }
): Promise<{ sent: number; failed: number }> {
  if (targets.length === 0) return { sent: 0, failed: 0 };
  await ensureVapidReady();

  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    targets.map(async (target) => {
      const bodyJson = JSON.stringify({
        title: payload.title,
        body: payload.body,
        tag: payload.tag,
        url: payload.url,
        soundEnabled: target.soundEnabled !== false,
      });

      try {
        await webpush.sendNotification(target.subscription, bodyJson, {
          TTL: 86400,
          urgency: 'high',
        });
        sent += 1;
      } catch (err) {
        failed += 1;
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          subscriptionsMap.delete(target.id);
          expiredIds.push(target.id);
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    const updates: Record<string, unknown> = {};
    for (const id of expiredIds) {
      updates[id] = deleteField();
    }
    setDoc(
      doc(db, 'settings', 'pushSubscriptions'),
      { subscriptions: updates },
      { merge: true }
    ).catch(() => {});
  }

  return { sent, failed };
}

async function notifyAdminsNewOrder(order: ServerOrderSnapshot) {
  if (order.deleted || order.status !== 'pending') {
    return { sent: 0, failed: 0 };
  }
  if (order.createdAt) {
    const createdMs = Date.parse(order.createdAt);
    if (!Number.isNaN(createdMs) && Date.now() - createdMs > 12 * 60 * 60 * 1000) {
      return { sent: 0, failed: 0 };
    }
  }
  const dedupeKey = `new:${order.orderId}`;
  if (isDuplicateEvent(dedupeKey)) return { sent: 0, failed: 0 };

  await ensureSubscriptionsLoaded(true);
  const adminSubs = Array.from(subscriptionsMap.values()).filter(
    (s) => s.isTeamMember
  );

  return dispatchWebPush(adminSubs, {
    title: `New Wholesale Order #${order.orderId}`,
    body: `${order.customerName} (${order.deliveryAddress}) · ${order.totalCups} cups · ₹${order.totalAmount}`,
    tag: `k9-new-order-${order.orderId}`,
    url: '/?admin=1',
  });
}

async function notifyCustomerOrderUpdate(
  order: ServerOrderSnapshot,
  prev?: ServerOrderSnapshot
) {
  await ensureSubscriptionsLoaded(true);
  const orderNormPhone = normalizeIdentifier(order.phone);
  const customerSubs = Array.from(subscriptionsMap.values()).filter((s) => {
    if (Array.isArray(s.savedOrderIds) && s.savedOrderIds.includes(order.orderId)) {
      return true;
    }
    const subPhone = normalizeIdentifier(s.customerPhone);
    return subPhone.length >= 10 && subPhone === orderNormPhone;
  });

  if (customerSubs.length === 0) return { sent: 0, failed: 0 };

  let title: string | null = null;
  let body: string | null = null;
  let dedupeKey = '';

  const scheduleChanged = prev
    ? Boolean(order.scheduledDeliveryDate) &&
      (order.scheduledDeliveryDate !== prev.scheduledDeliveryDate ||
        order.scheduledDeliveryTime !== prev.scheduledDeliveryTime ||
        (prev.status === 'pending' && order.status === 'confirmed'))
    : Boolean(order.scheduledDeliveryDate) && order.status === 'confirmed';

  if (scheduleChanged && order.status !== 'cancelled') {
    title = `Delivery Scheduled · #${order.orderId}`;
    body = `K9 Dairy confirmed delivery for ${order.scheduledDeliveryDate} (${order.scheduledDeliveryTime}).`;
    dedupeKey = `sched:${order.orderId}:${order.scheduledDeliveryDate}:${order.scheduledDeliveryTime}`;
  } else if (
    order.status === 'delivered' &&
    (!prev || prev.status !== 'delivered')
  ) {
    title = `Order Delivered · #${order.orderId}`;
    body = `Your order (${order.totalCups} cups) has been marked delivered.`;
    dedupeKey = `delivered:${order.orderId}`;
  } else if (
    order.itemsAdjustedAt &&
    (!prev || order.itemsAdjustedAt !== prev.itemsAdjustedAt)
  ) {
    title = `Order Updated · #${order.orderId}`;
    body = `Quantities adjusted based on stock: ${order.totalCups} cups · ₹${order.totalAmount}.`;
    dedupeKey = `items-adj:${order.orderId}:${order.itemsAdjustedAt}`;
  } else if (
    order.status === 'cancelled' &&
    (!prev || prev.status !== 'cancelled') &&
    !order.cancelledBy.includes('(Shopkeeper)')
  ) {
    title = `Order Cancelled · #${order.orderId}`;
    body = `Order #${order.orderId} was cancelled by ${
      order.cancelledBy || 'Admin'
    }.`;
    dedupeKey = `cancelled:${order.orderId}`;
  }

  if (!title || !body || !dedupeKey) return { sent: 0, failed: 0 };
  if (isDuplicateEvent(dedupeKey)) return { sent: 0, failed: 0 };

  return dispatchWebPush(customerSubs, {
    title,
    body,
    tag: `k9-order-update-${order.orderId}`,
    url: '/',
  });
}

function startFirestorePushListeners() {
  ensureSubscriptionsLoaded().catch(() => {});
  onSnapshot(
    doc(db, 'settings', 'pushSubscriptions'),
    (snap) => {
      if (snap.exists()) {
        applySubscriptionsRecord(snap.data() as Record<string, unknown>);
      }
    },
    () => {}
  );

  let ordersInitialized = false;
  const knownOrders = new Map<string, ServerOrderSnapshot>();

  onSnapshot(
    collection(db, 'orders'),
    (snap) => {
      const currentMap = new Map<string, ServerOrderSnapshot>();
      for (const d of snap.docs) {
        const raw = d.data() as Record<string, unknown>;
        if (raw.deleted === true) continue;
        const order = normalizeOrder(raw, d.id);
        currentMap.set(order.orderId, order);
      }

      if (!ordersInitialized) {
        for (const [k, v] of currentMap.entries()) {
          knownOrders.set(k, v);
        }
        ordersInitialized = true;
        return;
      }

      for (const order of currentMap.values()) {
        const prev = knownOrders.get(order.orderId);
        if (!prev && order.status === 'pending') {
          notifyAdminsNewOrder(order).catch(() => {});
        } else if (prev) {
          notifyCustomerOrderUpdate(order, prev).catch(() => {});
        }
      }

      knownOrders.clear();
      for (const [k, v] of currentMap.entries()) {
        knownOrders.set(k, v);
      }
    },
    () => {}
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/push/vapid-public-key', async (_req, res) => {
    try {
      const publicKey = await ensureVapidReady();
      res.json({ publicKey });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to load VAPID public key',
      });
    }
  });

  app.post('/api/push/subscribe', async (req, res) => {
    try {
      const body = req.body as {
        subscription?: PushSubscriptionPayload;
        isTeamMember?: boolean;
        customerPhone?: string;
        savedOrderIds?: string[];
        soundEnabled?: boolean;
      };

      const sub = body?.subscription;
      if (
        !sub ||
        typeof sub.endpoint !== 'string' ||
        !sub.keys?.p256dh ||
        !sub.keys?.auth
      ) {
        res.status(400).json({ error: 'Invalid PushSubscription payload' });
        return;
      }

      const id = subscriptionDocId(sub.endpoint);
      const record: StoredPushSub = {
        id,
        subscription: {
          endpoint: sub.endpoint,
          expirationTime: sub.expirationTime ?? null,
          keys: {
            p256dh: sub.keys.p256dh,
            auth: sub.keys.auth,
          },
        },
        isTeamMember: Boolean(body.isTeamMember),
        customerPhone: normalizeIdentifier(body.customerPhone || ''),
        savedOrderIds: Array.isArray(body.savedOrderIds)
          ? body.savedOrderIds.slice(0, 50)
          : [],
        soundEnabled: body.soundEnabled !== false,
        updatedAt: new Date().toISOString(),
      };

      subscriptionsMap.set(id, record);
      await setDoc(
        doc(db, 'settings', 'pushSubscriptions'),
        {
          _probe: deleteField(),
          subscriptions: { [id]: record },
          updatedAt: record.updatedAt,
        },
        { merge: true }
      );
      res.json({ ok: true, id });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Unable to save push subscription',
      });
    }
  });

  app.post('/api/push/test', async (req, res) => {
    try {
      await ensureSubscriptionsLoaded(true);
      const body = req.body as { endpoint?: string; soundEnabled?: boolean };
      const allSubs = Array.from(subscriptionsMap.values());
      const targets = body?.endpoint
        ? allSubs.filter((s) => s.subscription.endpoint === body.endpoint)
        : allSubs;

      if (targets.length === 0) {
        res.status(404).json({
          ok: false,
          error: 'No active push subscription found for this device.',
        });
        return;
      }

      const result = await dispatchWebPush(targets, {
        title: 'K9 Dairy Delights · System Alert Active',
        body: 'Push alerts work with your phone system sound & vibration even when the app is closed.',
        tag: `k9-test-alert-${Date.now()}`,
        url: '/',
      });
      res.json({ ok: result.sent > 0, ...result });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to send test push',
      });
    }
  });

  app.post('/api/push/notify', async (req, res) => {
    try {
      const body = req.body as {
        type?: 'new_order' | 'order_update';
        order?: Record<string, unknown>;
        orderId?: string;
      };

      if (body?.type === 'new_order' && body.order) {
        const order = normalizeOrder(
          body.order,
          String(body.order.orderId || '')
        );
        const result = await notifyAdminsNewOrder(order);
        res.json({ ok: true, ...result });
        return;
      }

      if (body?.type === 'order_update' && body.orderId) {
        if (body.order) {
          const order = normalizeOrder(body.order, body.orderId);
          const result = await notifyCustomerOrderUpdate(order);
          res.json({ ok: true, ...result });
          return;
        } else {
          const snap = await getDoc(doc(db, 'orders', body.orderId));
          if (snap.exists()) {
            const order = normalizeOrder(
              snap.data() as Record<string, unknown>,
              snap.id
            );
            const result = await notifyCustomerOrderUpdate(order);
            res.json({ ok: true, ...result });
            return;
          } else {
            const archiveSnap = await getDoc(doc(db, 'settings', 'salesArchive'));
            if (archiveSnap.exists()) {
              const records = (
                archiveSnap.data() as {
                  records?: Record<string, Record<string, unknown>>;
                }
              )?.records;
              const rec = records?.[body.orderId];
              if (rec) {
                const order = normalizeOrder(
                  { ...rec, status: 'delivered' },
                  body.orderId
                );
                const result = await notifyCustomerOrderUpdate(order);
                res.json({ ok: true, ...result });
                return;
              }
            }
          }
        }
        res.json({ ok: true, sent: 0, failed: 0 });
        return;
      }

      res.json({ ok: true, sent: 0, failed: 0 });
    } catch {
      res.json({ ok: false });
    }
  });

  app.post('/api/push/announcement', async (req, res) => {
    try {
      const body = req.body as {
        title?: string;
        body?: string;
        updatedAt?: string;
      };
      const title = String(body?.title || 'K9 Dairy Delights · Notice').trim().slice(0, 120);
      const messageBody = String(body?.body || '').trim().slice(0, 400);
      if (!messageBody) {
        res.status(400).json({ ok: false, error: 'Announcement message is required.' });
        return;
      }

      const dedupeKey = `announce:${String(body?.updatedAt || Date.now())}`;
      if (isDuplicateEvent(dedupeKey)) {
        res.json({ ok: true, sent: 0, deduped: true });
        return;
      }

      await ensureSubscriptionsLoaded(true);
      const targets = Array.from(subscriptionsMap.values());
      const result = await dispatchWebPush(targets, {
        title,
        body: messageBody,
        tag: 'k9-store-notice',
        url: '/',
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to broadcast announcement push',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  app.use(
    [
      '/sw.js',
      '/manifest.json',
      '/k9-logo.svg',
      '/apple-touch-icon.png',
      '/apple-touch-icon-v2.png',
      '/apple-touch-icon-v3.png',
      '/apple-touch-icon-v4.png',
      '/icon-192.png',
      '/icon-192-v2.png',
      '/icon-192-v3.png',
      '/icon-192-v4.png',
      '/icon-512.png',
      '/icon-512-v2.png',
      '/icon-512-v3.png',
      '/icon-512-v4.png',
      '/icon-1024-v4.png',
      '/icon-maskable-512.png',
      '/icon-maskable-512-v2.png',
      '/icon-maskable-512-v3.png',
      '/icon-maskable-512-v4.png',
    ],
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      if (_req.path === '/sw.js') {
        res.setHeader('Service-Worker-Allowed', '/');
      }
      next();
    }
  );

  if (!isProd) {
    const viteReadyPromise = import('vite').then(
      ({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true },
          appType: 'spa',
        })
    );

    app.use(async (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const vite = await viteReadyPromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    app.get('/sw.js', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
      res.sendFile(path.join(distDir, 'sw.js'));
    });

    app.use(
      express.static(distDir, {
        dotfiles: 'allow',
        index: false,
      })
    );

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`K9 Dairy Delights server listening on http://0.0.0.0:${PORT}`);
    ensureVapidReady().catch(() => {});
    startFirestorePushListeners();
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
