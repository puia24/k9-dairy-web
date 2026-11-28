import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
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
} from 'firebase/firestore';
import {
  AuthSession,
  DEFAULT_STORE_CONFIG,
  DairyOrder,
  PRODUCT_ORDER,
  StoreConfig,
  TeamMember,
  WholesaleUser,
} from '../types';

const firebaseConfig = {
  apiKey: "AIzaSyC_DMuPXLOwgAKUBPqFp_mFkyUmMJNm2UE",
  authDomain: "gen-lang-client-0905604944.firebaseapp.com",
  projectId: "gen-lang-client-0905604944",
  storageBucket: "gen-lang-client-0905604944.firebasestorage.app",
  messagingSenderId: "488052374607",
  appId: "1:488052374607:web:7f240a43d98cc9b6753e3a"
};

export const FIRESTORE_DATABASE_ID =
  'ai-studio-android-k9dairyd-81903cc6-a622-4d51-a909-1c14e9028719';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(
  app,
  'ai-studio-android-k9dairyd-81903cc6-a622-4d51-a909-1c14e9028719'
);
export const auth = getAuth(app);

const LOCAL_ORDERS_KEY = 'k9_dairy_orders_cache';
const LOCAL_CONFIG_KEY = 'k9_dairy_store_config_cache';
const LOCAL_USERS_KEY = 'k9_dairy_wholesale_users_cache';
const LOCAL_TEAM_KEY = 'k9_dairy_team_members_cache';
const SESSION_KEY = 'k9_dairy_active_session';
const CUSTOMER_SESSION_KEY = 'k9_dairy_customer_session';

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

export async function signOutAll() {
  saveSession(null);
  try {
    await firebaseSignOut(auth);
  } catch {
    // Ignore if not signed into Firebase Auth popup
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

export function mergeStoreConfig(raw?: Partial<StoreConfig> | null): StoreConfig {
  if (!raw) return DEFAULT_STORE_CONFIG;
  const mergedProducts = { ...DEFAULT_STORE_CONFIG.products };
  for (const id of PRODUCT_ORDER) {
    const incoming = raw.products?.[id];
    if (incoming) {
      mergedProducts[id] = {
        ...DEFAULT_STORE_CONFIG.products[id],
        ...incoming,
        id,
        price: Number(incoming.price ?? DEFAULT_STORE_CONFIG.products[id].price),
        bulkPrice: Number(incoming.bulkPrice ?? DEFAULT_STORE_CONFIG.products[id].bulkPrice),
        bulkMinQty: Number(incoming.bulkMinQty ?? DEFAULT_STORE_CONFIG.products[id].bulkMinQty),
        stock: Number(incoming.stock ?? DEFAULT_STORE_CONFIG.products[id].stock),
      };
    }
  }
  return {
    isStoreOpen: raw.isStoreOpen ?? DEFAULT_STORE_CONFIG.isStoreOpen,
    upiId: raw.upiId || DEFAULT_STORE_CONFIG.upiId,
    upiName: raw.upiName || DEFAULT_STORE_CONFIG.upiName,
    whatsappNumber: raw.whatsappNumber || DEFAULT_STORE_CONFIG.whatsappNumber,
    defaultTheme: raw.defaultTheme || 'classic',
    products: mergedProducts,
    updatedAt: raw.updatedAt,
  };
}

export function loadCachedConfig(): StoreConfig {
  try {
    const raw = localStorage.getItem(LOCAL_CONFIG_KEY);
    if (!raw) return DEFAULT_STORE_CONFIG;
    return mergeStoreConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_STORE_CONFIG;
  }
}

function saveCachedConfig(config: StoreConfig) {
  try {
    localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore
  }
}

export function subscribeStoreConfig(
  onUpdate: (config: StoreConfig, syncedFromCloud: boolean) => void,
  onError?: (err: Error) => void
): () => void {
  const ref = doc(db, 'settings', 'storeConfig');

  getDoc(ref)
    .then((snap) => {
      if (!snap.exists()) {
        setDoc(ref, {
          ...DEFAULT_STORE_CONFIG,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }
    })
    .catch(() => {});

  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const merged = mergeStoreConfig(snap.data() as Partial<StoreConfig>);
        saveCachedConfig(merged);
        onUpdate(merged, true);
      } else {
        onUpdate(loadCachedConfig(), false);
      }
    },
    (error) => {
      onUpdate(loadCachedConfig(), false);
      if (onError) onError(error);
    }
  );
}

export async function saveStoreConfigToFirestore(
  config: StoreConfig
): Promise<{ cloudSaved: boolean; error?: string }> {
  const payload: StoreConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  saveCachedConfig(payload);
  try {
    await setDoc(doc(db, 'settings', 'storeConfig'), payload, { merge: true });
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: err instanceof Error ? err.message : 'Unable to sync store settings to Firestore.',
    };
  }
}

