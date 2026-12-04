import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAnalytics, isSupported, Analytics } from 'firebase/analytics';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  getDoc,
  getDocs,
  query,
  where,
  deleteField,
} from 'firebase/firestore';
import {
  AnnouncementType,
  AuthSession,
  DEFAULT_STORE_CONFIG,
  DairyOrder,
  PRODUCT_ORDER,
  ProductId,
  SalesRecord,
  StoreAnnouncement,
  StoreConfig,
  TeamMember,
  WholesaleUser,
} from '../types';

const firebaseConfig = {
  apiKey: "AIzaSyBV9dUtaqXEEZqOCg4m4MkgCJfcGEdkSS0",
  authDomain: "k9-dairy-live.firebaseapp.com",
  projectId: "k9-dairy-live",
  storageBucket: "k9-dairy-live.firebasestorage.app",
  messagingSenderId: "7266420727",
  appId: "1:7266420727:web:b868dcaa96b550bae290f2",
  measurementId: "G-D9F7V9DCN0"
};

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app);
export let analytics: Analytics | null = null;
if (typeof window !== 'undefined') {
  isSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {});
}

const LOCAL_USERS_KEY = 'k9_dairy_wholesale_users_cache';
const LOCAL_TEAM_KEY = 'k9_dairy_team_members_cache';
const SESSION_KEY = 'k9_dairy_active_session';
const CUSTOMER_SESSION_KEY = 'k9_dairy_customer_session';

export function formatFirebaseError(err: unknown, fallback = 'Firestore sync error'): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  const maybe = err as { code?: string; message?: string };
  if (maybe.code && maybe.message) {
    return maybe.message.includes(maybe.code)
      ? maybe.message
      : `${maybe.code}: ${maybe.message}`;
  }
  return maybe.message || fallback;
}

export const DEFAULT_OWNER_MEMBER: TeamMember = {
  id: 'owner-primary',
  name: 'Owner (K9 Dairy)',
  identifier: 'puia4mlbb@gmail.com',
  role: 'owner',
  pin: '1111',
  active: true,
  createdAt: '2026-11-27T00:00:00.000Z',
};

export function normalizeIdentifier(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.includes('@')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : trimmed;
}

// ---------------- Session Persistence ----------------

export function loadSavedSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null) {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedCustomerUser(): WholesaleUser | null {
  try {
    const raw = localStorage.getItem(CUSTOMER_SESSION_KEY);
    return raw ? (JSON.parse(raw) as WholesaleUser) : null;
  } catch {
    return null;
  }
}

export function saveCustomerUserSession(user: WholesaleUser | null) {
  try {
    if (!user) {
      localStorage.removeItem(CUSTOMER_SESSION_KEY);
    } else {
      localStorage.setItem(CUSTOMER_SESSION_KEY, JSON.stringify(user));
    }
  } catch {
    // Ignore
  }
}

// ---------------- Store Config ----------------

function sanitizeAnnouncement(
  raw?: Partial<StoreAnnouncement> | null
): StoreAnnouncement | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rawType = String(raw.type || 'general');
  const type: AnnouncementType =
    rawType === 'rate_change' || rawType === 'store_closure'
      ? rawType
      : 'general';
  const durationLabel =
    typeof raw.durationLabel === 'string' && raw.durationLabel.trim()
      ? raw.durationLabel.trim()
      : undefined;
  const updatedBy =
    typeof raw.updatedBy === 'string' && raw.updatedBy.trim()
      ? raw.updatedBy.trim()
      : undefined;

  return {
    enabled: Boolean(raw.enabled),
    type,
    title: String(raw.title || '').trim(),
    message: String(raw.message || '').trim(),
    ...(durationLabel ? { durationLabel } : {}),
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt
        : new Date().toISOString(),
    ...(updatedBy ? { updatedBy } : {}),
  };
}

export function mergeStoreConfig(raw?: Partial<StoreConfig> | null): StoreConfig {
  if (!raw) return DEFAULT_STORE_CONFIG;
  const mergedProducts = { ...DEFAULT_STORE_CONFIG.products };
  const legacySubtitles = new Set([
    'Caramelized Mishti Dhoi, slow-cultured in wholesale cups',
    'Thick, pure cultured curd with rich creamy set',
    'Soft chhena patties in saffron-pistachio rabri milk',
  ]);
  for (const id of PRODUCT_ORDER) {
    const incoming = raw.products?.[id];
    if (incoming) {
      const incomingImage =
        typeof incoming.image === 'string' &&
        incoming.image.trim() &&
        !incoming.image.startsWith('/src/assets/images/product_')
          ? incoming.image
          : DEFAULT_STORE_CONFIG.products[id].image;
      const incomingSubtitle =
        typeof incoming.subtitle === 'string' &&
        incoming.subtitle.trim() &&
        !legacySubtitles.has(incoming.subtitle.trim())
          ? incoming.subtitle
          : DEFAULT_STORE_CONFIG.products[id].subtitle;
      mergedProducts[id] = {
        ...DEFAULT_STORE_CONFIG.products[id],
        ...incoming,
        id,
        image: incomingImage,
        subtitle: incomingSubtitle,
        price: Number(incoming.price ?? DEFAULT_STORE_CONFIG.products[id].price),
        bulkPrice: Number(incoming.bulkPrice ?? DEFAULT_STORE_CONFIG.products[id].bulkPrice),
        bulkMinQty: Number(incoming.bulkMinQty ?? DEFAULT_STORE_CONFIG.products[id].bulkMinQty),
        stock: Number(incoming.stock ?? DEFAULT_STORE_CONFIG.products[id].stock),
      };
    }
  }
  const announcement = sanitizeAnnouncement(raw.announcement);
  return {
    isStoreOpen: raw.isStoreOpen ?? DEFAULT_STORE_CONFIG.isStoreOpen,
    upiId: raw.upiId || DEFAULT_STORE_CONFIG.upiId,
    upiName: raw.upiName || DEFAULT_STORE_CONFIG.upiName,
    whatsappNumber: raw.whatsappNumber || DEFAULT_STORE_CONFIG.whatsappNumber,
    defaultTheme: raw.defaultTheme || 'classic',
    products: mergedProducts,
    ...(announcement ? { announcement } : {}),
    updatedAt: raw.updatedAt,
  };
}

