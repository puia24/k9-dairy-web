import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAnalytics, isSupported, Analytics } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInAnonymously,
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
export const auth = getAuth(app);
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

let authInitPromise: Promise<void> | null = null;

async function waitForAuthState(): Promise<void> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
    return;
  }
  await new Promise<void>((resolve) => {
    const unsub = onAuthStateChanged(auth, () => {
      unsub();
      resolve();
    });
  });
}

export function ensureFirebaseAuth(): Promise<void> {
  if (auth.currentUser) {
    return Promise.resolve();
  }
  if (!authInitPromise) {
    authInitPromise = (async () => {
      try {
        await waitForAuthState();
        if (!auth.currentUser) {
          await signInAnonymously(auth);
        }
      } catch (err) {
        authInitPromise = null;
        throw err;
      }
    })();
  }
  return authInitPromise;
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

export function subscribeStoreConfig(
  onUpdate: (config: StoreConfig, syncedFromCloud: boolean) => void,
  onError?: (errMessage: string) => void
): () => void {
  let unsubscribeSnapshot: (() => void) | null = null;
  let cancelled = false;

  ensureFirebaseAuth()
    .then(() => {
      if (cancelled) return;
      const ref = doc(db, 'settings', 'storeConfig');
      unsubscribeSnapshot = onSnapshot(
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
    })
    .catch((err) => {
      if (!cancelled && onError) {
        onError(formatFirebaseError(err, 'Firebase anonymous authentication failed.'));
      }
    });

  return () => {
    cancelled = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
    }
  };
}

export async function saveStoreConfigToFirestore(
  config: StoreConfig
): Promise<{ cloudSaved: boolean; error?: string }> {
  const payload: StoreConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  try {
    await ensureFirebaseAuth();
    await setDoc(doc(db, 'settings', 'storeConfig'), payload, { merge: true });
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to sync store settings to Firestore.'),
    };
  }
}