export async function updateProductStockInFirestore(
  stockUpdates: Partial<Record<import('../types').ProductId, number>>
): Promise<{ cloudSaved: boolean; error?: string }> {
  let baseConfig = loadCachedConfig();
  try {
    const snap = await getDoc(doc(db, 'settings', 'storeConfig'));
    if (snap.exists()) {
      baseConfig = mergeStoreConfig(snap.data() as Partial<StoreConfig>);
    }
  } catch {
    // Fallback to cached config
  }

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
}

async function adjustStockByOrderItems(
  items: DairyOrder['items'],
  direction: 'deduct' | 'restore'
) {
  if (!items || items.length === 0) return;

  let baseConfig = loadCachedConfig();
  try {
    const snap = await getDoc(doc(db, 'settings', 'storeConfig'));
    if (snap.exists()) {
      baseConfig = mergeStoreConfig(snap.data() as Partial<StoreConfig>);
    }
  } catch {
    // Fallback to cached config
  }

  const nextProducts = { ...baseConfig.products };
  for (const item of items) {
    const current = nextProducts[item.productId];
    if (!current) continue;
    const delta = direction === 'deduct' ? -item.quantity : item.quantity;
    nextProducts[item.productId] = {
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

export async function authenticateWholesaleWithGoogle(): Promise<{
  ok: boolean;
  user?: WholesaleUser;
  message?: string;
}> {
  try {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    const email = result.user.email?.toLowerCase();
    if (!email) {
      return { ok: false, message: 'No email returned from Google account.' };
    }

    const users = await fetchAllWholesaleUsers();
    const match = users.find(
      (u) => u.email && normalizeIdentifier(u.email) === email
    );

    if (match && match.status === 'blocked') {
      await firebaseSignOut(auth).catch(() => {});
      return {
        ok: false,
        message: 'Your wholesale access has been disabled by Admin.',
      };
    }

    const now = new Date().toISOString();
    const userRecord: WholesaleUser = match || {
      id: `shop-${email.replace(/[^a-z0-9]/g, '_')}`,
      shopName: result.user.displayName || 'Wholesale Shop',
      ownerName: result.user.displayName || 'Shopkeeper',
      phone: result.user.phoneNumber || '',
      email,
      address: '',
      status: 'approved',
      createdAt: now,
      approvedAt: now,
    };

    await upsertWholesaleUser(userRecord);
    return { ok: true, user: userRecord };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : 'Google sign-in unavailable. Use the Shop Sign In form.',
    };
  }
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

const LOCAL_UNSYNCED_ORDERS_KEY = 'k9_dairy_unsynced_orders';
const LOCAL_DELETED_ORDERS_KEY = 'k9_dairy_deleted_orders';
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

function withTimeout<T>(promise: Promise<T>, ms = 6000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('Request timed out')), ms)
    ),
  ]);
}