export function subscribeStoreConfig(
  onUpdate: (config: StoreConfig, syncedFromCloud: boolean) => void,
  onError?: (errMessage: string) => void
): () => void {
  const ref = doc(db, 'settings', 'storeConfig');

  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const merged = mergeStoreConfig(snap.data() as Partial<StoreConfig>);
        onUpdate(merged, true);
      } else {
        setDoc(ref, {
          ...DEFAULT_STORE_CONFIG,
          updatedAt: new Date().toISOString(),
        })
          .then(() => {
            onUpdate(DEFAULT_STORE_CONFIG, true);
          })
          .catch((err) => {
            if (onError) onError(formatFirebaseError(err));
          });
      }
    },
    (error) => {
      if (onError) onError(formatFirebaseError(error));
    }
  );
}

export async function saveStoreConfigToFirestore(
  config: StoreConfig
): Promise<{ cloudSaved: boolean; error?: string }> {
  const sanitizedAnnouncement = sanitizeAnnouncement(config.announcement);
  const { announcement: _ignored, ...restConfig } = config;
  const payload: Record<string, unknown> = {
    ...restConfig,
    updatedAt: new Date().toISOString(),
  };
  if (sanitizedAnnouncement) {
    payload.announcement = {
      enabled: sanitizedAnnouncement.enabled,
      type: sanitizedAnnouncement.type,
      title: sanitizedAnnouncement.title,
      message: sanitizedAnnouncement.message,
      updatedAt: sanitizedAnnouncement.updatedAt,
      ...(sanitizedAnnouncement.durationLabel
        ? { durationLabel: sanitizedAnnouncement.durationLabel }
        : { durationLabel: deleteField() }),
      ...(sanitizedAnnouncement.updatedBy
        ? { updatedBy: sanitizedAnnouncement.updatedBy }
        : {}),
    };
  }

  try {
    await setDoc(doc(db, 'settings', 'storeConfig'), payload, { merge: true });
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to sync store settings to Firestore.'),
    };
  }
}

export async function triggerAnnouncementPushNotify(payload: {
  title: string;
  body: string;
  updatedAt: string;
}): Promise<{ ok: boolean; sent?: number }> {
  if (typeof fetch !== 'function') return { ok: false };
  try {
    const res = await fetch('/api/push/announcement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { ok?: boolean; sent?: number };
    return { ok: Boolean(data.ok), sent: data.sent };
  } catch {
    return { ok: false };
  }
}

export async function updateProductStockInFirestore(
  stockUpdates: Partial<Record<import('../types').ProductId, number>>
): Promise<{ cloudSaved: boolean; error?: string }> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'storeConfig'));
    const baseConfig = snap.exists()
      ? mergeStoreConfig(snap.data() as Partial<StoreConfig>)
      : DEFAULT_STORE_CONFIG;

    const nextProducts = { ...baseConfig.products };
    for (const id of PRODUCT_ORDER) {
      if (stockUpdates[id] !== undefined) {
        nextProducts[id] = {
          ...nextProducts[id],
          stock: Math.max(0, Math.floor(Number(stockUpdates[id]) || 0)),
        };
      }
    }

    return saveStoreConfigToFirestore({
      ...baseConfig,
      products: nextProducts,
    });
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to update stock in Firestore.'),
    };
  }
}

async function adjustStockByOrderItems(
  items: DairyOrder['items'],
  direction: 'deduct' | 'restore'
) {
  if (!items || items.length === 0) return;

  const deltas: Partial<Record<ProductId, number>> = {};
  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity || 0));
    if (qty <= 0) continue;
    deltas[item.productId] =
      (deltas[item.productId] || 0) + (direction === 'deduct' ? -qty : qty);
  }
  await adjustStockDeltas(deltas);
}

async function adjustStockDeltas(deltas: Partial<Record<ProductId, number>>) {
  const entries = Object.entries(deltas).filter(
    ([, val]) => typeof val === 'number' && val !== 0
  ) as [ProductId, number][];
  if (entries.length === 0) return;

  const snap = await getDoc(doc(db, 'settings', 'storeConfig'));
  const baseConfig = snap.exists()
    ? mergeStoreConfig(snap.data() as Partial<StoreConfig>)
    : DEFAULT_STORE_CONFIG;

  const nextProducts = { ...baseConfig.products };
  for (const [productId, delta] of entries) {
    const current = nextProducts[productId];
    if (!current) continue;
    nextProducts[productId] = {
      ...current,
      stock: Math.max(0, current.stock + delta),
    };
  }

  await saveStoreConfigToFirestore({
    ...baseConfig,
    products: nextProducts,
  });
}

// ---------------- Wholesale Shopkeepers (Allowlist) ----------------

export function loadCachedWholesaleUsers(): WholesaleUser[] {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCachedWholesaleUsers(users: WholesaleUser[]) {
  try {
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch {
    // Ignore
  }
}

export function subscribeWholesaleUsers(
  onUpdate: (users: WholesaleUser[], synced: boolean) => void,
  onError?: (err: Error) => void
): () => void {
  return onSnapshot(
    collection(db, 'wholesaleUsers'),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Partial<WholesaleUser>) }) as WholesaleUser)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      saveCachedWholesaleUsers(list);
      onUpdate(list, true);
    },
    (err) => {
      onUpdate(loadCachedWholesaleUsers(), false);
      if (onError) onError(err);
    }
  );
}

export async function upsertWholesaleUser(
  user: WholesaleUser
): Promise<{ cloudSaved: boolean; error?: string }> {
  const existing = loadCachedWholesaleUsers().filter((u) => u.id !== user.id);
  saveCachedWholesaleUsers([user, ...existing]);

  try {
    await setDoc(doc(db, 'wholesaleUsers', user.id), user, { merge: true });
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: err instanceof Error ? err.message : 'Unable to save shopkeeper record.',
    };
  }
}

export async function removeWholesaleUser(userId: string): Promise<void> {
  const remaining = loadCachedWholesaleUsers().filter((u) => u.id !== userId);
  saveCachedWholesaleUsers(remaining);
  try {
    await deleteDoc(doc(db, 'wholesaleUsers', userId));
  } catch {
    // Ignore if offline
  }
}

