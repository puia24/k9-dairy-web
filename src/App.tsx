import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  BellRing,
  CalendarClock,
  ClipboardList,
  LogIn,
  Megaphone,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AppSettings,
  DEFAULT_STORE_CONFIG,
  DairyOrder,
  PRODUCT_ORDER,
  ProductId,
  SalesRecord,
  StoreConfig,
  TeamMember,
  WholesaleUser,
} from './types';
import {
  applyAppSettingsToDom,
  loadAppSettings,
  saveAppSettings,
} from './lib/appSettings';
import {
  autoCleanupFinishedOrders,
  loadCustomerHiddenOrderIds,
  loadSavedCustomerUser,
  normalizeIdentifier,
  saveCustomerUserSession,
  subscribeLiveOrders,
  subscribeSalesRecords,
  subscribeStoreConfig,
  subscribeWholesaleUsers,
} from './lib/firebase';
import {
  InAppNotification,
  PushPermissionState,
  ensureWebPushSubscription,
  getPushPermission,
  hasActivePushSubscription,
  registerBackgroundOrderSync,
  registerNotificationServiceWorker,
  requestPushPermission,
  syncWatchContextToServiceWorker,
  triggerBrowserPushNotification,
  triggerHapticVibration,
} from './lib/notifications';
import {
  computeOrderSummary,
  formatINR,
  formatShortDateTime,
  getCombinedDhoiQty,
} from './lib/pricing';
import { ProductCard } from './components/ProductCard';
import { CheckoutPanel } from './components/CheckoutPanel';
import {
  MyOrdersPanel,
  loadSavedOrderIds,
  loadSavedShopPhone,
} from './components/MyOrdersPanel';
import { TeamLoginModal } from './components/TeamLoginModal';
import { CustomerLoginModal } from './components/CustomerLoginModal';
import { AdminPanel } from './components/AdminPanel';
import { AppSettingsModal } from './components/AppSettingsModal';
import { BrandLogo } from './components/BrandLogo';
import { PWAInstallButton } from './components/PWAInstallButton';

const HERO_IMAGE = '/src/assets/images/hero_dairy_banner_1795809800931.jpg';
const TEAM_SESSION_KEY = 'k9_dairy_team_session';

type StorefrontTab = 'catalog' | 'my_orders';

const EMPTY_QUANTITIES: Record<ProductId, number> = {
  sweet_dhoi: 0,
  plain_dhoi: 0,
  rasmalai: 0,
};