function loadOrderList(key: string): DairyOrder[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOrderList(key: string, orders: DairyOrder[]) {
  try {
    localStorage.setItem(key, JSON.stringify(orders.slice(0, 250)));
  } catch {
    // Ignore
  }
}

function loadDeletedOrderIds(): string[] {
  try {
    const raw = localStorage.getItem(LOCAL_DELETED_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function markOrderDeletedLocally(orderId: string) {
  try {
    const next = Array.from(
      new Set([orderId, ...loadDeletedOrderIds()])
    ).slice(0, 500);
    localStorage.setItem(LOCAL_DELETED_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

function sortOrdersDesc(orders: DairyOrder[]): DairyOrder[] {
  return [...orders].sort((a, b) => {
    const aMs = a.createdAtMs || Date.parse(a.createdAt) || 0;
    const bMs = b.createdAtMs || Date.parse(b.createdAt) || 0;
    return bMs - aMs;
  });
}

function upsertUnsyncedOrder(order: DairyOrder) {
  const existing = loadOrderList(LOCAL_UNSYNCED_ORDERS_KEY).filter(
    (o) => o.orderId !== order.orderId
  );
  saveOrderList(LOCAL_UNSYNCED_ORDERS_KEY, [order, ...existing]);
}

function removeUnsyncedOrder(orderId: string) {
  const remaining = loadOrderList(LOCAL_UNSYNCED_ORDERS_KEY).filter(
    (o) => o.orderId !== orderId
  );
  saveOrderList(LOCAL_UNSYNCED_ORDERS_KEY, remaining);
}

export function loadCachedOrders(): DairyOrder[] {
  const deletedSet = new Set(loadDeletedOrderIds());
  const cached = loadOrderList(LOCAL_ORDERS_KEY);
  const unsynced = loadOrderList(LOCAL_UNSYNCED_ORDERS_KEY);
  const mergedMap = new Map<string, DairyOrder>();

  for (const o of cached) {
    if (o?.orderId && !deletedSet.has(o.orderId)) {
      mergedMap.set(o.orderId, o);
    }
  }
  for (const o of unsynced) {
    if (o?.orderId && !deletedSet.has(o.orderId)) {
      mergedMap.set(o.orderId, o);
    }
  }

  return sortOrdersDesc(Array.from(mergedMap.values()));
}

function saveCachedOrders(orders: DairyOrder[]) {
  saveOrderList(LOCAL_ORDERS_KEY, sortOrdersDesc(orders));
}

export async function placeOrderInFirestore(
  order: DairyOrder
): Promise<{ cloudSaved: boolean; error?: string }> {
  upsertUnsyncedOrder(order);
  const existing = loadCachedOrders().filter((o) => o.orderId !== order.orderId);
  saveCachedOrders([order, ...existing]);

  try {
    await withTimeout(setDoc(doc(db, 'orders', order.orderId), order));
    removeUnsyncedOrder(order.orderId);
    adjustStockByOrderItems(order.items, 'deduct').catch(() => {});
    return { cloudSaved: true };
  } catch (err) {
    adjustStockByOrderItems(order.items, 'deduct').catch(() => {});
    return {
      cloudSaved: false,
      error:
        err instanceof Error ? err.message : 'Unable to save order to Firestore.',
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
          productId: (it.productId as DairyOrder['items'][number]['productId']) || 'sweet_dhoi',
          name: String(it.name || 'Dairy Item'),
          quantity: qty,
          unitPrice,
          regularUnitPrice: Number(it.regularUnitPrice ?? unitPrice) || unitPrice,
          lineTotal,
          bulkApplied: Boolean(it.bulkApplied),
        };
      })
    : [];

  const computedCups = items.reduce((sum, i) => sum + i.quantity, 0);
  const computedTotal = items.reduce((sum, i) => sum + i.lineTotal, 0);

  return {
    ...(raw as unknown as DairyOrder),
    orderId,
    customerName: String(raw.customerName || 'Wholesale Shop'),
    phone: String(raw.phone || ''),
    deliveryAddress: String(raw.deliveryAddress || ''),
    paymentMode: raw.paymentMode === 'UPI' ? 'UPI' : 'COD',
    items,
    totalCups: Number(raw.totalCups ?? computedCups) || computedCups,
    subtotalRegular: Number(raw.subtotalRegular ?? computedTotal) || computedTotal,
    bulkSavings: Number(raw.bulkSavings ?? 0) || 0,
    totalAmount: Number(raw.totalAmount ?? computedTotal) || computedTotal,
    status,
    cashCollected: Boolean(raw.cashCollected),
    createdAt: parsedCreated.iso,
    createdAtMs: finalMs,
  };
}

export function subscribeLiveOrders(
  onUpdate: (orders: DairyOrder[], syncedFromCloud: boolean) => void,
  onError?: (err: Error) => void
): () => void {
  const colRef = collection(db, 'orders');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const deletedSet = new Set(loadDeletedOrderIds());
      const cloudMap = new Map<string, DairyOrder>();

      for (const d of snapshot.docs) {
        const normalized = normalizeFirestoreOrder(
          d.data() as Record<string, unknown>,
          d.id
        );
        if (deletedSet.has(normalized.orderId)) continue;
        cloudMap.set(normalized.orderId, normalized);
      }

      // Preserve any locally created or locally modified orders not yet confirmed synced
      const unsynced = loadOrderList(LOCAL_UNSYNCED_ORDERS_KEY);
      const stillUnsynced: DairyOrder[] = [];
      for (const localOrder of unsynced) {
        if (!localOrder?.orderId || deletedSet.has(localOrder.orderId)) continue;
        cloudMap.set(localOrder.orderId, localOrder);
        stillUnsynced.push(localOrder);
      }
      saveOrderList(LOCAL_UNSYNCED_ORDERS_KEY, stillUnsynced);

      const merged = sortOrdersDesc(Array.from(cloudMap.values()));
      saveCachedOrders(merged);
      onUpdate(merged, true);
    },
    (error) => {
      onUpdate(loadCachedOrders(), false);
      if (onError) onError(error);
    }
  );
}

export function subscribeShopkeeperOrders(
  user: WholesaleUser,
  onUpdate: (orders: DairyOrder[], syncedFromCloud: boolean) => void
): () => void {
  const filterForUser = (all: DairyOrder[]) => {
    const normPhone = normalizeIdentifier(user.phone);
    return all.filter(
      (o) =>
        o.userId === user.id || normalizeIdentifier(o.phone) === normPhone
    );
  };

  return subscribeLiveOrders(
    (all, synced) => onUpdate(filterForUser(all), synced),
    () => onUpdate(filterForUser(loadCachedOrders()), false)
  );
}

export async function respondToOrderInFirestore(
  orderId: string,
  payload: {
    scheduledDeliveryDate: string;
    scheduledDeliveryTime: string;
    respondedBy: string;
  }
): Promise<{ cloudSaved: boolean; error?: string }> {
  const now = new Date().toISOString();
  const cached = loadCachedOrders().map((o) =>
    o.orderId === orderId
      ? {
          ...o,
          status: 'confirmed' as const,
          scheduledDeliveryDate: payload.scheduledDeliveryDate,
          scheduledDeliveryTime: payload.scheduledDeliveryTime,
          respondedBy: payload.respondedBy,
          respondedAt: now,
        }
      : o
  );
  saveCachedOrders(cached);
  const updatedOrder = cached.find((o) => o.orderId === orderId);
  if (updatedOrder) upsertUnsyncedOrder(updatedOrder);

  try {
    await withTimeout(
      updateDoc(doc(db, 'orders', orderId), {
        status: 'confirmed',
        scheduledDeliveryDate: payload.scheduledDeliveryDate,
        scheduledDeliveryTime: payload.scheduledDeliveryTime,
        respondedBy: payload.respondedBy,
        respondedAt: now,
      })
    );
    removeUnsyncedOrder(orderId);
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to save delivery schedule.',
    };
  }
}

export async function cancelOrderInFirestore(
  orderId: string,
  cancelledBy: string
): Promise<{ cloudSaved: boolean; error?: string }> {
  const now = new Date().toISOString();
  const prevOrder = loadCachedOrders().find((o) => o.orderId === orderId);
  const shouldRestoreStock =
    prevOrder &&
    (prevOrder.status === 'pending' || prevOrder.status === 'confirmed');

  const cached = loadCachedOrders().map((o) =>
    o.orderId === orderId
      ? {
          ...o,
          status: 'cancelled' as const,
          cancelledBy,
          cancelledAt: now,
        }
      : o
  );
  saveCachedOrders(cached);
  const updatedOrder = cached.find((o) => o.orderId === orderId);
  if (updatedOrder) upsertUnsyncedOrder(updatedOrder);

  try {
    await withTimeout(
      updateDoc(doc(db, 'orders', orderId), {
        status: 'cancelled',
        cancelledBy,
        cancelledAt: now,
      })
    );
    removeUnsyncedOrder(orderId);
    if (shouldRestoreStock && prevOrder) {
      adjustStockByOrderItems(prevOrder.items, 'restore').catch(() => {});
    }
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: err instanceof Error ? err.message : 'Unable to cancel order.',
    };
  }
}

export async function markOrderCashCollected(
  orderId: string,
  collectorLabel: string,
  role: 'owner' | 'staff'
): Promise<{ cloudSaved: boolean; error?: string }> {
  const now = new Date().toISOString();
  const cached = loadCachedOrders().map((o) =>
    o.orderId === orderId
      ? {
          ...o,
          cashCollected: true,
          cashCollectedBy: collectorLabel,
          cashCollectedRole: role,
          cashCollectedAt: now,
          status: 'delivered' as const,
        }
      : o
  );
  saveCachedOrders(cached);
  const updatedOrder = cached.find((o) => o.orderId === orderId);
  if (updatedOrder) upsertUnsyncedOrder(updatedOrder);

  try {
    await withTimeout(
      updateDoc(doc(db, 'orders', orderId), {
        cashCollected: true,
        cashCollectedBy: collectorLabel,
        cashCollectedRole: role,
        cashCollectedAt: now,
        status: 'delivered',
      })
    );
    removeUnsyncedOrder(orderId);
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to update order in Firestore.',
    };
  }
}

export async function updateOrderStatusInFirestore(
  orderId: string,
  status: 'pending' | 'confirmed' | 'delivered' | 'cancelled'
): Promise<{ cloudSaved: boolean; error?: string }> {
  const cached = loadCachedOrders().map((o) =>
    o.orderId === orderId ? { ...o, status } : o
  );
  saveCachedOrders(cached);
  const updatedOrder = cached.find((o) => o.orderId === orderId);
  if (updatedOrder) upsertUnsyncedOrder(updatedOrder);

  try {
    await withTimeout(updateDoc(doc(db, 'orders', orderId), { status }));
    removeUnsyncedOrder(orderId);
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to update status in Firestore.',
    };
  }
}

export async function deleteOrderFromFirestore(
  orderId: string
): Promise<{ cloudDeleted: boolean; error?: string }> {
  const prevOrder = loadCachedOrders().find((o) => o.orderId === orderId);
  const shouldRestoreStock =
    prevOrder &&
    (prevOrder.status === 'pending' || prevOrder.status === 'confirmed');

  markOrderDeletedLocally(orderId);
  removeUnsyncedOrder(orderId);
  const remaining = loadCachedOrders().filter((o) => o.orderId !== orderId);
  saveCachedOrders(remaining);

  try {
    await withTimeout(deleteDoc(doc(db, 'orders', orderId)));
    if (shouldRestoreStock && prevOrder) {
      adjustStockByOrderItems(prevOrder.items, 'restore').catch(() => {});
    }
    return { cloudDeleted: true };
  } catch (err) {
    if (shouldRestoreStock && prevOrder) {
      adjustStockByOrderItems(prevOrder.items, 'restore').catch(() => {});
    }
    return {
      cloudDeleted: false,
      error:
        err instanceof Error
          ? err.message
          : 'Removed locally; unable to delete order from Firestore.',
    };
  }
}