async function fetchAllWholesaleUsers(): Promise<WholesaleUser[]> {
  try {
    const snap = await getDocs(collection(db, 'wholesaleUsers'));
    const list = snap.docs.map((d) => d.data() as WholesaleUser);
    saveCachedWholesaleUsers(list);
    return list;
  } catch {
    return loadCachedWholesaleUsers();
  }
}

export interface ShopkeeperSignInPayload {
  shopName: string;
  ownerName: string;
  phone: string;
  email: string;
  address: string;
  locationUrl?: string;
  passcode?: string;
}

export async function loginCustomerByPhoneOrEmail(
  rawIdentifier: string
): Promise<{
  ok: boolean;
  user?: WholesaleUser;
  notFound?: boolean;
  message?: string;
}> {
  const norm = normalizeIdentifier(rawIdentifier);
  if (!norm || norm.length < 4) {
    return { ok: false, message: 'Enter your registered 10-digit phone or email.' };
  }

  const users = await fetchAllWholesaleUsers();
  const match = users.find(
    (u) =>
      (u.phone && normalizeIdentifier(u.phone) === norm) ||
      (u.email && normalizeIdentifier(u.email) === norm)
  );

  if (!match) {
    return {
      ok: false,
      notFound: true,
      message: 'No saved shop found for this phone/email. Enter your shop details below to register & log in.',
    };
  }

  if (match.status === 'blocked') {
    return {
      ok: false,
      message: 'Access for this shop has been disabled by K9 Dairy Delights.',
    };
  }

  saveCustomerUserSession(match);
  return { ok: true, user: match };
}

export async function authenticateWholesaleUser(
  payload: ShopkeeperSignInPayload
): Promise<{
  ok: boolean;
  user?: WholesaleUser;
  message?: string;
}> {
  const normPhone = normalizeIdentifier(payload.phone);
  const normEmail = payload.email ? normalizeIdentifier(payload.email) : '';
  if (!normPhone || normPhone.length < 10) {
    return { ok: false, message: 'Please enter a valid 10-digit mobile number.' };
  }

  const users = await fetchAllWholesaleUsers();
  const match = users.find(
    (u) =>
      (normPhone && normalizeIdentifier(u.phone) === normPhone) ||
      (normEmail && u.email && normalizeIdentifier(u.email) === normEmail)
  );

  if (match && match.status === 'blocked') {
    return {
      ok: false,
      message: 'Access for this shop has been disabled by K9 Dairy Delights.',
    };
  }

  const now = new Date().toISOString();
  const userRecord: WholesaleUser = {
    id: match?.id || `shop-${normPhone}`,
    shopName: payload.shopName.trim(),
    ownerName: payload.ownerName.trim(),
    phone: normPhone,
    ...(normEmail ? { email: normEmail } : match?.email ? { email: match.email } : {}),
    address: payload.address.trim(),
    ...(payload.locationUrl?.trim()
      ? { locationUrl: payload.locationUrl.trim() }
      : match?.locationUrl
      ? { locationUrl: match.locationUrl }
      : {}),
    status: 'approved',
    createdAt: match?.createdAt || now,
    approvedAt: match?.approvedAt || now,
  };

  await upsertWholesaleUser(userRecord);
  saveCustomerUserSession(userRecord);
  return { ok: true, user: userRecord };
}

// ---------------- Team Members (Admins & Staff) ----------------

export function loadCachedTeamMembers(): TeamMember[] {
  try {
    const raw = localStorage.getItem(LOCAL_TEAM_KEY);
    if (!raw) return [DEFAULT_OWNER_MEMBER];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : [DEFAULT_OWNER_MEMBER];
  } catch {
    return [DEFAULT_OWNER_MEMBER];
  }
}

function saveCachedTeamMembers(members: TeamMember[]) {
  try {
    localStorage.setItem(LOCAL_TEAM_KEY, JSON.stringify(members));
  } catch {
    // Ignore
  }
}

export function subscribeTeamMembers(
  onUpdate: (members: TeamMember[], synced: boolean) => void,
  onError?: (err: Error) => void
): () => void {
  // Seed primary owner if collection is empty
  getDocs(collection(db, 'teamMembers'))
    .then((snap) => {
      if (snap.empty) {
        setDoc(
          doc(db, 'teamMembers', DEFAULT_OWNER_MEMBER.id),
          DEFAULT_OWNER_MEMBER
        ).catch(() => {});
      }
    })
    .catch(() => {});

  return onSnapshot(
    collection(db, 'teamMembers'),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Partial<TeamMember>) }) as TeamMember)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      const finalList = list.length > 0 ? list : [DEFAULT_OWNER_MEMBER];
      saveCachedTeamMembers(finalList);
      onUpdate(finalList, true);
    },
    (err) => {
      onUpdate(loadCachedTeamMembers(), false);
      if (onError) onError(err);
    }
  );
}

export async function upsertTeamMember(
  member: TeamMember
): Promise<{ cloudSaved: boolean; error?: string }> {
  const existing = loadCachedTeamMembers().filter((m) => m.id !== member.id);
  saveCachedTeamMembers([member, ...existing]);

  try {
    await setDoc(doc(db, 'teamMembers', member.id), member, { merge: true });
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: err instanceof Error ? err.message : 'Unable to save team member.',
    };
  }
}

export async function removeTeamMember(memberId: string): Promise<void> {
  const remaining = loadCachedTeamMembers().filter((m) => m.id !== memberId);
  saveCachedTeamMembers(remaining);
  try {
    await deleteDoc(doc(db, 'teamMembers', memberId));
  } catch {
    // Ignore
  }
}