function loadSavedTeamMember(): TeamMember | null {
  try {
    const raw = localStorage.getItem(TEAM_SESSION_KEY);
    return raw ? (JSON.parse(raw) as TeamMember) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [config, setConfig] = useState<StoreConfig>(DEFAULT_STORE_CONFIG);
  const [quantities, setQuantities] =
    useState<Record<ProductId, number>>(EMPTY_QUANTITIES);
  const [heroImgError, setHeroImgError] = useState(false);
  // Customer (Shopkeeper) session state (saved to Admin Portal)
  const [customerUser, setCustomerUser] = useState<WholesaleUser | null>(() =>
    loadSavedCustomerUser()
  );
  const [showCustomerLogin, setShowCustomerLogin] = useState(false);

  // App Settings & Theme state
  const [appSettings, setAppSettings] = useState<AppSettings>(() => {
    const loaded = loadAppSettings();
    applyAppSettingsToDom(loaded);
    return loaded;
  });
  const [showAppSettings, setShowAppSettings] = useState(false);

  const [activeOrderPhone, setActiveOrderPhone] = useState(
    () => loadSavedCustomerUser()?.phone || loadSavedShopPhone()
  );
  const [storeTab, setStoreTab] = useState<StorefrontTab>(
    () => loadAppSettings().defaultTab
  );

  // Centralized live orders, weekly sales records & cloud sync status
  const [orders, setOrders] = useState<DairyOrder[]>([]);
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);
  const [ordersCloudSynced, setOrdersCloudSynced] = useState(false);
  const [configCloudSynced, setConfigCloudSynced] = useState(false);
  const [ordersSyncError, setOrdersSyncError] = useState<string | null>(null);
  const [configSyncError, setConfigSyncError] = useState<string | null>(null);
  const [pushPermission, setPushPermission] = useState<PushPermissionState>(() =>
    getPushPermission()
  );
  const [inAppAlert, setInAppAlert] = useState<InAppNotification | null>(null);
  const [unreadCustomerUpdates, setUnreadCustomerUpdates] = useState(0);
  const [, setHiddenOrderRevision] = useState(0);

  const handleUpdateAppSettings = (next: AppSettings) => {
    const resolved: AppSettings =
      !next.hasCustomTheme && config.defaultTheme
        ? { ...next, theme: config.defaultTheme }
        : next;
    setAppSettings(resolved);
    saveAppSettings(resolved);
    applyAppSettingsToDom(resolved);
  };

  // Protected Admin/Staff state (persisted once logged in; toggled via Back button)
  const tapTimestampsRef = useRef<number[]>([]);
  const [teamMember, setTeamMember] = useState<TeamMember | null>(() =>
    loadSavedTeamMember()
  );
  const [showAdminPanel, setShowAdminPanel] = useState<boolean>(() =>
    Boolean(loadSavedTeamMember())
  );
  const [showTeamLogin, setShowTeamLogin] = useState(false);

  const handleCustomerLoggedIn = (user: WholesaleUser) => {
    saveCustomerUserSession(user);
    setCustomerUser(user);
    setActiveOrderPhone(user.phone);
    setShowCustomerLogin(false);
  };

  const handleCustomerLogout = () => {
    saveCustomerUserSession(null);
    setCustomerUser(null);
  };

  const teamMemberRef = useRef(teamMember);
  const activePhoneRef = useRef(activeOrderPhone);
  const storeTabRef = useRef(storeTab);
  const initializedOrdersRef = useRef(false);
  const prevOrdersMapRef = useRef<Map<string, DairyOrder>>(new Map());
  const cleaningOrderIdsRef = useRef<Set<string>>(new Set());
  const initializedSalesRef = useRef(false);
  const prevSalesIdsRef = useRef<Set<string>>(new Set());
  const initializedAnnouncementRef = useRef(false);
  const prevAnnouncementAtRef = useRef<string>('');

  useEffect(() => {
    teamMemberRef.current = teamMember;
  }, [teamMember]);

  useEffect(() => {
    activePhoneRef.current = activeOrderPhone;
  }, [activeOrderPhone]);

  useEffect(() => {
    storeTabRef.current = storeTab;
  }, [storeTab]);

  useEffect(() => {
    registerNotificationServiceWorker().then(() => {
      if (getPushPermission() === 'granted') {
        ensureWebPushSubscription();
        registerBackgroundOrderSync();
      }
    });
    setPushPermission(getPushPermission());
  }, []);

  useEffect(() => {
    if (!initializedOrdersRef.current) return;

    const knownOrders: Record<
      string,
      {
        status: string;
        scheduledDeliveryDate?: string;
        scheduledDeliveryTime?: string;
      }
    > = {};
    for (const o of orders) {
      knownOrders[o.orderId] = {
        status: o.status,
        scheduledDeliveryDate: o.scheduledDeliveryDate,
        scheduledDeliveryTime: o.scheduledDeliveryTime,
      };
    }

    syncWatchContextToServiceWorker({
      isTeamMember: Boolean(teamMember),
      savedOrderIds: loadSavedOrderIds(),
      customerPhone:
        customerUser?.phone || activeOrderPhone || loadSavedShopPhone(),
      soundEnabled: appSettings.soundEnabled,
      ordersBaselineReady: true,
      knownOrders,
    });
  }, [
    teamMember,
    customerUser,
    activeOrderPhone,
    appSettings.soundEnabled,
    orders,
  ]);

  const handleEnablePush = async () => {
    const res = await requestPushPermission();
    setPushPermission(res);
  };

  const openAdminPanel = () => {
    setShowAdminPanel(true);
    if (window.location.hash !== '#admin') {
      window.history.pushState({ k9Admin: true }, '', '#admin');
    }
  };

  const handleBackToStore = () => {
    setShowAdminPanel(false);
    if (window.location.hash === '#admin') {
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search
      );
    }
  };

  const handleTitleTap = () => {
    const now = Date.now();
    const recent = tapTimestampsRef.current.filter((ts) => now - ts < 2500);
    recent.push(now);
    tapTimestampsRef.current = recent;

    if (recent.length >= 5) {
      tapTimestampsRef.current = [];
      if (teamMember) {
        // Already logged in during this session — open Admin directly without re-login
        openAdminPanel();
      } else {
        setShowTeamLogin(true);
      }
    }
  };

  useEffect(() => {
    applyAppSettingsToDom(appSettings);
  }, [appSettings]);

  useEffect(() => {
    const unsubscribe = subscribeStoreConfig(
      (liveConfig, synced) => {
        setConfig(liveConfig);
        setConfigCloudSynced(synced);
        if (synced) {
          setConfigSyncError(null);
        }

        const ann = liveConfig.announcement;
        const annUpdatedAt = ann?.updatedAt || '';
        if (!initializedAnnouncementRef.current) {
          prevAnnouncementAtRef.current = annUpdatedAt;
          initializedAnnouncementRef.current = true;
        } else if (
          ann?.enabled &&
          ann.message.trim() &&
          annUpdatedAt &&
          annUpdatedAt !== prevAnnouncementAtRef.current
        ) {
          prevAnnouncementAtRef.current = annUpdatedAt;
          const alertTitle = ann.title || 'Customer Notice';
          const alertBody = ann.durationLabel
            ? `${ann.durationLabel} · ${ann.message}`
            : ann.message;

          setInAppAlert({
            id: `announce-${annUpdatedAt}`,
            title: alertTitle,
            body: alertBody,
            target: 'catalog',
            createdAt: Date.now(),
          });
          triggerHapticVibration();
          hasActivePushSubscription().then((isSubscribed) => {
            if (!isSubscribed) {
              triggerBrowserPushNotification({
                title: `K9 Dairy · ${alertTitle}`,
                body: alertBody,
                tag: 'k9-store-notice',
              });
            }
          });
        } else {
          prevAnnouncementAtRef.current = annUpdatedAt;
        }

        if (liveConfig.defaultTheme) {
          setAppSettings((prev) => {
            if (prev.hasCustomTheme || prev.theme === liveConfig.defaultTheme) {
              return prev;
            }
            const next: AppSettings = {
              ...prev,
              theme: liveConfig.defaultTheme || prev.theme,
            };
            saveAppSettings(next);
            applyAppSettingsToDom(next);
            return next;
          });
        }
      },
      (errMessage) => {
        setConfigCloudSynced(false);
        setConfigSyncError(errMessage);
      }
    );
    return () => unsubscribe();
  }, []);

  // Keep logged-in customer synced with Admin portal updates/blocks
  useEffect(() => {
    const unsub = subscribeWholesaleUsers((users) => {
      setCustomerUser((current) => {
        if (!current) return null;
        const fresh = users.find((u) => u.id === current.id);
        if (!fresh) return current;
        if (fresh.status === 'blocked') {
          saveCustomerUserSession(null);
          return null;
        }
        saveCustomerUserSession(fresh);
        return fresh;
      });
    });
    return () => unsub();
  }, []);

  // Centralized real-time orders subscription + Push Notifications for Admin/Staff and Customers
  useEffect(() => {
    const unsubscribe = subscribeLiveOrders(
      (liveOrders, synced) => {
        setOrders(liveOrders);
        setOrdersCloudSynced(synced);
        if (synced) {
          setOrdersSyncError(null);
        }

        const nextMap = new Map<string, DairyOrder>();
        for (const order of liveOrders) {
          nextMap.set(order.orderId, order);
        }

        if (!initializedOrdersRef.current) {
          prevOrdersMapRef.current = nextMap;
          initializedOrdersRef.current = true;
          return;
        }

        const prevMap = prevOrdersMapRef.current;
        const savedIds = loadSavedOrderIds();
        const customerNormPhone = normalizeIdentifier(
          activePhoneRef.current || loadSavedShopPhone()
        );

        // 1. Admin & Staff Push Notification when a new wholesale order arrives
        if (teamMemberRef.current) {
          for (const order of liveOrders) {
            const createdMs = order.createdAt ? Date.parse(order.createdAt) : NaN;
            const isRecentOrder =
              Number.isNaN(createdMs) || Date.now() - createdMs < 12 * 60 * 60 * 1000;
            if (!prevMap.has(order.orderId) && order.status === 'pending' && isRecentOrder) {
              const title = `New Wholesale Order #${order.orderId}`;
              const body = `${order.customerName} (${order.deliveryAddress}) · ${order.totalCups} cups · ${formatINR(order.totalAmount)}`;

              setInAppAlert({
                id: `admin-${order.orderId}-${Date.now()}`,
                title,
                body,
                target: 'admin_orders',
                createdAt: Date.now(),
              });

              triggerHapticVibration();
              hasActivePushSubscription().then((isSubscribed) => {
                if (!isSubscribed) {
                  triggerBrowserPushNotification({
                    title,
                    body,
                    tag: `k9-new-order-${order.orderId}`,
                    url: '/?admin=1',
                  });
                }
              });
              break;
            }
          }
        }

        // 2. Customer Push Notification when Admin responds (schedule, delivery, or cancel)
        for (const order of liveOrders) {
          const isMine =
            savedIds.includes(order.orderId) ||
            (customerNormPhone.length >= 10 &&
              normalizeIdentifier(order.phone) === customerNormPhone);

          if (!isMine) continue;
          const prev = prevMap.get(order.orderId);
          if (!prev) continue;

          let title: string | null = null;
          let body: string | null = null;

          const scheduleChanged =
            Boolean(order.scheduledDeliveryDate) &&
            (order.scheduledDeliveryDate !== prev.scheduledDeliveryDate ||
              order.scheduledDeliveryTime !== prev.scheduledDeliveryTime ||
              (prev.status === 'pending' && order.status === 'confirmed'));

          if (scheduleChanged && order.status !== 'cancelled') {
            title = `Delivery Scheduled · #${order.orderId}`;
            body = `K9 Dairy confirmed delivery for ${order.scheduledDeliveryDate} (${order.scheduledDeliveryTime}).`;
          } else if (
            order.status === 'delivered' &&
            prev.status !== 'delivered'
          ) {
            title = `Order Delivered · #${order.orderId}`;
            body = `Your order (${order.totalCups} cups) has been marked delivered.`;
          } else if (
            order.itemsAdjustedAt &&
            order.itemsAdjustedAt !== prev.itemsAdjustedAt
          ) {
            title = `Order Updated · #${order.orderId}`;
            body = `Quantities adjusted based on stock: ${order.totalCups} cups · ${formatINR(order.totalAmount)}.`;
          } else if (
            order.status === 'cancelled' &&
            prev.status !== 'cancelled' &&
            !(order.cancelledBy || '').includes('(Shopkeeper)')
          ) {
            title = `Order Cancelled · #${order.orderId}`;
            body = `Order #${order.orderId} was cancelled by ${
              order.cancelledBy || 'Admin'
            }.`;
          }

          if (title && body) {
            setInAppAlert({
              id: `cust-${order.orderId}-${Date.now()}`,
              title,
              body,
              target: 'my_orders',
              createdAt: Date.now(),
            });

            if (storeTabRef.current !== 'my_orders') {
              setUnreadCustomerUpdates((c) => c + 1);
            }

            triggerHapticVibration();
            const alertTitle = title;
            const alertBody = body;
            const alertTag = `k9-order-update-${order.orderId}`;
            hasActivePushSubscription().then((isSubscribed) => {
              if (!isSubscribed) {
                triggerBrowserPushNotification({
                  title: alertTitle,
                  body: alertBody,
                  tag: alertTag,
                });
              }
            });
            break;
          }
        }

        prevOrdersMapRef.current = nextMap;

        // Auto-clean any leftover cancelled or delivered orders from active collection
        const toCleanup = liveOrders.filter(
          (o) =>
            (o.status === 'cancelled' || o.status === 'delivered') &&
            !cleaningOrderIdsRef.current.has(o.orderId)
        );
        if (toCleanup.length > 0) {
          for (const o of toCleanup) {
            cleaningOrderIdsRef.current.add(o.orderId);
          }
          autoCleanupFinishedOrders(toCleanup).catch(() => {});
        }
      },
      (errMessage) => {
        setOrdersCloudSynced(false);
        setOrdersSyncError(errMessage);
      }
    );

    return () => unsubscribe();
  }, []);

  // Subscribe to archived delivered sales records (Weekly Sales + Customer Delivery Memos)
  useEffect(() => {
    const unsubscribe = subscribeSalesRecords(
      (records) => {
        setSalesRecords(records);

        const nextIds = new Set(records.map((r) => r.orderId));
        if (!initializedSalesRef.current) {
          prevSalesIdsRef.current = nextIds;
          initializedSalesRef.current = true;
          return;
        }

        const savedIds = loadSavedOrderIds();
        const customerNormPhone = normalizeIdentifier(
          activePhoneRef.current || loadSavedShopPhone()
        );

        for (const rec of records) {
          if (prevSalesIdsRef.current.has(rec.orderId)) continue;
          const isMine =
            savedIds.includes(rec.orderId) ||
            (customerNormPhone.length >= 10 &&
              normalizeIdentifier(rec.phone) === customerNormPhone);
          if (!isMine) continue;

          const title = `Order Delivered · #${rec.orderId}`;
          const body = `Your order (${rec.totalCups} cups) has been delivered. Download your delivery memo in My Orders.`;
          setInAppAlert({
            id: `cust-deliv-${rec.orderId}-${Date.now()}`,
            title,
            body,
            target: 'my_orders',
            createdAt: Date.now(),
          });
          if (storeTabRef.current !== 'my_orders') {
            setUnreadCustomerUpdates((c) => c + 1);
          }
          triggerHapticVibration();
          break;
        }

        prevSalesIdsRef.current = nextIds;
      },
      () => {}
    );
    return () => unsubscribe();
  }, []);

  // Support #admin / ?admin URL access and browser Back button (popstate)
  useEffect(() => {
    const checkAdminRoute = () => {
      const params = new URLSearchParams(window.location.search);
      const wantsAdmin =
        window.location.hash === '#admin' || params.has('admin');

      if (wantsAdmin) {
        if (teamMemberRef.current) {
          setShowAdminPanel(true);
        } else {
          setShowTeamLogin(true);
        }
      }
    };

    const handlePopState = () => {
      if (window.location.hash === '#admin' && teamMemberRef.current) {
        setShowAdminPanel(true);
      } else {
        setShowAdminPanel(false);
      }
    };

    checkAdminRoute();
    window.addEventListener('hashchange', checkAdminRoute);
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('hashchange', checkAdminRoute);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleTeamAuthenticated = (member: TeamMember) => {
    try {
      localStorage.setItem(TEAM_SESSION_KEY, JSON.stringify(member));
    } catch {
      // Ignore
    }
    setTeamMember(member);
    setShowTeamLogin(false);
    openAdminPanel();
  };

  const handleLogoutAdmin = () => {
    try {
      localStorage.removeItem(TEAM_SESSION_KEY);
    } catch {
      // Ignore
    }
    setTeamMember(null);
    setShowAdminPanel(false);
    if (window.location.hash === '#admin') {
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search
      );
    }
  };

  if (teamMember && showAdminPanel) {
    return (
      <>
        <AdminPanel
          currentMember={teamMember}
          config={config}
          orders={orders}
          salesRecords={salesRecords}
          ordersCloudSynced={ordersCloudSynced}
          configCloudSynced={configCloudSynced}
          syncError={ordersSyncError || configSyncError}
          pushPermission={pushPermission}
          inAppAlert={inAppAlert}
          onEnablePush={handleEnablePush}
          onDismissAlert={() => setInAppAlert(null)}
          onOpenAppSettings={() => setShowAppSettings(true)}
          onBack={handleBackToStore}
          onLogout={handleLogoutAdmin}
        />
        {showAppSettings && (
          <AppSettingsModal
            settings={appSettings}
            pushPermission={pushPermission}
            onUpdateSettings={handleUpdateAppSettings}
            onEnablePush={handleEnablePush}
            onClose={() => setShowAppSettings(false)}
          />
        )}
      </>
    );
  }

  const handleUpdateQuantity = (id: ProductId, nextQty: number) => {
    setQuantities((prev) => ({
      ...prev,
      [id]: Math.max(0, nextQty),
    }));
  };

  const summary = computeOrderSummary(quantities, config);
  const combinedDhoiQty = getCombinedDhoiQty(quantities);

  const openStoreTab = (tab: StorefrontTab, scrollTargetId?: string) => {
    setStoreTab(tab);
    if (tab === 'my_orders') {
      setUnreadCustomerUpdates(0);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (scrollTargetId) {
      setTimeout(() => {
        const el = document.getElementById(scrollTargetId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 40);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Count customer's tracked orders + delivered memos for My Orders tab badge
  const savedIds = loadSavedOrderIds();
  const hiddenCustomerSet = new Set(loadCustomerHiddenOrderIds());
  const normPhone = normalizeIdentifier(activeOrderPhone);
  const normCustPhone = customerUser?.phone
    ? normalizeIdentifier(customerUser.phone)
    : '';
  const matchesCustomerEntry = (entry: {
    orderId: string;
    userId?: string;
    phone: string;
  }) => {
    if (hiddenCustomerSet.has(entry.orderId)) return false;
    if (savedIds.includes(entry.orderId)) return true;
    if (customerUser && entry.userId && entry.userId === customerUser.id)
      return true;
    if (
      normCustPhone.length >= 10 &&
      normalizeIdentifier(entry.phone) === normCustPhone
    ) {
      return true;
    }
    return normPhone.length >= 10 && normalizeIdentifier(entry.phone) === normPhone;
  };
  const customerOrderIdSet = new Set<string>();
  for (const o of orders) {
    if (o.status !== 'cancelled' && matchesCustomerEntry(o)) {
      customerOrderIdSet.add(o.orderId);
    }
  }
  for (const r of salesRecords) {
    if (matchesCustomerEntry(r)) {
      customerOrderIdSet.add(r.orderId);
    }
  }
  const myOrdersCount = customerOrderIdSet.size;

  const sweet =
    config.products.sweet_dhoi || DEFAULT_STORE_CONFIG.products.sweet_dhoi;
  const plain =
    config.products.plain_dhoi || DEFAULT_STORE_CONFIG.products.plain_dhoi;
  const rasmalai =
    config.products.rasmalai || DEFAULT_STORE_CONFIG.products.rasmalai;

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-[#F6F9FC] text-[#132B45]">
      {/* Sticky Top Bar Contract */}
      <header className="sticky top-0 z-30 h-14 sm:h-16 w-full bg-white/95 backdrop-blur-md border-b border-[#D5E0EC]">
        <div className="max-w-6xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Brand logo + wordmark (5 quick taps opens Multi-Admin) */}
          <button
            type="button"
            onClick={handleTitleTap}
            className="inline-flex items-center gap-2 font-display text-sm sm:text-xl font-bold tracking-tight text-[#132B45] min-w-0 shrink text-left select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4B7A]/40 rounded"
          >
            <BrandLogo className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
            <span className="truncate">K9 Dairy Delights</span>
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#4E657E]"
          >
            <button
              type="button"
              onClick={() => openStoreTab('catalog', 'catalog')}
              className={`hover:text-[#132B45] underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                storeTab === 'catalog'
                  ? 'text-[#132B45] font-semibold'
                  : 'hover:underline'
              }`}
            >
              Catalog
            </button>
            <button
              type="button"
              onClick={() => openStoreTab('catalog', 'rates')}
              className="hover:text-[#132B45] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Wholesale Rates
            </button>
            <button
              type="button"
              onClick={() => openStoreTab('catalog', 'checkout')}
              className="hover:text-[#132B45] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Checkout
            </button>
            <button
              type="button"
              onClick={() => openStoreTab('my_orders')}
              className={`hover:text-[#132B45] underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                storeTab === 'my_orders'
                  ? 'text-[#1D4B7A] font-semibold underline'
                  : 'hover:underline'
              }`}
            >
              My Orders{myOrdersCount > 0 ? ` (${myOrdersCount})` : ''}
            </button>
          </nav>

          {/* Zone 3: Quick action(s) */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setShowAppSettings(true)}
              aria-label="App Settings and Theme"
              title="App Settings & Theme"
              className="min-h-[38px] sm:min-h-[40px] w-[38px] sm:w-auto sm:px-3 py-1.5 sm:py-2 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#EAF2FA] text-[#132B45] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Settings className="w-4 h-4 text-[#1D4B7A] shrink-0" />
              <span className="hidden sm:inline">Settings</span>
            </button>

            {customerUser ? (
              <button
                type="button"
                onClick={() => setShowCustomerLogin(true)}
                title="Signed-in Shopkeeper Account"
                className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-[#132B45] text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 max-w-[92px] sm:max-w-[130px]"
              >
                <UserCheck className="w-3.5 h-3.5 text-[#166534] shrink-0" />
                <span className="truncate">{customerUser.shopName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowCustomerLogin(true)}
                className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#EAF2FA] text-[#132B45] text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5 text-[#1D4B7A]" />
                <span>Login</span>
              </button>
            )}

            {/* Shown ONLY when Admin/Staff is already authenticated in this session */}
            {teamMember && (
              <button
                type="button"
                onClick={openAdminPanel}
                className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-[#132B45] text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5 text-[#1D4B7A]" />
                <span>Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openStoreTab('catalog', 'checkout')}
              className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] active:bg-[#153A60] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
            >
              <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">
                {summary.totalCups > 0
                  ? `${summary.totalCups} · ${formatINR(summary.totalAmount)}`
                  : 'Bag'}
              </span>
              <span className="hidden sm:inline">
                {summary.totalCups > 0
                  ? `Order (${summary.totalCups}) · ${formatINR(summary.totalAmount)}`
                  : 'Order Bag'}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-8 pb-24 lg:pb-16 space-y-8 sm:space-y-12">
        {/* Top Storefront Tab Switcher (Wholesale Shop | My Orders) */}
        <div
          role="tablist"
          aria-label="Customer views"
          className="grid grid-cols-2 p-1 bg-[#EAF0F6] rounded-2xl max-w-md"
        >
          <button
            type="button"
            role="tab"
            aria-selected={storeTab === 'catalog'}
            onClick={() => openStoreTab('catalog')}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              storeTab === 'catalog'
                ? 'bg-white text-[#132B45] shadow-sm'
                : 'text-[#4E657E] hover:text-[#132B45]'
            }`}
          >
            <Store className="w-4 h-4 text-[#1D4B7A]" />
            <span>Wholesale Shop</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={storeTab === 'my_orders'}
            onClick={() => openStoreTab('my_orders')}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              storeTab === 'my_orders'
                ? 'bg-white text-[#132B45] shadow-sm'
                : 'text-[#4E657E] hover:text-[#132B45]'
            }`}
          >
            <ClipboardList className="w-4 h-4 text-[#1D4B7A]" />
            <span>
              My Orders{myOrdersCount > 0 ? ` (${myOrdersCount})` : ''}
            </span>
            {unreadCustomerUpdates > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#1D4B7A] text-white text-[10px] leading-none">
                {unreadCustomerUpdates}
              </span>
            )}
          </button>
        </div>

        {/* Live Push Notification In-App Banner */}
        {inAppAlert && (
          <div
            role="status"
            className="rounded-2xl border border-[#E5DAC1] bg-[#FAF5E9] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <BellRing className="w-4 h-4 text-[#1D4B7A] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm">
                <p className="font-bold text-[#132B45]">{inAppAlert.title}</p>
                <p className="text-[#4E657E]">{inAppAlert.body}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              {inAppAlert.target === 'admin_orders' && teamMember ? (
                <button
                  type="button"
                  onClick={() => {
                    setInAppAlert(null);
                    openAdminPanel();
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-[#1D4B7A] text-white text-xs font-semibold cursor-pointer"
                >
                  Open Admin Orders
                </button>
              ) : inAppAlert.target === 'catalog' ? (
                storeTab !== 'catalog' && (
                  <button
                    type="button"
                    onClick={() => {
                      setInAppAlert(null);
                      openStoreTab('catalog');
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-[#1D4B7A] text-white text-xs font-semibold cursor-pointer"
                  >
                    View Notice
                  </button>
                )
              ) : (
                storeTab !== 'my_orders' && (
                  <button
                    type="button"
                    onClick={() => {
                      setInAppAlert(null);
                      openStoreTab('my_orders');
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-[#1D4B7A] text-white text-xs font-semibold cursor-pointer"
                  >
                    View My Orders
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => setInAppAlert(null)}
                aria-label="Dismiss notification"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-[#E5DAC1] bg-white text-[#4E657E] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active Customer Information / Store Announcement Banner */}
        {config.announcement?.enabled && config.announcement.message.trim() && (() => {
          const ann = config.announcement;
          const isClosure = ann.type === 'store_closure';
          const isRateChange = ann.type === 'rate_change';
          return (
            <section
              aria-label="Customer Announcement"
              className={`rounded-2xl border p-4 sm:p-5 space-y-2 ${
                isClosure
                  ? 'border-[#FECACA] bg-[#FEF2F2]'
                  : isRateChange
                  ? 'border-[#E5DAC1] bg-[#FAF5E9]'
                  : 'border-[#D5E0EC] bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {isClosure ? (
                    <AlertTriangle className="w-4 h-4 text-[#991B1B] shrink-0" />
                  ) : (
                    <Megaphone className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                  )}
                  <h2
                    className={`text-sm sm:text-base font-bold ${
                      isClosure ? 'text-[#991B1B]' : 'text-[#132B45]'
                    }`}
                  >
                    {ann.title || 'Customer Notice'}
                  </h2>
                </div>

                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    isClosure
                      ? 'border-[#FECACA] bg-white text-[#991B1B]'
                      : isRateChange
                      ? 'border-[#E5DAC1] bg-white text-[#1D4B7A]'
                      : 'border-[#D5E0EC] bg-[#F6F9FC] text-[#1D4B7A]'
                  }`}
                >
                  {isClosure
                    ? 'Store Closure Notice'
                    : isRateChange
                    ? 'Rate Change Notice'
                    : 'Customer Information'}
                </span>
              </div>

              {ann.durationLabel && (
                <p
                  className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                    isClosure ? 'text-[#991B1B]' : 'text-[#1D4B7A]'
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                  <span>{ann.durationLabel}</span>
                </p>
              )}

              <p className="text-xs sm:text-sm text-[#132B45] leading-relaxed whitespace-pre-line">
                {ann.message}
              </p>

              <p className="text-[11px] text-[#4E657E]">
                Updated {formatShortDateTime(ann.updatedAt)}
                {ann.updatedBy ? ` · ${ann.updatedBy}` : ''}
              </p>
            </section>
          );
        })()}

        {storeTab === 'my_orders' ? (
          <MyOrdersPanel
            config={config}
            activePhone={activeOrderPhone}
            customerUser={customerUser}
            orders={orders}
            salesRecords={salesRecords}
            pushPermission={pushPermission}
            onEnablePush={handleEnablePush}
            onBackToCatalog={() => openStoreTab('catalog')}
            onHiddenOrderChange={() => setHiddenOrderRevision((n) => n + 1)}
          />
        ) : (
          <div className="space-y-12 sm:space-y-16">
            {/* Store Closed Notice */}
            {!config.isStoreOpen && (
              <div
                role="status"
                className="rounded-2xl border border-[#D5E0EC] bg-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <p className="text-sm font-bold text-[#991B1B]">
                    Store Currently Closed
                  </p>
                  <p className="text-xs text-[#4E657E] mt-0.5">
                    New wholesale orders are paused right now. You can still check your existing orders or message us on WhatsApp.
                  </p>
                </div>
                <a
                  href={`https://wa.me/91${config.whatsappNumber
                    .replace(/\D/g, '')
                    .slice(-10)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-[#1D4B7A] underline whitespace-nowrap shrink-0"
                >
                  Message on WhatsApp
                </a>
              </div>
            )}

            {/* Storefront Hero */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center py-2">
                <p className="text-xs sm:text-sm font-medium text-[#4E657E]">
                  Shopkeeper Wholesale Supply
                  <span aria-hidden="true" className="mx-2">
                    ·
                  </span>
                  <span
                    className={
                      config.isStoreOpen ? 'text-[#166534]' : 'text-[#991B1B]'
                    }
                  >
                    {config.isStoreOpen ? 'Open for Orders' : 'Currently Closed'}
                  </span>
                </p>

                <h1 className="mt-3 text-[clamp(2rem,4vw,3.25rem)] leading-[1.1] font-bold text-[#132B45] text-balance">
                  Fresh Cultured Dhoi &amp; Rasmalai for Your Shop
                </h1>

                <p className="mt-4 text-base text-[#4E657E] leading-relaxed max-w-xl">
                  Order chilled wholesale cups directly from K9 Dairy Delights. Automatic bulk savings apply as soon as Sweet Dhoi and Plain Dhoi total 20 or more cups (individual or combined).
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => openStoreTab('catalog', 'catalog')}
                    className="min-h-[48px] px-6 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Select Wholesale Cups</span>
                    <ArrowDown className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => openStoreTab('my_orders')}
                    className="min-h-[48px] px-5 py-3 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#EAF2FA] text-sm font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                  >
                    View My Orders
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="aspect-[16/9] lg:aspect-auto lg:h-full min-h-[220px] rounded-2xl overflow-hidden border border-[#D5E0EC] bg-[#FAF5E9]">
                  {!heroImgError ? (
                    <img
                      src={HERO_IMAGE}
                      alt="K9 Dairy Delights artisanal Sweet Dhoi, Plain Dhoi, and Saffron Rasmalai"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#F6F9FC] to-[#F4E8CF] text-[#4E657E]">
                      <BrandLogo className="w-16 h-16" />
                      <span className="font-display text-lg font-bold text-[#132B45]">
                        K9 Dairy Delights
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Full-Width Wholesale Rate Strip */}
            <section
              id="rates"
              aria-label="Wholesale Pricing Tiers"
              className="scroll-mt-20 grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#FAF5E9] rounded-2xl border border-[#E5DAC1] p-5"
            >
              <div className="sm:pr-4 sm:border-r sm:border-[#E5DAC1]">
                <p className="text-xs text-[#4E657E]">Sweet Dhoi Wholesale</p>
                <p className="mt-1 text-lg font-bold text-[#132B45] tabular-nums">
                  {formatINR(sweet.price)}/{sweet.unit}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-[#1D4B7A] tabular-nums">
                  {formatINR(sweet.bulkPrice)}/{sweet.unit} for {sweet.bulkMinQty}+ Dhoi cups (combined)
                </p>
              </div>

              <div className="sm:px-4 sm:border-r sm:border-[#E5DAC1]">
                <p className="text-xs text-[#4E657E]">Plain Dhoi Wholesale</p>
                <p className="mt-1 text-lg font-bold text-[#132B45] tabular-nums">
                  {formatINR(plain.price)}/{plain.unit}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-[#1D4B7A] tabular-nums">
                  {formatINR(plain.bulkPrice)}/{plain.unit} for {plain.bulkMinQty}+ Dhoi cups (combined)
                </p>
              </div>

              <div className="sm:pl-4">
                <p className="text-xs text-[#4E657E]">Rasmalai Wholesale</p>
                <p className="mt-1 text-lg font-bold text-[#132B45] tabular-nums">
                  {formatINR(rasmalai.price)}/{rasmalai.unit}
                </p>
                <p className="mt-0.5 text-xs text-[#4E657E]">
                  Saffron &amp; pistachio rabri cup
                </p>
              </div>
            </section>

            {/* Wholesale Product Catalog */}
            <section id="catalog" className="scroll-mt-20 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-[#132B45]">
                    Wholesale Catalog
                  </h2>
                  <p className="mt-1 text-sm text-[#4E657E]">
                    Enter cup counts or tap quick batch buttons to build your daily store stock.
                  </p>
                </div>
                {summary.bulkSavings > 0 && (
                  <p className="text-sm font-semibold text-[#166534] tabular-nums">
                    Bulk discount applied: saving {formatINR(summary.bulkSavings)}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {PRODUCT_ORDER.map((id) => {
                  const product = config.products[id];
                  return (
                    <ProductCard
                      key={id}
                      product={product}
                      quantity={quantities[id] || 0}
                      combinedDhoiQty={combinedDhoiQty}
                      isStoreOpen={config.isStoreOpen}
                      onChangeQuantity={(qty) => handleUpdateQuantity(id, qty)}
                    />
                  );
                })}
              </div>
            </section>

            {/* Checkout & Order Confirmation */}
            <CheckoutPanel
              quantities={quantities}
              config={config}
              customerUser={customerUser}
              onCustomerLoggedIn={handleCustomerLoggedIn}
              onCustomerLogout={handleCustomerLogout}
              onResetCart={() => setQuantities(EMPTY_QUANTITIES)}
              onUpdateQuantity={handleUpdateQuantity}
              onOrderActivity={(phone) => setActiveOrderPhone(phone)}
              onViewMyOrders={() => openStoreTab('my_orders')}
            />
          </div>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#D5E0EC] bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#4E657E]">
          <div className="flex items-center gap-2">
            <BrandLogo className="w-7 h-7 shrink-0" />
            <p className="font-semibold text-[#132B45]">
              K9 Dairy Delights · Wholesale Dairy Supply
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setShowAppSettings(true)}
              className="text-[#1D4B7A] hover:underline font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              App Settings &amp; Theme
            </button>
            <a
              href={`https://wa.me/91${config.whatsappNumber
                .replace(/\D/g, '')
                .slice(-10)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#1D4B7A] hover:underline font-semibold"
            >
              WhatsApp: {config.whatsappNumber}
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile Sticky Bottom Bag Bar */}
      {storeTab === 'catalog' && summary.totalCups > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 px-4 bg-white/95 backdrop-blur-md border-t border-[#D5E0EC] flex items-center justify-between gap-3">
          <div className="tabular-nums min-w-0">
            <p className="text-sm font-bold text-[#132B45] truncate">
              {summary.totalCups} {summary.totalCups === 1 ? 'cup' : 'cups'} ·{' '}
              {formatINR(summary.totalAmount)}
            </p>
            {summary.bulkSavings > 0 && (
              <p className="text-[11px] font-medium text-[#166534]">
                Saving {formatINR(summary.bulkSavings)} on bulk tier
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => openStoreTab('catalog', 'checkout')}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
          >
            Checkout
          </button>
        </div>
      )}

      {/* Shopkeeper Customer Login Modal */}
      {showCustomerLogin && (
        <CustomerLoginModal
          currentUser={customerUser}
          initialIdentifier={customerUser?.phone || ''}
          onClose={() => setShowCustomerLogin(false)}
          onLoggedIn={handleCustomerLoggedIn}
          onLogout={handleCustomerLogout}
        />
      )}

      {/* App Settings & Theme Modal */}
      {showAppSettings && (
        <AppSettingsModal
          settings={appSettings}
          pushPermission={pushPermission}
          onUpdateSettings={handleUpdateAppSettings}
          onEnablePush={handleEnablePush}
          onClose={() => setShowAppSettings(false)}
        />
      )}

      {/* Credential-Gated Admin / Staff Portal Modal */}
      {showTeamLogin && (
        <TeamLoginModal
          onClose={() => setShowTeamLogin(false)}
          onAuthenticated={handleTeamAuthenticated}
        />
      )}
    </div>
  );
}