export async function updateProductStockInFirestore(
  stockUpdates: Partial<Record<import('../types').ProductId, number>>
): Promise<{ cloudSaved: boolean; error?: string }> {
  try {
    await ensureFirebaseAuth();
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

  const snap = await getDoc(doc(db, 'settings', 'storeConfig'));
  const baseConfig = snap.exists()
    ? mergeStoreConfig(snap.data() as Partial<StoreConfig>)
    : DEFAULT_STORE_CONFIG;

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
  let unsubscribeSnapshot: (() => void) | null = null;
  let cancelled = false;

  ensureFirebaseAuth()
    .then(() => {
      if (cancelled) return;
      unsubscribeSnapshot = onSnapshot(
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
    })
    .catch((err) => {
      if (!cancelled) {
        onUpdate(loadCachedWholesaleUsers(), false);
        if (onError) onError(err instanceof Error ? err : new Error(formatFirebaseError(err)));
      }
    });

  return () => {
    cancelled = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
    }
  };
}

export async function upsertWholesaleUser(
  user: WholesaleUser
): Promise<{ cloudSaved: boolean; error?: string }> {
  const existing = loadCachedWholesaleUsers().filter((u) => u.id !== user.id);
  saveCachedWholesaleUsers([user, ...existing]);

  try {
    await ensureFirebaseAuth();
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
    await ensureFirebaseAuth();
    await deleteDoc(doc(db, 'wholesaleUsers', userId));
  } catch {
    // Ignore if offline
  }
}

async function fetchAllWholesaleUsers(): Promise<WholesaleUser[]> {
  try {
    await ensureFirebaseAuth();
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
  let unsubscribeSnapshot: (() => void) | null = null;
  let cancelled = false;

  ensureFirebaseAuth()
    .then(() => {
      if (cancelled) return;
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

      unsubscribeSnapshot = onSnapshot(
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
    })
    .catch((err) => {
      if (!cancelled) {
        onUpdate(loadCachedTeamMembers(), false);
        if (onError) onError(err instanceof Error ? err : new Error(formatFirebaseError(err)));
      }
    });

  return () => {
    cancelled = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
    }
  };
}

export async function upsertTeamMember(
  member: TeamMember
): Promise<{ cloudSaved: boolean; error?: string }> {
  const existing = loadCachedTeamMembers().filter((m) => m.id !== member.id);
  saveCachedTeamMembers([member, ...existing]);

  try {
    await ensureFirebaseAuth();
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
    await ensureFirebaseAuth();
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
    await ensureFirebaseAuth();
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

export async function placeOrderInFirestore(
  order: DairyOrder
): Promise<{ cloudSaved: boolean; error?: string }> {
  try {
    await ensureFirebaseAuth();
    await withTimeout(setDoc(doc(db, 'orders', order.orderId), order));
    adjustStockByOrderItems(order.items, 'deduct').catch(() => {});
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

export function subscribeLiveOrders(
  onUpdate: (orders: DairyOrder[], syncedFromCloud: boolean) => void,
  onError?: (errMessage: string) => void
): () => void {
  let unsubscribeSnapshot: (() => void) | null = null;
  let cancelled = false;

  ensureFirebaseAuth()
    .then(() => {
      if (cancelled) return;
      const colRef = collection(db, 'orders');
      unsubscribeSnapshot = onSnapshot(
        colRef,
        (snapshot) => {
          const cloudOrders = snapshot.docs.map((d) =>
            normalizeFirestoreOrder(d.data() as Record<string, unknown>, d.id)
          );
          onUpdate(sortOrdersDesc(cloudOrders), true);
        },
        (error) => {
          if (onError) onError(formatFirebaseError(error));
        }
      );
    })
    .catch((err) => {
      if (!cancelled && onError) {
        onError(formatFirebaseError(err, 'Firebase anonymous authentication failed.'));
      }
    });

  return () => {
    cancelled = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
    }
  };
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
  try {
    await ensureFirebaseAuth();
    await withTimeout(
      updateDoc(doc(db, 'orders', orderId), {
        status: 'confirmed',
        scheduledDeliveryDate: payload.scheduledDeliveryDate,
        scheduledDeliveryTime: payload.scheduledDeliveryTime,
        respondedBy: payload.respondedBy,
        respondedAt: now,
      })
    );
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to save delivery schedule.'),
    };
  }
}

export async function cancelOrderInFirestore(
  orderId: string,
  cancelledBy: string
): Promise<{ cloudSaved: boolean; error?: string }> {
  const now = new Date().toISOString();
  try {
    await ensureFirebaseAuth();
    const orderRef = doc(db, 'orders', orderId);
    const snap = await withTimeout(getDoc(orderRef));
    const prevOrder = snap.exists()
      ? normalizeFirestoreOrder(snap.data() as Record<string, unknown>, snap.id)
      : null;
    const shouldRestoreStock =
      prevOrder &&
      (prevOrder.status === 'pending' || prevOrder.status === 'confirmed');

    await withTimeout(
      updateDoc(orderRef, {
        status: 'cancelled',
        cancelledBy,
        cancelledAt: now,
      })
    );
    if (shouldRestoreStock && prevOrder) {
      adjustStockByOrderItems(prevOrder.items, 'restore').catch(() => {});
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
  role: 'owner' | 'staff'
): Promise<{ cloudSaved: boolean; error?: string }> {
  const now = new Date().toISOString();
  try {
    await ensureFirebaseAuth();
    await withTimeout(
      updateDoc(doc(db, 'orders', orderId), {
        cashCollected: true,
        cashCollectedBy: collectorLabel,
        cashCollectedRole: role,
        cashCollectedAt: now,
        status: 'delivered',
      })
    );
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
  status: 'pending' | 'confirmed' | 'delivered' | 'cancelled'
): Promise<{ cloudSaved: boolean; error?: string }> {
  try {
    await ensureFirebaseAuth();
    await withTimeout(updateDoc(doc(db, 'orders', orderId), { status }));
    return { cloudSaved: true };
  } catch (err) {
    return {
      cloudSaved: false,
      error: formatFirebaseError(err, 'Unable to update status in Firestore.'),
    };
  }
}

export async function deleteOrderFromFirestore(
  orderId: string
): Promise<{ cloudDeleted: boolean; error?: string }> {
  try {
    await ensureFirebaseAuth();
    const orderRef = doc(db, 'orders', orderId);
    const snap = await withTimeout(getDoc(orderRef));
    const prevOrder = snap.exists()
      ? normalizeFirestoreOrder(snap.data() as Record<string, unknown>, snap.id)
      : null;
    const shouldRestoreStock =
      prevOrder &&
      (prevOrder.status === 'pending' || prevOrder.status === 'confirmed');

    await withTimeout(deleteDoc(orderRef));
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