export async function authenticateTeamMember(
  rawIdentifier: string,
  pin: string
): Promise<{ ok: boolean; member?: TeamMember; message?: string }> {
  const norm = normalizeIdentifier(rawIdentifier);
  if (!norm || !pin.trim()) {
    return { ok: false, message: 'Enter your registered Admin/Staff ID and PIN.' };
  }

  let members: TeamMember[] = loadCachedTeamMembers();
  try {
    const snap = await getDocs(collection(db, 'teamMembers'));
    if (!snap.empty) {
      members = snap.docs.map((d) => d.data() as TeamMember);
      saveCachedTeamMembers(members);
    } else {
      // Seed default owner if none exist yet
      await setDoc(
        doc(db, 'teamMembers', DEFAULT_OWNER_MEMBER.id),
        DEFAULT_OWNER_MEMBER
      ).catch(() => {});
      members = [DEFAULT_OWNER_MEMBER];
    }
  } catch {
    // Fallback to cached members
  }

  // Also allow primary owner phone '9774462943' to match default owner email if not customized
  const match = members.find((m) => {
    const idNorm = normalizeIdentifier(m.identifier);
    if (idNorm === norm) return true;
    if (m.id === DEFAULT_OWNER_MEMBER.id && norm === '9774462943') return true;
    return false;
  });

  if (!match) {
    return { ok: false, message: 'Admin or Staff account not found.' };
  }
  if (!match.active) {
    return { ok: false, message: 'This team account is currently disabled.' };
  }
  if (match.pin !== pin.trim()) {
    return { ok: false, message: 'Incorrect PIN.' };
  }

  return { ok: true, member: match };
}

// ---------------- Orders ----------------

const CUSTOMER_HIDDEN_ORDERS_KEY = 'k9_dairy_customer_hidden_orders';

export function loadCustomerHiddenOrderIds(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOMER_HIDDEN_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function hideOrderForCustomer(orderId: string) {
  try {
    const next = Array.from(
      new Set([orderId, ...loadCustomerHiddenOrderIds()])
    ).slice(0, 500);
    localStorage.setItem(CUSTOMER_HIDDEN_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

function withTimeout<T>(promise: Promise<T>, ms = 8000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('Firestore request timed out')), ms)
    ),
  ]);
}

function sortOrdersDesc(orders: DairyOrder[]): DairyOrder[] {
  return [...orders].sort((a, b) => {
    const aMs = a.createdAtMs || Date.parse(a.createdAt) || 0;
    const bMs = b.createdAtMs || Date.parse(b.createdAt) || 0;
    return bMs - aMs;
  });
}

function triggerServerPushNotify(
  payload:
    | { type: 'new_order'; order: DairyOrder }
    | { type: 'order_update'; orderId: string; order?: DairyOrder }
) {
  if (typeof fetch !== 'function') return;
  fetch('/api/push/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}

export async function placeOrderInFirestore(
  order: DairyOrder
): Promise<{ cloudSaved: boolean; error?: string }> {
  try {
    await withTimeout(setDoc(doc(db, 'orders', order.orderId), order));
    adjustStockByOrderItems(order.items, 'deduct').catch(() => {});
    triggerServerPushNotify({ type: 'new_order', order });
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to save order to Firestore.'),
    };
  }
}

function parseTimestampMs(raw: unknown, fallbackMs = Date.now()): {
  iso: string;
  ms: number;
} {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { iso: new Date(raw).toISOString(), ms: raw };
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      return { iso: raw, ms: parsed };
    }
  }
  if (raw && typeof raw === 'object') {
    const maybeTs = raw as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      return { iso: d.toISOString(), ms: d.getTime() };
    }
    if (typeof maybeTs.seconds === 'number') {
      const ms = maybeTs.seconds * 1000;
      return { iso: new Date(ms).toISOString(), ms };
    }
  }
  return { iso: new Date(fallbackMs).toISOString(), ms: fallbackMs };
}

function normalizeFirestoreOrder(
  raw: Record<string, unknown>,
  docId: string
): DairyOrder {
  const orderId =
    typeof raw.orderId === 'string' && raw.orderId.trim()
      ? raw.orderId.trim()
      : docId;

  const createdMsInput =
    typeof raw.createdAtMs === 'number' ? raw.createdAtMs : undefined;
  const parsedCreated = parseTimestampMs(
    raw.createdAt ?? createdMsInput,
    createdMsInput ?? Date.now()
  );
  const finalMs = createdMsInput ?? parsedCreated.ms;

  const rawStatus = String(raw.status || 'pending').toLowerCase();
  const status: DairyOrder['status'] =
    rawStatus === 'confirmed' ||
    rawStatus === 'delivered' ||
    rawStatus === 'cancelled'
      ? rawStatus
      : 'pending';

  const items: DairyOrder['items'] = Array.isArray(raw.items)
    ? raw.items.map((item) => {
        const it = (item || {}) as Record<string, unknown>;
        const qty = Number(it.quantity ?? 0) || 0;
        const unitPrice = Number(it.unitPrice ?? 0) || 0;
        const lineTotal = Number(it.lineTotal ?? qty * unitPrice) || 0;
        return {
          productId:
            (it.productId as DairyOrder['items'][number]['productId']) ||
            'sweet_dhoi',
          name: String(it.name || 'Dairy Item'),
          quantity: qty,
          ...(typeof it.originalQuantity === 'number' &&
          Number.isFinite(it.originalQuantity)
            ? { originalQuantity: it.originalQuantity }
            : {}),
          unitPrice,
          regularUnitPrice:
            Number(it.regularUnitPrice ?? unitPrice) || unitPrice,
          lineTotal,
          bulkApplied: Boolean(it.bulkApplied),
        };
      })
    : [];

  const computedCups = items.reduce((sum, i) => sum + i.quantity, 0);
  const computedTotal = items.reduce((sum, i) => sum + i.lineTotal, 0);

  return {
    ...(raw as unknown as DairyOrder),
    docId,
    deleted: Boolean(raw.deleted),
    orderId,
    customerName: String(raw.customerName || 'Wholesale Shop'),
    phone: String(raw.phone || ''),
    deliveryAddress: String(raw.deliveryAddress || ''),
    paymentMode: raw.paymentMode === 'UPI' ? 'UPI' : 'COD',
    items,
    totalCups: Number(raw.totalCups ?? computedCups) || computedCups,
    subtotalRegular:
      Number(raw.subtotalRegular ?? computedTotal) || computedTotal,
    bulkSavings: Number(raw.bulkSavings ?? 0) || 0,
    totalAmount: Number(raw.totalAmount ?? computedTotal) || computedTotal,
    status,
    cashCollected: Boolean(raw.cashCollected),
    createdAt: parsedCreated.iso,
    createdAtMs: finalMs,
  };
}

export function buildSalesRecordFromOrder(
  order: DairyOrder,
  overrides?: Partial<SalesRecord>
): SalesRecord {
  const deliveredIso =
    overrides?.deliveredAt ||
    order.cashCollectedAt ||
    new Date().toISOString();
  const parsedDelivered = parseTimestampMs(deliveredIso, Date.now());
  const deliveredAtMs = overrides?.deliveredAtMs ?? parsedDelivered.ms;

  const record: SalesRecord = {
    orderId: order.orderId,
    ...(order.userId ? { userId: order.userId } : {}),
    customerName: order.customerName,
    ...(order.ownerName ? { ownerName: order.ownerName } : {}),
    phone: order.phone,
    deliveryAddress: order.deliveryAddress,
    paymentMode: order.paymentMode,
    items: order.items,
    totalCups: order.totalCups,
    subtotalRegular: order.subtotalRegular,
    bulkSavings: order.bulkSavings,
    totalAmount: order.totalAmount,
    cashCollected: overrides?.cashCollected ?? order.cashCollected,
    ...(overrides?.cashCollectedBy || order.cashCollectedBy
      ? { cashCollectedBy: overrides?.cashCollectedBy || order.cashCollectedBy }
      : {}),
    ...(order.scheduledDeliveryDate
      ? { scheduledDeliveryDate: order.scheduledDeliveryDate }
      : {}),
    ...(order.scheduledDeliveryTime
      ? { scheduledDeliveryTime: order.scheduledDeliveryTime }
      : {}),
    createdAt: order.createdAt,
    createdAtMs: order.createdAtMs,
    deliveredAt: overrides?.deliveredAt || parsedDelivered.iso,
    deliveredAtMs,
  };
  return record;
}

function normalizeSalesRecord(
  raw: Record<string, unknown>,
  docId: string
): SalesRecord {
  const normalizedOrder = normalizeFirestoreOrder(raw, docId);
  const deliveredMsInput =
    typeof raw.deliveredAtMs === 'number' ? raw.deliveredAtMs : undefined;
  const parsedDelivered = parseTimestampMs(
    raw.deliveredAt ?? raw.cashCollectedAt ?? deliveredMsInput,
    deliveredMsInput ?? normalizedOrder.createdAtMs
  );
  return buildSalesRecordFromOrder(normalizedOrder, {
    deliveredAt: parsedDelivered.iso,
    deliveredAtMs: deliveredMsInput ?? parsedDelivered.ms,
  });
}

export function subscribeSalesRecords(
  onUpdate: (records: SalesRecord[]) => void,
  onError?: (errMessage: string) => void
): () => void {
  const archiveMap = new Map<string, SalesRecord>();
  const deliveredOrdersMap = new Map<string, SalesRecord>();
  let deletedIdsMap: Record<string, boolean> = {};
  let resetBeforeMs = 0;

  const emitMerged = () => {
    const merged = new Map<string, SalesRecord>();
    for (const [id, rec] of deliveredOrdersMap.entries()) {
      if (deletedIdsMap[id]) continue;
      const ts = rec.deliveredAtMs || rec.createdAtMs || 0;
      if (resetBeforeMs > 0 && ts <= resetBeforeMs) continue;
      merged.set(id, rec);
    }
    for (const [id, rec] of archiveMap.entries()) {
      if (deletedIdsMap[id]) continue;
      merged.set(id, rec);
    }
    const sorted = Array.from(merged.values()).sort(
      (a, b) =>
        (b.deliveredAtMs || b.createdAtMs || 0) -
        (a.deliveredAtMs || a.createdAtMs || 0)
    );
    onUpdate(sorted);
  };

  const unsubArchive = onSnapshot(
    doc(db, 'settings', 'salesArchive'),
    (snap) => {
      archiveMap.clear();
      deletedIdsMap = {};
      resetBeforeMs = 0;
      if (snap.exists()) {
        const data = snap.data() as {
          records?: Record<string, Record<string, unknown>>;
          deletedIds?: Record<string, boolean>;
          resetBeforeMs?: number;
        };
        deletedIdsMap = data?.deletedIds || {};
        resetBeforeMs = Number(data?.resetBeforeMs || 0) || 0;
        const rawRecords = data?.records || {};
        for (const [key, raw] of Object.entries(rawRecords)) {
          if (!raw || typeof raw !== 'object') continue;
          const rec = normalizeSalesRecord(raw, key);
          archiveMap.set(rec.orderId, rec);
        }
      }
      emitMerged();
    },
    (error) => {
      if (onError) onError(formatFirebaseError(error));
    }
  );

  const unsubOrders = onSnapshot(
    collection(db, 'orders'),
    (snapshot) => {
      deliveredOrdersMap.clear();
      for (const d of snapshot.docs) {
        const raw = d.data() as Record<string, unknown>;
        if (raw.salesDeleted === true) continue;
        if (String(raw.status || '').toLowerCase() !== 'delivered') continue;
        const rec = normalizeSalesRecord(raw, d.id);
        deliveredOrdersMap.set(rec.orderId, rec);
      }
      emitMerged();
    },
    () => {
      // Ignore secondary listener error if main orders listener already surfaces it
    }
  );

  return () => {
    unsubArchive();
    unsubOrders();
  };
}

export async function archiveOrderToSalesRecord(
  order: DairyOrder,
  overrides?: Partial<SalesRecord>
): Promise<SalesRecord> {
  const record = buildSalesRecordFromOrder(order, overrides);
  try {
    await withTimeout(
      setDoc(
        doc(db, 'settings', 'salesArchive'),
        {
          records: {
            [record.orderId]: record,
          },
          deletedIds: {
            [record.orderId]: deleteField(),
          },
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      )
    );
  } catch {
    // Best-effort archive; delivered order fields on orders doc also serve as backup
  }
  return record;
}

export async function deleteSalesRecordFromFirestore(
  orderId: string
): Promise<{ cloudDeleted: boolean; error?: string }> {
  const now = new Date().toISOString();
  try {
    await withTimeout(
      setDoc(
        doc(db, 'settings', 'salesArchive'),
        {
          records: {
            [orderId]: deleteField(),
          },
          deletedIds: {
            [orderId]: true,
          },
          updatedAt: now,
        },
        { merge: true }
      )
    );

    // Best-effort cleanup on matching orders doc if still present
    resolveOrderDocRef(orderId)
      .then(({ ref, existingOrder }) => {
        if (existingOrder) {
          return removeOrderDocWithFallback(ref, {
            salesDeleted: true,
            deleted: true,
            salesDeletedAt: now,
          });
        }
        return undefined;
      })
      .catch(() => {});

    return { cloudDeleted: true };
  } catch (err) {
    return {
      cloudDeleted: false,
      error: formatFirebaseError(
        err,
        'Unable to delete delivered receipt from Firestore.'
      ),
    };
  }
}

export async function resetSalesRecordsInFirestore(options: {
  orderIdsToClear?: string[];
  resetAll?: boolean;
}): Promise<{ cloudReset: boolean; error?: string }> {
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  try {
    const archiveRef = doc(db, 'settings', 'salesArchive');

    if (options.resetAll) {
      await withTimeout(
        setDoc(archiveRef, {
          records: {},
          deletedIds: {},
          resetBeforeMs: nowMs,
          updatedAt: now,
        })
      );

      // Best-effort: mark existing delivered orders docs as salesDeleted
      getDocs(collection(db, 'orders'))
        .then((snap) =>
          Promise.all(
            snap.docs.map(async (d) => {
              const raw = d.data() as Record<string, unknown>;
              if (String(raw.status || '').toLowerCase() === 'delivered') {
                await removeOrderDocWithFallback(d.ref, {
                  salesDeleted: true,
                  deleted: true,
                  salesDeletedAt: now,
                });
              }
            })
          )
        )
        .catch(() => {});

      return { cloudReset: true };
    }

    const idsToClear = options.orderIdsToClear || [];
    if (idsToClear.length === 0) {
      return { cloudReset: true };
    }

    const snap = await withTimeout(getDoc(archiveRef));
    const data = snap.exists()
      ? (snap.data() as {
          records?: Record<string, Record<string, unknown>>;
          deletedIds?: Record<string, boolean>;
          resetBeforeMs?: number;
        })
      : {};

    const nextRecords: Record<string, Record<string, unknown>> = {
      ...(data.records || {}),
    };
    const nextDeletedIds: Record<string, boolean> = {
      ...(data.deletedIds || {}),
    };

    for (const id of idsToClear) {
      delete nextRecords[id];
      nextDeletedIds[id] = true;
    }

    await withTimeout(
      setDoc(archiveRef, {
        records: nextRecords,
        deletedIds: nextDeletedIds,
        ...(data.resetBeforeMs ? { resetBeforeMs: data.resetBeforeMs } : {}),
        updatedAt: now,
      })
    );

    // Best-effort: clean matching delivered orders docs
    Promise.all(
      idsToClear.map(async (id) => {
        try {
          const { ref, existingOrder } = await resolveOrderDocRef(id);
          if (existingOrder) {
            await removeOrderDocWithFallback(ref, {
              salesDeleted: true,
              deleted: true,
              salesDeletedAt: now,
            });
          }
        } catch {
          // Ignore
        }
      })
    ).catch(() => {});

    return { cloudReset: true };
  } catch (err) {
    return {
      cloudReset: false,
      error: formatFirebaseError(
        err,
        'Unable to reset sales records in Firestore.'
      ),
    };
  }
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  const maybe = err as { code?: string; message?: string };
  const code = String(maybe.code || '').toLowerCase();
  const msg = String(maybe.message || '').toLowerCase();
  return (
    code.includes('permission-denied') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

async function resolveOrderDocRef(
  orderId: string,
  docId?: string
): Promise<{
  ref: ReturnType<typeof doc>;
  existingOrder: DairyOrder | null;
}> {
  const primaryId = (docId || orderId).trim();
  const primaryRef = doc(db, 'orders', primaryId);
  const primarySnap = await withTimeout(getDoc(primaryRef));
  if (primarySnap.exists()) {
    return {
      ref: primaryRef,
      existingOrder: normalizeFirestoreOrder(
        primarySnap.data() as Record<string, unknown>,
        primarySnap.id
      ),
    };
  }

  if (primaryId !== orderId) {
    const orderIdRef = doc(db, 'orders', orderId);
    const orderIdSnap = await withTimeout(getDoc(orderIdRef));
    if (orderIdSnap.exists()) {
      return {
        ref: orderIdRef,
        existingOrder: normalizeFirestoreOrder(
          orderIdSnap.data() as Record<string, unknown>,
          orderIdSnap.id
        ),
      };
    }
  }

  // Fallback for legacy docs whose Firestore document ID differs from orderId field
  const matchedSnap = await withTimeout(
    getDocs(query(collection(db, 'orders'), where('orderId', '==', orderId)))
  );
  if (!matchedSnap.empty) {
    const d = matchedSnap.docs[0];
    return {
      ref: d.ref,
      existingOrder: normalizeFirestoreOrder(
        d.data() as Record<string, unknown>,
        d.id
      ),
    };
  }

  return { ref: primaryRef, existingOrder: null };
}

async function removeOrderDocWithFallback(
  orderRef: ReturnType<typeof doc>,
  extraFields?: Record<string, unknown>
): Promise<{ removed: boolean; error?: string }> {
  try {
    await withTimeout(deleteDoc(orderRef));
    return { removed: true };
  } catch (deleteErr) {
    if (isPermissionDeniedError(deleteErr)) {
      try {
        await withTimeout(
          updateDoc(orderRef, {
            deleted: true,
            deletedAt: new Date().toISOString(),
            ...extraFields,
          })
        );
        return { removed: true };
      } catch (updateErr) {
        if (isPermissionDeniedError(updateErr)) {
          return {
            removed: false,
            error:
              'Firestore permission denied when deleting order. In Firebase Console (k9-dairy-live) -> Firestore -> Rules, allow write/delete (allow read, write: if true;).',
          };
        }
        return {
          removed: false,
          error: formatFirebaseError(
            updateErr,
            'Unable to delete order from Firestore.'
          ),
        };
      }
    }
    return {
      removed: false,
      error: formatFirebaseError(
        deleteErr,
        'Unable to delete order from Firestore.'
      ),
    };
  }
}

export function subscribeLiveOrders(
  onUpdate: (orders: DairyOrder[], syncedFromCloud: boolean) => void,
  onError?: (errMessage: string) => void
): () => void {
  const colRef = collection(db, 'orders');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const cloudOrders = snapshot.docs
        .map((d) =>
          normalizeFirestoreOrder(d.data() as Record<string, unknown>, d.id)
        )
        .filter((order) => !order.deleted);
      onUpdate(sortOrdersDesc(cloudOrders), true);
    },
    (error) => {
      if (onError) onError(formatFirebaseError(error));
    }
  );
}

export async function respondToOrderInFirestore(
  orderId: string,
  payload: {
    scheduledDeliveryDate: string;
    scheduledDeliveryTime: string;
    respondedBy: string;
  },
  docId?: string
): Promise<{ cloudSaved: boolean; error?: string }> {
  const now = new Date().toISOString();
  try {
    const { ref: orderRef, existingOrder } = await resolveOrderDocRef(
      orderId,
      docId
    );
    await withTimeout(
      updateDoc(orderRef, {
        status: 'confirmed',
        scheduledDeliveryDate: payload.scheduledDeliveryDate,
        scheduledDeliveryTime: payload.scheduledDeliveryTime,
        respondedBy: payload.respondedBy,
        respondedAt: now,
      })
    );
    triggerServerPushNotify({
      type: 'order_update',
      orderId,
      order: existingOrder
        ? {
            ...existingOrder,
            status: 'confirmed',
            scheduledDeliveryDate: payload.scheduledDeliveryDate,
            scheduledDeliveryTime: payload.scheduledDeliveryTime,
            respondedBy: payload.respondedBy,
            respondedAt: now,
          }
        : undefined,
    });
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to save delivery schedule.'),
    };
  }
}

export async function updateOrderItemsInFirestore(
  orderId: string,
  nextItems: DairyOrder['items'],
  adjustedBy: string,
  docId?: string
): Promise<{ cloudSaved: boolean; error?: string }> {
  const now = new Date().toISOString();
  try {
    const cleanedItems = nextItems
      .filter((item) => Math.floor(item.quantity || 0) > 0)
      .map((item) => {
        const qty = Math.max(0, Math.floor(item.quantity || 0));
        const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
        const regularUnitPrice = Math.max(
          unitPrice,
          Number(item.regularUnitPrice ?? unitPrice) || unitPrice
        );
        return {
          productId: item.productId,
          name: item.name,
          quantity: qty,
          ...(item.originalQuantity !== undefined
            ? { originalQuantity: item.originalQuantity }
            : {}),
          unitPrice,
          regularUnitPrice,
          lineTotal: qty * unitPrice,
          bulkApplied: Boolean(item.bulkApplied),
        };
      });

    if (cleanedItems.length === 0) {
      return {
        cloudSaved: false,
        error: 'Keep at least 1 cup in the order, or use Cancel Order instead.',
      };
    }

    const totalCups = cleanedItems.reduce((sum, i) => sum + i.quantity, 0);
    const subtotalRegular = cleanedItems.reduce(
      (sum, i) => sum + i.quantity * i.regularUnitPrice,
      0
    );
    const totalAmount = cleanedItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const bulkSavings = Math.max(0, subtotalRegular - totalAmount);

    const { ref: orderRef, existingOrder } = await resolveOrderDocRef(
      orderId,
      docId
    );

    // Annotate originalQuantity on items whose quantity changed from customer's initial order
    const existingQtyByProduct: Partial<Record<ProductId, number>> = {};
    const existingOrigByProduct: Partial<Record<ProductId, number>> = {};
    if (existingOrder) {
      for (const prevItem of existingOrder.items) {
        existingQtyByProduct[prevItem.productId] =
          (existingQtyByProduct[prevItem.productId] || 0) + prevItem.quantity;
        existingOrigByProduct[prevItem.productId] =
          prevItem.originalQuantity ?? prevItem.quantity;
      }
    }

    const finalItems = cleanedItems.map((item) => {
      const priorOrig = existingOrigByProduct[item.productId];
      if (priorOrig !== undefined && priorOrig !== item.quantity) {
        return { ...item, originalQuantity: priorOrig };
      }
      const { originalQuantity: _ignored, ...rest } = item;
      return rest;
    });

    await withTimeout(
      updateDoc(orderRef, {
        items: finalItems,
        totalCups,
        subtotalRegular,
        bulkSavings,
        totalAmount,
        itemsAdjustedBy: adjustedBy,
        itemsAdjustedAt: now,
      })
    );

    if (existingOrder) {
      const deltas: Partial<Record<ProductId, number>> = {};
      for (const id of PRODUCT_ORDER) {
        const oldQty = existingQtyByProduct[id] || 0;
        const newQty =
          finalItems.find((i) => i.productId === id)?.quantity || 0;
        const diff = oldQty - newQty;
        if (diff !== 0) {
          deltas[id] = diff;
        }
      }
      adjustStockDeltas(deltas).catch(() => {});
    }

    triggerServerPushNotify({
      type: 'order_update',
      orderId,
      order: existingOrder
        ? {
            ...existingOrder,
            items: finalItems,
            totalCups,
            subtotalRegular,
            bulkSavings,
            totalAmount,
            itemsAdjustedBy: adjustedBy,
            itemsAdjustedAt: now,
          }
        : undefined,
    });

    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to update order quantities.'),
    };
  }
}

export async function cancelOrderInFirestore(
  orderId: string,
  cancelledBy: string,
  docId?: string
): Promise<{ cloudSaved: boolean; error?: string }> {
  const now = new Date().toISOString();
  try {
    const { ref: orderRef, existingOrder: prevOrder } =
      await resolveOrderDocRef(orderId, docId);
    const shouldRestoreStock =
      prevOrder &&
      (prevOrder.status === 'pending' || prevOrder.status === 'confirmed');

    if (shouldRestoreStock && prevOrder) {
      adjustStockByOrderItems(prevOrder.items, 'restore').catch(() => {});
    }

    const cancelledOrder: DairyOrder | undefined = prevOrder
      ? {
          ...prevOrder,
          status: 'cancelled',
          cancelledBy,
          cancelledAt: now,
        }
      : undefined;

    triggerServerPushNotify({
      type: 'order_update',
      orderId,
      order: cancelledOrder,
    });

    // Auto-delete cancelled orders immediately from active orders
    const removal = await removeOrderDocWithFallback(orderRef, {
      status: 'cancelled',
      cancelledBy,
      cancelledAt: now,
    });
    if (!removal.removed) {
      // Fallback: at least mark cancelled if delete/soft-delete wasn't allowed
      await withTimeout(
        updateDoc(orderRef, {
          status: 'cancelled',
          cancelledBy,
          cancelledAt: now,
        })
      ).catch(() => {});
      return {
        cloudSaved: false,
        error: removal.error || 'Unable to delete cancelled order.',
      };
    }

    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to cancel order.'),
    };
  }
}

export async function markOrderCashCollected(
  orderId: string,
  collectorLabel: string,
  role: 'owner' | 'staff',
  fallbackOrder?: DairyOrder
): Promise<{ cloudSaved: boolean; error?: string }> {
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  try {
    const { ref: orderRef, existingOrder } = await resolveOrderDocRef(
      orderId,
      fallbackOrder?.docId
    );
    const baseOrder = existingOrder || fallbackOrder;

    // Auto-delete delivered order from active orders collection (or soft-delete on permission-denied)
    const removal = await removeOrderDocWithFallback(orderRef, {
      cashCollected: true,
      cashCollectedBy: collectorLabel,
      cashCollectedRole: role,
      cashCollectedAt: now,
      deliveredAt: now,
      deliveredAtMs: nowMs,
      status: 'delivered',
    });

    if (!removal.removed) {
      return {
        cloudSaved: false,
        error: removal.error || 'Unable to update order in Firestore.',
      };
    }

    if (baseOrder) {
      const deliveredOrder: DairyOrder = {
        ...baseOrder,
        cashCollected: true,
        cashCollectedBy: collectorLabel,
        cashCollectedRole: role,
        cashCollectedAt: now,
        status: 'delivered',
      };
      await archiveOrderToSalesRecord(deliveredOrder, {
        cashCollected: true,
        cashCollectedBy: collectorLabel,
        deliveredAt: now,
        deliveredAtMs: nowMs,
      });
      triggerServerPushNotify({
        type: 'order_update',
        orderId: deliveredOrder.orderId,
        order: deliveredOrder,
      });
    } else {
      triggerServerPushNotify({ type: 'order_update', orderId });
    }

    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to update order in Firestore.'),
    };
  }
}

export async function updateOrderStatusInFirestore(
  orderId: string,
  status: 'pending' | 'confirmed' | 'delivered' | 'cancelled',
  fallbackOrder?: DairyOrder
): Promise<{ cloudSaved: boolean; error?: string }> {
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  try {
    const { ref: orderRef, existingOrder } = await resolveOrderDocRef(
      orderId,
      fallbackOrder?.docId
    );
    const baseOrder = existingOrder || fallbackOrder;

    if (status === 'delivered') {
      const removal = await removeOrderDocWithFallback(orderRef, {
        status: 'delivered',
        deliveredAt: now,
        deliveredAtMs: nowMs,
      });
      if (!removal.removed) {
        return {
          cloudSaved: false,
          error: removal.error || 'Unable to mark order as delivered.',
        };
      }

      if (baseOrder) {
        const deliveredOrder: DairyOrder = {
          ...baseOrder,
          status: 'delivered',
        };
        await archiveOrderToSalesRecord(deliveredOrder, {
          deliveredAt: now,
          deliveredAtMs: nowMs,
        });
        triggerServerPushNotify({
          type: 'order_update',
          orderId: deliveredOrder.orderId,
          order: deliveredOrder,
        });
      } else {
        triggerServerPushNotify({ type: 'order_update', orderId });
      }
      return { cloudSaved: true };
    }

    if (status === 'cancelled') {
      return cancelOrderInFirestore(orderId, 'Admin', fallbackOrder?.docId);
    }

    await withTimeout(updateDoc(orderRef, { status }));
    triggerServerPushNotify({
      type: 'order_update',
      orderId,
      order: baseOrder ? { ...baseOrder, status } : undefined,
    });
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to update status in Firestore.'),
    };
  }
}

export async function deleteOrderFromFirestore(
  orderId: string,
  docId?: string
): Promise<{ cloudDeleted: boolean; error?: string }> {
  try {
    const { ref: orderRef, existingOrder: prevOrder } =
      await resolveOrderDocRef(orderId, docId);
    const shouldRestoreStock =
      prevOrder &&
      (prevOrder.status === 'pending' || prevOrder.status === 'confirmed');

    if (prevOrder && prevOrder.status === 'delivered') {
      await archiveOrderToSalesRecord(prevOrder).catch(() => {});
    }

    const removal = await removeOrderDocWithFallback(orderRef);
    if (!removal.removed) {
      return {
        cloudDeleted: false,
        error: removal.error || 'Unable to delete order from Firestore.',
      };
    }

    if (shouldRestoreStock && prevOrder) {
      adjustStockByOrderItems(prevOrder.items, 'restore').catch(() => {});
    }
    return { cloudDeleted: true };
  } catch (err) {
    return {
      cloudDeleted: false,
      error: formatFirebaseError(err, 'Unable to delete order from Firestore.'),
    };
  }
}

export async function autoCleanupFinishedOrders(
  orders: DairyOrder[]
): Promise<void> {
  const finished = orders.filter(
    (o) => !o.deleted && (o.status === 'cancelled' || o.status === 'delivered')
  );
  if (finished.length === 0) return;

  await Promise.all(
    finished.map(async (order) => {
      try {
        if (order.status === 'delivered') {
          await archiveOrderToSalesRecord(order);
        }
        const { ref } = await resolveOrderDocRef(order.orderId, order.docId);
        await removeOrderDocWithFallback(ref, { status: order.status });
      } catch {
        // Best-effort background cleanup
      }
    })
  );
}
