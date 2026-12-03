import { FormEvent, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Phone,
  Settings,
  Save,
  Lock,
  Shield,
  CalendarClock,
  MessageCircle,
  Users,
  X,
  XCircle,
  Trash2,
  LogOut,
  MapPin,
  QrCode,
  Copy,
  Check,
  Palette,
  SlidersHorizontal,
  BarChart3,
  Download,
  FileText,
  RotateCcw,
  Printer,
  Megaphone,
  AlertTriangle,
  EyeOff,
  Minus,
  Plus,
  Pencil,
} from 'lucide-react';
import {
  AdminRole,
  AnnouncementType,
  AppThemeId,
  DairyOrder,
  PRODUCT_ORDER,
  ProductId,
  SalesRecord,
  StoreAnnouncement,
  StoreConfig,
  TeamMember,
  WholesaleUser,
} from '../types';
import { APP_THEMES } from '../lib/appSettings';
import { downloadDeliveryMemo, printDeliveryMemo } from '../lib/memo';
import {
  downloadSalesCsv,
  getCurrentWeekKey,
  getLastWeekKey,
  groupSalesByWeek,
  summarizeSalesRecords,
} from '../lib/sales';
import {
  cancelOrderInFirestore,
  deleteOrderFromFirestore,
  deleteSalesRecordFromFirestore,
  loadCachedTeamMembers,
  loadCachedWholesaleUsers,
  markOrderCashCollected,
  normalizeIdentifier,
  removeTeamMember,
  removeWholesaleUser,
  resetSalesRecordsInFirestore,
  respondToOrderInFirestore,
  saveStoreConfigToFirestore,
  subscribeTeamMembers,
  subscribeWholesaleUsers,
  triggerAnnouncementPushNotify,
  updateOrderItemsInFirestore,
  updateOrderStatusInFirestore,
  updateProductStockInFirestore,
  upsertTeamMember,
  upsertWholesaleUser,
} from '../lib/firebase';
import {
  InAppNotification,
  PushPermissionState,
  sendTestSystemNotification,
} from '../lib/notifications';
import {
  DELIVERY_TIME_SLOTS,
  buildAdminScheduleWhatsAppUrl,
  buildUpiPaymentUri,
  formatINR,
  formatShortDateTime,
  getCombinedDhoiQty,
  getDeliveryDateOptions,
  getEffectiveUnitPrice,
} from '../lib/pricing';
import { BrandLogo } from './BrandLogo';

interface AdminPanelProps {
  currentMember: TeamMember;
  config: StoreConfig;
  orders: DairyOrder[];
  salesRecords: SalesRecord[];
  ordersCloudSynced: boolean;
  configCloudSynced: boolean;
  syncError: string | null;
  pushPermission: PushPermissionState;
  inAppAlert: InAppNotification | null;
  onEnablePush: () => void;
  onDismissAlert: () => void;
  onOpenAppSettings: () => void;
  onBack: () => void;
  onLogout: () => void;
}

type AdminTab =
  | 'orders'
  | 'sales'
  | 'stock'
  | 'customers'
  | 'upi_qr'
  | 'notice'
  | 'team'
  | 'settings';
type OrderFilter =
  | 'all'
  | 'pending'
  | 'confirmed'
  | 'cod_pending'
  | 'cash_collected'
  | 'cancelled';

interface CalendarDateOption {
  iso: string;
  shortLabel: string;
  dropdownLabel: string;
}

function getClosureCalendarOptions(days = 30): CalendarDateOption[] {
  const list: CalendarDateOption[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let i = 0; i < days; i += 1) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const iso = `${yyyy}-${mm}-${dd}`;
    const shortLabel = new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
    const weekday = new Intl.DateTimeFormat('en-IN', {
      weekday: 'short',
    }).format(d);
    const dayTag = i === 0 ? 'Today · ' : i === 1 ? 'Tomorrow · ' : '';
    list.push({
      iso,
      shortLabel,
      dropdownLabel: `${dayTag}${weekday}, ${shortLabel}`,
    });
  }
  return list;
}

function formatClosureDurationLabel(
  fromIso: string,
  toIso: string,
  options: CalendarDateOption[]
): string {
  const fromOpt = options.find((o) => o.iso === fromIso);
  const toOpt = options.find((o) => o.iso === toIso);
  if (!fromOpt) return '';
  if (!toOpt || fromIso >= toIso) {
    return `Closed on ${fromOpt.shortLabel} (1 day)`;
  }
  const startMs = Date.parse(`${fromIso}T00:00:00`);
  const endMs = Date.parse(`${toIso}T00:00:00`);
  const diffDays =
    Number.isFinite(startMs) && Number.isFinite(endMs)
      ? Math.max(1, Math.round((endMs - startMs) / 86400000) + 1)
      : 1;
  return `Closed: ${fromOpt.shortLabel} – ${toOpt.shortLabel} (${diffDays} days)`;
}

export function AdminPanel({
  currentMember,
  config,
  orders,
  salesRecords,
  ordersCloudSynced,
  configCloudSynced,
  syncError,
  pushPermission,
  inAppAlert,
  onEnablePush,
  onDismissAlert,
  onOpenAppSettings,
  onBack,
  onLogout,
}: AdminPanelProps) {
  const role: AdminRole = currentMember.role;
  const isOwner = role === 'owner';

  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [selectedWeekKey, setSelectedWeekKey] = useState<string>(() =>
    getCurrentWeekKey()
  );
  const [downloadingMemoId, setDownloadingMemoId] = useState<string | null>(
    null
  );
  const [confirmResetSales, setConfirmResetSales] = useState(false);
  const [resettingSales, setResettingSales] = useState(false);
  const [confirmDeleteSaleId, setConfirmDeleteSaleId] = useState<string | null>(
    null
  );
  const [deletingSaleId, setDeletingSaleId] = useState<string | null>(null);
  const [salesActionFeedback, setSalesActionFeedback] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);

  // Order action state
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [orderActionError, setOrderActionError] = useState<string | null>(null);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(
    null
  );
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(
    null
  );
  const [editingItemsOrderId, setEditingItemsOrderId] = useState<string | null>(
    null
  );
  const [orderItemDrafts, setOrderItemDrafts] = useState<
    Partial<Record<ProductId, number>>
  >({});
  const [orderItemEditError, setOrderItemEditError] = useState<string | null>(
    null
  );

  // Staff Show UPI QR state
  const [qrAmount, setQrAmount] = useState<string>('');
  const [qrOrderContext, setQrOrderContext] = useState<DairyOrder | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);

  // Per-order schedule selection state
  const dateOptions = getDeliveryDateOptions();
  const [selectedDates, setSelectedDates] = useState<Record<string, string>>({});
  const [selectedTimes, setSelectedTimes] = useState<Record<string, string>>({});

  // Team (Admins & Staff) state
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() =>
    loadCachedTeamMembers()
  );
  const [memberName, setMemberName] = useState('');
  const [memberIdentifier, setMemberIdentifier] = useState('');
  const [memberRole, setMemberRole] = useState<AdminRole>('staff');
  const [memberPin, setMemberPin] = useState('');
  const [teamNotice, setTeamNotice] = useState<string | null>(null);

  // Customers (Wholesale Shopkeepers) state
  const [customers, setCustomers] = useState<WholesaleUser[]>(() =>
    loadCachedWholesaleUsers()
  );
  const [custShopName, setCustShopName] = useState('');
  const [custOwnerName, setCustOwnerName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [customerNotice, setCustomerNotice] = useState<string | null>(null);

  // Quick Stock state
  const [stockDraft, setStockDraft] = useState<Record<ProductId, number>>({
    sweet_dhoi: config.products.sweet_dhoi.stock,
    plain_dhoi: config.products.plain_dhoi.stock,
    rasmalai: config.products.rasmalai.stock,
  });
  const [savingStock, setSavingStock] = useState(false);
  const [stockFeedback, setStockFeedback] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);

  // Customer Notice & Broadcast state
  const closureCalendarOptions = getClosureCalendarOptions(30);
  const [noticeType, setNoticeType] = useState<AnnouncementType>(
    () => config.announcement?.type || 'rate_change'
  );
  const [noticeTitle, setNoticeTitle] = useState<string>(
    () => config.announcement?.title || ''
  );
  const [closureFromDate, setClosureFromDate] = useState<string>(
    () => closureCalendarOptions[0]?.iso || ''
  );
  const [closureToDate, setClosureToDate] = useState<string>(
    () => closureCalendarOptions[1]?.iso || closureCalendarOptions[0]?.iso || ''
  );
  const [noticeDuration, setNoticeDuration] = useState<string>(
    () => config.announcement?.durationLabel || ''
  );
  const [noticeMessage, setNoticeMessage] = useState<string>(
    () => config.announcement?.message || ''
  );
  const [sendPushWithNotice, setSendPushWithNotice] = useState<boolean>(true);
  const [savingNotice, setSavingNotice] = useState<boolean>(false);
  const [noticeFeedback, setNoticeFeedback] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const lastSyncedNoticeAtRef = useRef<string | undefined>(
    config.announcement?.updatedAt
  );

  // Settings form state
  const [draftConfig, setDraftConfig] = useState<StoreConfig>(config);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);

  useEffect(() => {
    setDraftConfig(config);
    setStockDraft({
      sweet_dhoi: config.products.sweet_dhoi.stock,
      plain_dhoi: config.products.plain_dhoi.stock,
      rasmalai: config.products.rasmalai.stock,
    });
    if (
      config.announcement &&
      config.announcement.updatedAt !== lastSyncedNoticeAtRef.current
    ) {
      lastSyncedNoticeAtRef.current = config.announcement.updatedAt;
      setNoticeType(config.announcement.type);
      setNoticeTitle(config.announcement.title);
      setNoticeDuration(config.announcement.durationLabel || '');
      setNoticeMessage(config.announcement.message);
    }
  }, [config]);

  useEffect(() => {
    const unsubTeam = subscribeTeamMembers((list) => setTeamMembers(list));
    const unsubCustomers = subscribeWholesaleUsers((list) => setCustomers(list));
    return () => {
      unsubTeam();
      unsubCustomers();
    };
  }, []);

  const handleOpenOrderQr = (order: DairyOrder) => {
    setQrOrderContext(order);
    setQrAmount(String(order.totalAmount));
    setActiveTab('upi_qr');
  };

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(config.upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleConfirmSchedule = async (order: DairyOrder) => {
    const chosenDate =
      selectedDates[order.orderId] ||
      order.scheduledDeliveryDate ||
      dateOptions[0]?.value ||
      'Today';
    const chosenTime =
      selectedTimes[order.orderId] ||
      order.scheduledDeliveryTime ||
      DELIVERY_TIME_SLOTS[0];

    setBusyOrderId(order.orderId);
    setOrderActionError(null);
    try {
      const res = await respondToOrderInFirestore(
        order.orderId,
        {
          scheduledDeliveryDate: chosenDate,
          scheduledDeliveryTime: chosenTime,
          respondedBy: `${currentMember.name} (${isOwner ? 'Admin' : 'Staff'})`,
        },
        order.docId
      );
      if (!res.cloudSaved && res.error) {
        setOrderActionError(res.error);
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMarkCashCollected = async (order: DairyOrder) => {
    setBusyOrderId(order.orderId);
    setOrderActionError(null);
    try {
      const res = await markOrderCashCollected(
        order.orderId,
        `${currentMember.name} (${isOwner ? 'Owner' : 'Staff'})`,
        role,
        order
      );
      if (!res.cloudSaved && res.error) {
        setOrderActionError(res.error);
        return;
      }
      if (qrOrderContext?.orderId === order.orderId) {
        setQrOrderContext(null);
        setQrAmount('');
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMarkDelivered = async (order: DairyOrder) => {
    setBusyOrderId(order.orderId);
    setOrderActionError(null);
    try {
      const res = await updateOrderStatusInFirestore(
        order.orderId,
        'delivered',
        order
      );
      if (!res.cloudSaved && res.error) {
        setOrderActionError(res.error);
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCancelOrder = async (order: DairyOrder) => {
    setBusyOrderId(order.orderId);
    setOrderActionError(null);
    try {
      const res = await cancelOrderInFirestore(
        order.orderId,
        `${currentMember.name} (${isOwner ? 'Admin' : 'Staff'})`,
        order.docId
      );
      if (!res.cloudSaved && res.error) {
        setOrderActionError(res.error);
      }
    } finally {
      setBusyOrderId(null);
      setConfirmCancelOrderId(null);
    }
  };

  const handleDeleteOrder = async (order: DairyOrder) => {
    setBusyOrderId(order.orderId);
    setOrderActionError(null);
    try {
      const res = await deleteOrderFromFirestore(order.orderId, order.docId);
      if (!res.cloudDeleted && res.error) {
        setOrderActionError(res.error);
        return;
      }
      if (qrOrderContext?.orderId === order.orderId) {
        setQrOrderContext(null);
        setQrAmount('');
      }
    } finally {
      setBusyOrderId(null);
      setConfirmDeleteOrderId(null);
    }
  };

  const handleStartEditOrderItems = (order: DairyOrder) => {
    const drafts: Partial<Record<ProductId, number>> = {};
    for (const item of order.items) {
      drafts[item.productId] = item.quantity;
    }
    setOrderItemDrafts(drafts);
    setOrderItemEditError(null);
    setEditingItemsOrderId(order.orderId);
  };

  const handleCancelEditOrderItems = () => {
    setEditingItemsOrderId(null);
    setOrderItemDrafts({});
    setOrderItemEditError(null);
  };

  const handleSaveOrderItems = async (order: DairyOrder) => {
    const nextItems: DairyOrder['items'] = [];
    const combinedDhoiDraftQty = getCombinedDhoiQty(orderItemDrafts);
    for (const id of PRODUCT_ORDER) {
      const qtyVal = orderItemDrafts[id];
      if (qtyVal === undefined) continue;
      const cleanQty = Math.max(0, Math.floor(Number(qtyVal) || 0));
      if (cleanQty <= 0) continue;

      const existingItem = order.items.find((i) => i.productId === id);
      const catalogProduct = config.products[id];
      const baseRegular =
        existingItem?.regularUnitPrice || catalogProduct.price;
      const pricingProduct = {
        ...catalogProduct,
        price: baseRegular,
      };
      const { unitPrice, bulkApplied } = getEffectiveUnitPrice(
        pricingProduct,
        cleanQty,
        combinedDhoiDraftQty
      );

      nextItems.push({
        productId: id,
        name: existingItem?.name || catalogProduct.name,
        quantity: cleanQty,
        ...(existingItem
          ? {
              originalQuantity:
                existingItem.originalQuantity ?? existingItem.quantity,
            }
          : {}),
        unitPrice,
        regularUnitPrice: baseRegular,
        lineTotal: cleanQty * unitPrice,
        bulkApplied,
      });
    }

    if (nextItems.length === 0) {
      setOrderItemEditError(
        'Keep at least 1 cup in the order, or use Cancel Order below.'
      );
      return;
    }

    setBusyOrderId(order.orderId);
    setOrderActionError(null);
    setOrderItemEditError(null);
    try {
      const res = await updateOrderItemsInFirestore(
        order.orderId,
        nextItems,
        `${currentMember.name} (${isOwner ? 'Admin' : 'Staff'})`,
        order.docId
      );
      if (!res.cloudSaved && res.error) {
        setOrderItemEditError(res.error);
        return;
      }
      setEditingItemsOrderId(null);
      setOrderItemDrafts({});
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleAddTeamMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setTeamNotice(null);

    const cleanId = normalizeIdentifier(memberIdentifier);
    if (!cleanId || memberName.trim().length < 2 || memberPin.trim().length < 4) {
      setTeamNotice('Enter Name, Phone/Email, and a 4–6 digit PIN.');
      return;
    }

    const newMember: TeamMember = {
      id: `tm-${Date.now()}`,
      name: memberName.trim(),
      identifier: memberIdentifier.trim(),
      role: memberRole,
      pin: memberPin.trim(),
      active: true,
      createdAt: new Date().toISOString(),
    };

    await upsertTeamMember(newMember);
    setMemberName('');
    setMemberIdentifier('');
    setMemberPin('');
    setTeamNotice(
      `Added ${newMember.name} as ${
        newMember.role === 'owner' ? 'Admin (Owner)' : 'Staff (Delivery)'
      }.`
    );
  };

  const handleToggleTeamActive = async (member: TeamMember) => {
    if (!isOwner) return;
    const activeOwners = teamMembers.filter(
      (m) => m.role === 'owner' && m.active
    );
    if (member.role === 'owner' && member.active && activeOwners.length <= 1) {
      setTeamNotice('Keep at least 1 active Owner/Admin account.');
      return;
    }
    await upsertTeamMember({ ...member, active: !member.active });
  };

  const handleDeleteTeamMember = async (member: TeamMember) => {
    if (!isOwner) return;
    const activeOwners = teamMembers.filter(
      (m) => m.role === 'owner' && m.active
    );
    if (member.role === 'owner' && member.active && activeOwners.length <= 1) {
      setTeamNotice('Cannot remove the last active Owner/Admin account.');
      return;
    }
    await removeTeamMember(member.id);
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSavingSettings(true);
    setSettingsFeedback(null);

    const result = await saveStoreConfigToFirestore(draftConfig);
    setSavingSettings(false);
    setSettingsFeedback(
      result.cloudSaved
        ? { text: 'Store settings synced to Firestore.', isError: false }
        : {
            text: result.error || 'Unable to sync store settings to Firestore.',
            isError: true,
          }
    );
  };

  const updateClosureDateRange = (nextFrom: string, nextTo: string) => {
    const safeTo = nextTo < nextFrom ? nextFrom : nextTo;
    setClosureFromDate(nextFrom);
    setClosureToDate(safeTo);
    setNoticeDuration(
      formatClosureDurationLabel(nextFrom, safeTo, closureCalendarOptions)
    );
  };

  const applyNoticeTemplate = (templateType: AnnouncementType) => {
    setNoticeType(templateType);
    setNoticeFeedback(null);
    if (templateType === 'rate_change') {
      setNoticeTitle('Item Rate Thlak Danglam Hriattirna');
      setNoticeDuration('Hman tan hun: ... (Entir nan: 1 Dec 2026)');
      setNoticeMessage(
        'Customer zahawm tak te u, bungrua siamna man san avangin Sweet Dhoi / Plain Dhoi / Rasmalai rate thlak danglam a ni dawn tih kan rawn hriattir lawk che u a ni.'
      );
    } else if (templateType === 'store_closure') {
      const startIso = closureCalendarOptions[0]?.iso || '';
      const endIso = closureCalendarOptions[1]?.iso || startIso;
      setNoticeTitle('Store Khar Hriattirna');
      setClosureFromDate(startIso);
      setClosureToDate(endIso);
      setNoticeDuration(
        formatClosureDurationLabel(startIso, endIso, closureCalendarOptions)
      );
      setNoticeMessage(
        'Customer zahawm tak te u, harsatna eng emaw avangin kan dawr khar rih a ngai dawn a. Khawngaihin a chung hun chhung tarlan chhung hian min lo nghak hram dawn nia.'
      );
    } else {
      setNoticeTitle('Customer Hriattirna');
      setNoticeDuration('');
      setNoticeMessage('');
    }
  };

  const handlePublishNotice = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setNoticeFeedback(null);

    const cleanTitle = noticeTitle.trim();
    const cleanMessage = noticeMessage.trim();
    const cleanDuration = noticeDuration.trim();

    if (!cleanTitle || !cleanMessage) {
      setNoticeFeedback({
        text: 'Please enter both a Headline and Announcement Message.',
        isError: true,
      });
      return;
    }

    setSavingNotice(true);
    const now = new Date().toISOString();
    const nextAnnouncement: StoreAnnouncement = {
      enabled: true,
      type: noticeType,
      title: cleanTitle,
      message: cleanMessage,
      ...(cleanDuration ? { durationLabel: cleanDuration } : {}),
      updatedAt: now,
      updatedBy: currentMember.name,
    };

    lastSyncedNoticeAtRef.current = now;
    const result = await saveStoreConfigToFirestore({
      ...config,
      announcement: nextAnnouncement,
    });

    if (!result.cloudSaved) {
      setSavingNotice(false);
      setNoticeFeedback({
        text: result.error || 'Unable to publish customer notice.',
        isError: true,
      });
      return;
    }

    let pushNote = '';
    if (sendPushWithNotice) {
      const pushBody = cleanDuration
        ? `${cleanDuration} — ${cleanMessage}`
        : cleanMessage;
      const pushRes = await triggerAnnouncementPushNotify({
        title: `K9 Dairy · ${cleanTitle}`,
        body: pushBody,
        updatedAt: now,
      });
      if (pushRes.ok && typeof pushRes.sent === 'number') {
        pushNote = ` Push alert sent to ${pushRes.sent} subscribed device(s).`;
      }
    }

    setSavingNotice(false);
    setNoticeFeedback({
      text: `Customer notice published live on storefront.${pushNote}`,
      isError: false,
    });
  };

  const handleHideNotice = async () => {
    if (!isOwner) return;
    setSavingNotice(true);
    setNoticeFeedback(null);
    const now = new Date().toISOString();
    const existing = config.announcement;
    const hiddenAnnouncement: StoreAnnouncement = {
      enabled: false,
      type: existing?.type || noticeType,
      title: existing?.title || noticeTitle.trim(),
      message: existing?.message || noticeMessage.trim(),
      ...(existing?.durationLabel ? { durationLabel: existing.durationLabel } : {}),
      updatedAt: now,
      updatedBy: currentMember.name,
    };
    lastSyncedNoticeAtRef.current = now;
    const result = await saveStoreConfigToFirestore({
      ...config,
      announcement: hiddenAnnouncement,
    });
    setSavingNotice(false);
    setNoticeFeedback(
      result.cloudSaved
        ? { text: 'Customer notice turned off (hidden from storefront).', isError: false }
        : {
            text: result.error || 'Unable to hide customer notice.',
            isError: true,
          }
    );
  };

  const handleSaveStock = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSavingStock(true);
    setStockFeedback(null);

    const res = await updateProductStockInFirestore(stockDraft);
    setSavingStock(false);
    setStockFeedback(
      res.cloudSaved
        ? { text: 'Live item stock updated in Firestore.', isError: false }
        : {
            text: res.error || 'Unable to update stock in Firestore.',
            isError: true,
          }
    );
  };

  const handleAddCustomer = async (e: FormEvent) => {
    e.preventDefault();
    setCustomerNotice(null);
    const cleanPhone = custPhone.replace(/\D/g, '').slice(-10);
    if (custShopName.trim().length < 2 || cleanPhone.length < 10) {
      setCustomerNotice('Enter Shop Name and valid 10-digit Phone Number.');
      return;
    }

    const now = new Date().toISOString();
    const record: WholesaleUser = {
      id: `shop-${cleanPhone}`,
      shopName: custShopName.trim(),
      ownerName: custOwnerName.trim(),
      phone: cleanPhone,
      ...(custEmail.trim()
        ? { email: normalizeIdentifier(custEmail) }
        : {}),
      address: custAddress.trim() || 'Aizawl',
      status: 'approved',
      createdAt: now,
      approvedAt: now,
      approvedBy: currentMember.name,
    };

    await upsertWholesaleUser(record);
    setCustShopName('');
    setCustOwnerName('');
    setCustPhone('');
    setCustEmail('');
    setCustAddress('');
    setCustomerNotice(`Saved ${record.shopName} (${record.phone}) to Customers.`);
  };

  const handleToggleCustomerBlock = async (user: WholesaleUser) => {
    await upsertWholesaleUser({
      ...user,
      status: user.status === 'blocked' ? 'approved' : 'blocked',
    });
  };

  const handleDeleteCustomer = async (userId: string) => {
    await removeWholesaleUser(userId);
  };

  const updateProductField = (
    id: ProductId,
    field: 'price' | 'bulkPrice' | 'bulkMinQty' | 'stock',
    rawValue: string
  ) => {
    const num = Math.max(0, Number(rawValue) || 0);
    setDraftConfig((prev) => ({
      ...prev,
      products: {
        ...prev.products,
        [id]: {
          ...prev.products[id],
          [field]: num,
        },
      },
    }));
  };

  const filteredOrders = orders.filter((o) => {
    if (filter === 'pending') return o.status === 'pending';
    if (filter === 'confirmed') return o.status === 'confirmed';
    if (filter === 'cod_pending')
      return !o.cashCollected && o.status !== 'cancelled';
    if (filter === 'cash_collected') return o.cashCollected;
    if (filter === 'cancelled') return o.status === 'cancelled';
    return true;
  });

  const activeOrders = orders.filter((o) => o.status !== 'cancelled');
  const totalRevenue = activeOrders.reduce(
    (sum, o) => sum + (o.totalAmount || 0),
    0
  );
  const pendingCollectionAmount = activeOrders
    .filter((o) => !o.cashCollected)
    .reduce((sum, o) => sum + (o.totalAmount || 0), 0);

  const numericQrAmount = Math.max(0, Number(qrAmount) || 0);
  const staffUpiQrUri = buildUpiPaymentUri(
    config.upiId,
    numericQrAmount,
    qrOrderContext
      ? `K9 Order #${qrOrderContext.orderId}`
      : 'K9 Dairy Delights Wholesale',
    config.upiName || 'K9 Dairy Delights'
  );

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-[#F6F9FC] text-[#132B45]">
      {/* Operations Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#D5E0EC] w-full">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Storefront"
                className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-xs font-semibold text-[#132B45] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4 text-[#1D4B7A]" />
                <span>Back</span>
              </button>

              <BrandLogo className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-base sm:text-xl font-bold text-[#132B45] truncate">
                    K9 Dairy Operations
                  </h1>

                  <span
                    role="status"
                    title={
                      syncError ||
                      (ordersCloudSynced && configCloudSynced
                        ? 'Connected to Firestore real-time sync'
                        : 'Connecting to Firestore')
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold max-w-full break-words ${
                      syncError
                        ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                        : ordersCloudSynced && configCloudSynced
                        ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#166534]'
                        : 'border-[#D5E0EC] bg-[#F6F9FC] text-[#4E657E]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        syncError
                          ? 'bg-[#DC2626]'
                          : ordersCloudSynced && configCloudSynced
                          ? 'bg-[#16A34A]'
                          : 'bg-[#64748B]'
                      }`}
                    />
                    <span className="break-all sm:break-words">
                      {syncError
                        ? syncError
                        : ordersCloudSynced && configCloudSynced
                        ? 'Cloud Sync: Connected'
                        : 'Cloud Sync: Connecting...'}
                    </span>
                  </span>
                </div>

                <p className="text-[11px] sm:text-xs text-[#4E657E] truncate">
                  {currentMember.name} ·{' '}
                  {isOwner ? 'Admin (Owner)' : 'Delivery Staff'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] text-xs font-semibold text-[#4E657E] hover:text-[#991B1B] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Log Out</span>
              <span className="xs:hidden">Exit</span>
            </button>
          </div>

          <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 p-1 bg-[#EAF0F6] rounded-xl w-full">
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTab === 'orders'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Orders ({orders.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sales')}
              className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTab === 'sales'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Sales ({salesRecords.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('stock')}
              className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTab === 'stock'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              <Boxes className="w-3.5 h-3.5 shrink-0" />
              <span>Stock</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('customers')}
              className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTab === 'customers'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Shops ({customers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('upi_qr')}
              className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTab === 'upi_qr'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span>UPI QR</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('notice')}
              className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTab === 'notice'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              <Megaphone className="w-3.5 h-3.5 shrink-0" />
              <span>Notice</span>
              {config.announcement?.enabled && (
                <span
                  aria-label="Active notice"
                  className="w-1.5 h-1.5 rounded-full bg-[#16A34A] shrink-0"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('team')}
              className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTab === 'team'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>Team</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTab === 'settings'
                  ? 'bg-white text-[#132B45] shadow-sm'
                  : 'text-[#4E657E] hover:text-[#132B45]'
              }`}
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        {/* Live New-Order Push Banner */}
        {inAppAlert && inAppAlert.target === 'admin_orders' && (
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
              {activeTab !== 'orders' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('orders');
                    onDismissAlert();
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-[#1D4B7A] text-white text-xs font-semibold cursor-pointer"
                >
                  View Orders
                </button>
              )}
              <button
                type="button"
                onClick={onDismissAlert}
                aria-label="Dismiss notification"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-[#E5DAC1] bg-white text-[#4E657E] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: LIVE ORDERS */}
        {activeTab === 'orders' && (
          <div className="space-y-5">
            {orderActionError && (
              <p
                role="alert"
                className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3 break-words"
              >
                {orderActionError}
              </p>
            )}

            {pushPermission !== 'unsupported' && (
              <div className="rounded-2xl border border-[#D5E0EC] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs text-[#132B45]">
                  {pushPermission === 'granted' ? (
                    <BellRing className="w-4 h-4 text-[#166534] shrink-0" />
                  ) : (
                    <Bell className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                  )}
                  <span>
                    {pushPermission === 'granted'
                      ? 'Push alerts active for Admin & Staff — new wholesale orders trigger instant alerts.'
                      : pushPermission === 'denied'
                      ? 'Browser notifications are blocked. Live alerts still show inside this panel.'
                      : 'Enable push notifications to alert Admin & Staff immediately when a new order arrives.'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {pushPermission === 'default' && (
                    <button
                      type="button"
                      onClick={onEnablePush}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Enable Push Alerts
                    </button>
                  )}
                  {pushPermission === 'granted' && (
                    <button
                      type="button"
                      onClick={() => {
                        sendTestSystemNotification().catch(() => {});
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#166534] text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Test Alert
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <div className="bg-white rounded-2xl border border-[#D5E0EC] p-3 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-[#4E657E] truncate">
                  Active Orders
                </p>
                <p className="mt-1 text-base sm:text-2xl font-bold text-[#132B45] tabular-nums truncate">
                  {activeOrders.length}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-[#D5E0EC] p-3 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-[#4E657E] truncate">
                  Active Volume
                </p>
                <p className="mt-1 text-base sm:text-2xl font-bold text-[#132B45] tabular-nums truncate">
                  {formatINR(totalRevenue)}
                </p>
              </div>
              <div className="bg-[#FAF5E9] rounded-2xl border border-[#E5DAC1] p-3 sm:p-4 min-w-0">
                <p className="text-[11px] sm:text-xs text-[#4E657E] truncate">
                  Pending Cash
                </p>
                <p className="mt-1 text-base sm:text-2xl font-bold text-[#1D4B7A] tabular-nums truncate">
                  {formatINR(pendingCollectionAmount)}
                </p>
              </div>
            </div>

            {activeOrders.length > 0 && (() => {
              const packTotals: Record<ProductId, number> = {
                sweet_dhoi: 0,
                plain_dhoi: 0,
                rasmalai: 0,
              };
              let totalActiveCups = 0;
              for (const o of activeOrders) {
                totalActiveCups += o.totalCups || 0;
                for (const item of o.items || []) {
                  if (packTotals[item.productId] !== undefined) {
                    packTotals[item.productId] += item.quantity || 0;
                  }
                }
              }
              return (
                <div className="bg-white rounded-2xl border border-[#D5E0EC] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                  <span className="text-xs font-bold text-[#132B45]">
                    Total Cups to Pack ({totalActiveCups} cups):
                  </span>
                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                    {PRODUCT_ORDER.map((pid) => (
                      <span
                        key={pid}
                        className="px-2.5 py-1 rounded-lg bg-[#FAF5E9] border border-[#E5DAC1] text-xs font-semibold text-[#132B45]"
                      >
                        {config.products[pid].name}:{' '}
                        <strong className="text-[#1D4B7A]">
                          {packTotals[pid]}
                        </strong>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EAF0F6] rounded-xl">
              {(
                [
                  ['all', 'All'],
                  ['pending', 'Pending'],
                  ['confirmed', 'Confirmed'],
                  ['cod_pending', 'Payment Pending'],
                  ['cash_collected', 'Paid / Collected'],
                  ['cancelled', 'Cancelled'],
                ] as [OrderFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    filter === key
                      ? 'bg-white text-[#132B45] shadow-sm'
                      : 'text-[#4E657E] hover:text-[#132B45]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#D5E0EC] p-10 text-center">
                <p className="text-sm font-medium text-[#132B45]">
                  No orders in this filter
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredOrders.map((order) => {
                  const currentDateVal =
                    selectedDates[order.orderId] ||
                    order.scheduledDeliveryDate ||
                    dateOptions[0]?.value ||
                    'Today';
                  const currentTimeVal =
                    selectedTimes[order.orderId] ||
                    order.scheduledDeliveryTime ||
                    DELIVERY_TIME_SLOTS[0];
                  const isCancelled = order.status === 'cancelled';

                  return (
                    <article
                      key={order.orderId}
                      className="bg-white rounded-2xl border border-[#D5E0EC] p-4 sm:p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4E657E] tabular-nums">
                            <span className="font-mono font-semibold text-[#132B45]">
                              #{order.orderId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatShortDateTime(order.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-semibold capitalize ${
                                isCancelled
                                  ? 'text-[#991B1B]'
                                  : order.status === 'delivered'
                                  ? 'text-[#166534]'
                                  : 'text-[#1D4B7A]'
                              }`}
                            >
                              {order.status}
                            </span>
                          </div>
                          <h3 className="mt-1 text-base font-bold text-[#132B45]">
                            {order.customerName}
                          </h3>
                        </div>

                        <div className="text-right tabular-nums">
                          <p className="text-lg font-bold text-[#132B45]">
                            {formatINR(order.totalAmount)}
                          </p>
                          <p className="text-xs text-[#4E657E]">
                            {order.totalCups} cups
                          </p>
                        </div>
                      </div>

                      <div className="text-xs text-[#4E657E] flex flex-wrap items-center gap-x-4 gap-y-1">
                        {order.ownerName && <span>Owner: {order.ownerName}</span>}
                        <a
                          href={`tel:${order.phone}`}
                          className="inline-flex items-center gap-1 font-mono text-[#132B45] hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5 text-[#1D4B7A]" />
                          {order.phone}
                        </a>
                        <span>Veng: {order.deliveryAddress}</span>
                        {order.locationUrl && (
                          <a
                            href={order.locationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#1D4B7A] underline"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            View Map Location
                          </a>
                        )}
                      </div>

                      {/* Structured & Editable Order Item List */}
                      {(() => {
                        const isEditingItems =
                          editingItemsOrderId === order.orderId;
                        const canEditItems =
                          !isCancelled && order.status !== 'delivered';

                        const combinedDhoiDraftQty = isEditingItems
                          ? getCombinedDhoiQty(orderItemDrafts)
                          : 0;
                        const draftRows = isEditingItems
                          ? PRODUCT_ORDER.filter(
                              (pid) => orderItemDrafts[pid] !== undefined
                            ).map((pid) => {
                              const existingItem = order.items.find(
                                (i) => i.productId === pid
                              );
                              const catalogProduct = config.products[pid];
                              const baseRegular =
                                existingItem?.regularUnitPrice ||
                                catalogProduct.price;
                              const qty = Math.max(
                                0,
                                Math.floor(Number(orderItemDrafts[pid]) || 0)
                              );
                              const { unitPrice, bulkApplied } =
                                getEffectiveUnitPrice(
                                  { ...catalogProduct, price: baseRegular },
                                  qty,
                                  combinedDhoiDraftQty
                                );
                              return {
                                productId: pid,
                                name: existingItem?.name || catalogProduct.name,
                                quantity: qty,
                                originalQuantity:
                                  existingItem?.originalQuantity ??
                                  existingItem?.quantity,
                                unitPrice,
                                regularUnitPrice: baseRegular,
                                lineTotal: qty * unitPrice,
                                bulkApplied,
                                storeStock: catalogProduct.stock,
                              };
                            })
                          : [];

                        const unaddedProductIds = isEditingItems
                          ? PRODUCT_ORDER.filter(
                              (pid) => orderItemDrafts[pid] === undefined
                            )
                          : [];

                        const previewTotalCups = isEditingItems
                          ? draftRows.reduce((sum, r) => sum + r.quantity, 0)
                          : order.totalCups;
                        const previewRegularTotal = isEditingItems
                          ? draftRows.reduce(
                              (sum, r) => sum + r.quantity * r.regularUnitPrice,
                              0
                            )
                          : order.subtotalRegular;
                        const previewTotalAmount = isEditingItems
                          ? draftRows.reduce((sum, r) => sum + r.lineTotal, 0)
                          : order.totalAmount;
                        const previewBulkSavings = isEditingItems
                          ? Math.max(
                              0,
                              previewRegularTotal - previewTotalAmount
                            )
                          : order.bulkSavings;

                        return (
                          <div className="rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] overflow-hidden tabular-nums">
                            <div className="px-3.5 py-2 bg-[#EAF0F6] border-b border-[#D5E0EC] grid grid-cols-12 items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-[#4E657E]">
                              <span className="col-span-5 sm:col-span-6">
                                Item
                              </span>
                              <span className="col-span-4 sm:col-span-3 text-center">
                                Qty
                              </span>
                              <div className="col-span-3 flex items-center justify-end gap-2">
                                <span>Amount</span>
                                {canEditItems && !isEditingItems && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleStartEditOrderItems(order)
                                    }
                                    className="px-2 py-1 rounded-lg border border-[#D5E0EC] bg-white hover:bg-[#FAF5E9] text-[10px] font-bold normal-case tracking-normal text-[#1D4B7A] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    title="Adjust ordered item quantities if stock is short"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    Edit Qty
                                  </button>
                                )}
                              </div>
                            </div>

                            {isEditingItems ? (
                              <div className="divide-y divide-[#EAF0F6] bg-white">
                                {draftRows.map((row) => (
                                  <div
                                    key={row.productId}
                                    className="px-3.5 py-2.5 grid grid-cols-12 items-center gap-2"
                                  >
                                    <div className="col-span-12 sm:col-span-5 min-w-0">
                                      <p className="text-sm font-bold text-[#132B45] truncate">
                                        {row.name}
                                      </p>
                                      <p className="text-[11px] text-[#4E657E] flex flex-wrap items-center gap-x-2">
                                        <span>
                                          {formatINR(row.unitPrice)}/cup
                                          {row.bulkApplied ? ' · 20+ Bulk' : ''}
                                        </span>
                                        <span className="text-[#1D4B7A] font-semibold">
                                          · Store stock: {row.storeStock}
                                        </span>
                                        {row.originalQuantity !== undefined &&
                                          row.originalQuantity !==
                                            row.quantity && (
                                            <span className="text-[#B45309] font-semibold">
                                              · Ordered: {row.originalQuantity}
                                            </span>
                                          )}
                                      </p>
                                    </div>

                                    <div className="col-span-8 sm:col-span-4 flex items-center justify-start sm:justify-center gap-1.5">
                                      <button
                                        type="button"
                                        aria-label={`Decrease ${row.name} quantity`}
                                        onClick={() =>
                                          setOrderItemDrafts((prev) => ({
                                            ...prev,
                                            [row.productId]: Math.max(
                                              0,
                                              row.quantity - 1
                                            ),
                                          }))
                                        }
                                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-[#132B45] cursor-pointer"
                                      >
                                        <Minus className="w-3.5 h-3.5" />
                                      </button>

                                      <input
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        aria-label={`${row.name} adjusted quantity`}
                                        value={row.quantity}
                                        onChange={(e) => {
                                          const parsed = parseInt(
                                            e.target.value,
                                            10
                                          );
                                          setOrderItemDrafts((prev) => ({
                                            ...prev,
                                            [row.productId]: Number.isNaN(
                                              parsed
                                            )
                                              ? 0
                                              : Math.max(0, parsed),
                                          }));
                                        }}
                                        className="w-16 min-h-[34px] text-center font-mono text-sm font-bold rounded-lg border border-[#D5E0EC] bg-white text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
                                      />

                                      <button
                                        type="button"
                                        aria-label={`Increase ${row.name} quantity`}
                                        onClick={() =>
                                          setOrderItemDrafts((prev) => ({
                                            ...prev,
                                            [row.productId]: row.quantity + 1,
                                          }))
                                        }
                                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-[#132B45] cursor-pointer"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                      </button>
                                    </div>

                                    <div className="col-span-4 sm:col-span-3 text-right">
                                      <span
                                        className={`text-sm font-bold whitespace-nowrap ${
                                          row.quantity === 0
                                            ? 'text-[#991B1B] line-through'
                                            : 'text-[#132B45]'
                                        }`}
                                      >
                                        {formatINR(row.lineTotal)}
                                      </span>
                                    </div>
                                  </div>
                                ))}

                                {unaddedProductIds.length > 0 && (
                                  <div className="px-3.5 py-2 bg-[#FAF5E9]/60 flex flex-wrap items-center gap-2 text-xs">
                                    <span className="text-[#4E657E] font-medium">
                                      Add other item:
                                    </span>
                                    {unaddedProductIds.map((pid) => (
                                      <button
                                        key={pid}
                                        type="button"
                                        onClick={() =>
                                          setOrderItemDrafts((prev) => ({
                                            ...prev,
                                            [pid]: 0,
                                          }))
                                        }
                                        className="px-2.5 py-1 rounded-lg border border-[#E5DAC1] bg-white hover:bg-[#FAF5E9] text-[#1D4B7A] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <Plus className="w-3 h-3" />
                                        {config.products[pid].name}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="divide-y divide-[#EAF0F6] bg-white">
                                {order.items.map((item) => (
                                  <div
                                    key={item.productId}
                                    className="px-3.5 py-2.5 grid grid-cols-12 items-center gap-2"
                                  >
                                    <div className="col-span-5 sm:col-span-6 min-w-0">
                                      <p className="text-sm font-bold text-[#132B45] truncate">
                                        {item.name}
                                      </p>
                                      <p className="text-[11px] text-[#4E657E]">
                                        {formatINR(item.unitPrice)}/cup
                                        {item.bulkApplied ? ' · 20+ Bulk' : ''}
                                        {item.originalQuantity !== undefined &&
                                        item.originalQuantity !== item.quantity
                                          ? ` · Ordered ${item.originalQuantity}`
                                          : ''}
                                      </p>
                                    </div>

                                    <div className="col-span-4 sm:col-span-3 flex justify-center">
                                      <span className="px-2.5 py-1 rounded-lg bg-[#FAF5E9] border border-[#E5DAC1] font-mono text-sm font-extrabold text-[#1D4B7A] whitespace-nowrap">
                                        {item.quantity} cups
                                      </span>
                                    </div>

                                    <div className="col-span-3 text-right">
                                      <span className="text-sm font-bold text-[#132B45] whitespace-nowrap">
                                        {formatINR(item.lineTotal)}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            <div className="px-3.5 py-2.5 bg-[#F6F9FC] border-t border-[#D5E0EC] space-y-2 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-[#132B45]">
                                    Total Qty: {previewTotalCups} cups
                                  </span>
                                  {!isEditingItems && order.itemsAdjustedAt && (
                                    <span className="px-2 py-0.5 rounded-md bg-[#FAF5E9] border border-[#E5DAC1] text-[11px] font-semibold text-[#B45309]">
                                      Qty Adjusted
                                      {order.itemsAdjustedBy
                                        ? ` · ${order.itemsAdjustedBy}`
                                        : ''}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-3">
                                  {previewBulkSavings > 0 && (
                                    <span className="font-semibold text-[#166534]">
                                      Bulk Saved {formatINR(previewBulkSavings)}
                                    </span>
                                  )}
                                  <span className="font-bold text-[#1D4B7A] text-sm">
                                    {formatINR(previewTotalAmount)}
                                  </span>
                                </div>
                              </div>

                              {isEditingItems && (
                                <>
                                  {orderItemEditError && (
                                    <p
                                      role="alert"
                                      className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2"
                                    >
                                      {orderItemEditError}
                                    </p>
                                  )}
                                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                                    <button
                                      type="button"
                                      disabled={busyOrderId === order.orderId}
                                      onClick={handleCancelEditOrderItems}
                                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#EAF2FA] text-xs font-semibold text-[#132B45] cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyOrderId === order.orderId}
                                      onClick={() => handleSaveOrderItems(order)}
                                      className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] disabled:bg-[#CBD5E1] disabled:text-[#475569] text-white text-xs font-semibold cursor-pointer"
                                    >
                                      {busyOrderId === order.orderId
                                        ? 'Saving Qty...'
                                        : 'Save Adjusted Qty'}
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      {!isCancelled && order.status !== 'delivered' && (
                        <div className="rounded-xl bg-[#F6F9FC] border border-[#D5E0EC] p-3.5 space-y-3">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#132B45]">
                            <CalendarClock className="w-4 h-4 text-[#1D4B7A]" />
                            <span>
                              Respond with Delivery Date &amp; Time Slot
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <select
                              aria-label="Select delivery date"
                              value={currentDateVal}
                              onChange={(e) =>
                                setSelectedDates((prev) => ({
                                  ...prev,
                                  [order.orderId]: e.target.value,
                                }))
                              }
                              className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-white text-xs font-medium text-[#132B45]"
                            >
                              {dateOptions.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>

                            <select
                              aria-label="Select delivery time slot"
                              value={currentTimeVal}
                              onChange={(e) =>
                                setSelectedTimes((prev) => ({
                                  ...prev,
                                  [order.orderId]: e.target.value,
                                }))
                              }
                              className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-white text-xs font-medium text-[#132B45]"
                            >
                              {DELIVERY_TIME_SLOTS.map((slot) => (
                                <option key={slot} value={slot}>
                                  {slot}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              disabled={busyOrderId === order.orderId}
                              onClick={() => handleConfirmSchedule(order)}
                              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] active:bg-[#153A60] disabled:bg-[#CBD5E1] disabled:text-[#475569] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              {busyOrderId === order.orderId
                                ? 'Saving...'
                                : order.scheduledDeliveryDate
                                ? 'Update Delivery Slot'
                                : 'Confirm Delivery Slot'}
                            </button>
                          </div>

                          {order.scheduledDeliveryDate && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                              <span className="text-[#166534] font-medium">
                                Confirmed for {order.scheduledDeliveryDate} ·{' '}
                                {order.scheduledDeliveryTime}
                              </span>
                              <a
                                href={buildAdminScheduleWhatsAppUrl(order)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#166534] underline"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                Notify on WhatsApp
                              </a>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="pt-3 border-t border-[#EAF0F6] flex flex-wrap items-center justify-between gap-3">
                        {isCancelled ? (
                          <span className="text-xs font-medium text-[#991B1B]">
                            Cancelled by {order.cancelledBy || 'Admin'} ·{' '}
                            {formatShortDateTime(order.cancelledAt)}
                          </span>
                        ) : order.cashCollected ? (
                          <div className="text-xs font-medium text-[#166534] flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>
                              Collected by {order.cashCollectedBy} ·{' '}
                              {formatShortDateTime(order.cashCollectedAt)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-[#1D4B7A]">
                            Payment Pending (Cash or Staff UPI QR)
                          </span>
                        )}

                        <div className="flex flex-wrap items-center gap-2 ml-auto">
                          {!isCancelled && !order.cashCollected && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenOrderQr(order)}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-[#132B45] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <QrCode className="w-3.5 h-3.5 text-[#1D4B7A]" />
                                Show UPI QR
                              </button>

                              <button
                                type="button"
                                disabled={busyOrderId === order.orderId}
                                onClick={() => handleMarkCashCollected(order)}
                                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#166534] hover:bg-[#14532D] active:bg-[#14532D] disabled:bg-[#CBD5E1] disabled:text-[#475569] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {busyOrderId === order.orderId
                                  ? 'Updating...'
                                  : 'Mark Cash Collected'}
                              </button>
                            </>
                          )}

                          {!isCancelled &&
                            order.cashCollected &&
                            order.status !== 'delivered' && (
                              <button
                                type="button"
                                disabled={busyOrderId === order.orderId}
                                onClick={() => handleMarkDelivered(order)}
                                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] disabled:bg-[#E2E8F0] disabled:text-[#475569] text-[#132B45] text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {busyOrderId === order.orderId
                                  ? 'Updating...'
                                  : 'Mark Delivered'}
                              </button>
                            )}

                          {!isCancelled &&
                            order.status !== 'delivered' &&
                            (confirmCancelOrderId === order.orderId ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busyOrderId === order.orderId}
                                  onClick={() => handleCancelOrder(order)}
                                  className="min-h-[40px] px-3 py-2 rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] disabled:bg-[#CBD5E1] disabled:text-[#475569] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  {busyOrderId === order.orderId
                                    ? 'Cancelling...'
                                    : 'Confirm Cancel'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelOrderId(null)}
                                  className="min-h-[40px] px-3 py-2 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#F6F9FC] text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                                >
                                  Keep
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteOrderId(null);
                                  setConfirmCancelOrderId(order.orderId);
                                }}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Cancel Order
                              </button>
                            ))}

                          {confirmDeleteOrderId === order.orderId ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyOrderId === order.orderId}
                                onClick={() => handleDeleteOrder(order)}
                                className="min-h-[40px] px-3 py-2 rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] disabled:bg-[#CBD5E1] disabled:text-[#475569] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {busyOrderId === order.orderId
                                  ? 'Deleting...'
                                  : 'Confirm Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOrderId(null)}
                                className="min-h-[40px] px-3 py-2 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#F6F9FC] text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                              >
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmCancelOrderId(null);
                                setConfirmDeleteOrderId(order.orderId);
                              }}
                              aria-label={`Delete order ${order.orderId}`}
                              className="min-h-[40px] px-3 py-2 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#4E657E] hover:text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB: WEEKLY SALES RECORD */}
        {activeTab === 'sales' && (() => {
          const weekBuckets = groupSalesByWeek(salesRecords);
          const currentWeekKey = getCurrentWeekKey();
          const lastWeekKey = getLastWeekKey();
          const isAllTime = selectedWeekKey === 'ALL';
          const selectedBucket = isAllTime
            ? null
            : weekBuckets.find((b) => b.weekKey === selectedWeekKey) ||
              weekBuckets[0];
          const scopedRecords = isAllTime
            ? salesRecords
            : selectedBucket?.records || [];
          const summary = summarizeSalesRecords(
            scopedRecords,
            isAllTime ? undefined : selectedBucket?.weekKey
          );

          return (
            <div className="space-y-5 max-w-5xl mx-auto">
              <div className="bg-white rounded-2xl border border-[#D5E0EC] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#132B45]">
                    Weekly Sales Record
                  </h2>
                  <p className="text-xs text-[#4E657E] mt-0.5">
                    Delivered orders are automatically archived here when removed from active orders.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedWeekKey(currentWeekKey)}
                    className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      selectedWeekKey === currentWeekKey
                        ? 'border-[#1D4B7A] bg-[#1D4B7A] text-white'
                        : 'border-[#D5E0EC] bg-[#F6F9FC] text-[#132B45]'
                    }`}
                  >
                    This Week
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedWeekKey(lastWeekKey)}
                    className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      selectedWeekKey === lastWeekKey
                        ? 'border-[#1D4B7A] bg-[#1D4B7A] text-white'
                        : 'border-[#D5E0EC] bg-[#F6F9FC] text-[#132B45]'
                    }`}
                  >
                    Last Week
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedWeekKey('ALL')}
                    className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      isAllTime
                        ? 'border-[#1D4B7A] bg-[#1D4B7A] text-white'
                        : 'border-[#D5E0EC] bg-[#F6F9FC] text-[#132B45]'
                    }`}
                  >
                    All Time
                  </button>

                  <select
                    aria-label="Select sales week"
                    value={selectedWeekKey}
                    onChange={(e) => {
                      setSelectedWeekKey(e.target.value);
                      setConfirmResetSales(false);
                    }}
                    className="min-h-[36px] px-3 rounded-xl border border-[#D5E0EC] bg-white text-xs font-semibold text-[#132B45]"
                  >
                    {weekBuckets.map((b) => (
                      <option key={b.weekKey} value={b.weekKey}>
                        {b.label} ({b.records.length})
                      </option>
                    ))}
                    <option value="ALL">
                      All Time ({salesRecords.length})
                    </option>
                  </select>

                  {isOwner && salesRecords.length > 0 && (
                    <button
                      type="button"
                      disabled={resettingSales}
                      onClick={() => {
                        setSalesActionFeedback(null);
                        setConfirmResetSales((prev) => !prev);
                      }}
                      className="min-h-[36px] px-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-xs font-semibold text-[#991B1B] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Sales
                    </button>
                  )}
                </div>
              </div>

              {confirmResetSales && isOwner && (
                <div className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#991B1B]">
                    <p className="font-bold">Reset Sales Record</p>
                    <p className="mt-0.5">
                      {isAllTime
                        ? `Clear all ${salesRecords.length} delivered sales records permanently.`
                        : `Clear ${scopedRecords.length} receipt(s) in ${
                            selectedBucket?.label || 'this week'
                          }, or reset all records.`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 ml-auto">
                    {!isAllTime && scopedRecords.length > 0 && (
                      <button
                        type="button"
                        disabled={resettingSales}
                        onClick={async () => {
                          setResettingSales(true);
                          setSalesActionFeedback(null);
                          try {
                            const res = await resetSalesRecordsInFirestore({
                              orderIdsToClear: scopedRecords.map(
                                (r) => r.orderId
                              ),
                            });
                            setSalesActionFeedback(
                              res.cloudReset
                                ? {
                                    text: `Reset ${scopedRecords.length} sales record(s) for ${
                                      selectedBucket?.label || 'selected week'
                                    }.`,
                                    isError: false,
                                  }
                                : {
                                    text:
                                      res.error ||
                                      'Unable to reset weekly sales.',
                                    isError: true,
                                  }
                            );
                          } finally {
                            setResettingSales(false);
                            setConfirmResetSales(false);
                          }
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
                      >
                        {resettingSales
                          ? 'Resetting...'
                          : `Reset Week (${scopedRecords.length})`}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={resettingSales}
                      onClick={async () => {
                        setResettingSales(true);
                        setSalesActionFeedback(null);
                        try {
                          const res = await resetSalesRecordsInFirestore({
                            resetAll: true,
                          });
                          setSalesActionFeedback(
                            res.cloudReset
                              ? {
                                  text: 'All sales records have been reset.',
                                  isError: false,
                                }
                              : {
                                  text:
                                    res.error ||
                                    'Unable to reset all sales records.',
                                  isError: true,
                                }
                          );
                        } finally {
                          setResettingSales(false);
                          setConfirmResetSales(false);
                        }
                      }}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#7F1D1D] hover:bg-[#601313] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      {resettingSales
                        ? 'Resetting...'
                        : `Reset All (${salesRecords.length})`}
                    </button>

                    <button
                      type="button"
                      disabled={resettingSales}
                      onClick={() => setConfirmResetSales(false)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#D5E0EC] bg-white text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {salesActionFeedback && (
                <p
                  role={salesActionFeedback.isError ? 'alert' : 'status'}
                  className={`text-xs font-medium rounded-xl px-4 py-3 border break-words ${
                    salesActionFeedback.isError
                      ? 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                      : 'text-[#166534] bg-white border-[#D5E0EC]'
                  }`}
                >
                  {salesActionFeedback.text}
                </p>
              )}

              {/* KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white rounded-2xl border border-[#D5E0EC] p-4">
                  <p className="text-xs text-[#4E657E]">Total Sales</p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold text-[#132B45] tabular-nums">
                    {formatINR(summary.totalRevenue)}
                  </p>
                </div>
                <div className="bg-white rounded-2xl border border-[#D5E0EC] p-4">
                  <p className="text-xs text-[#4E657E]">Delivered Orders</p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold text-[#166534] tabular-nums">
                    {summary.totalOrders}
                  </p>
                </div>
                <div className="bg-white rounded-2xl border border-[#D5E0EC] p-4">
                  <p className="text-xs text-[#4E657E]">Total Cups Sold</p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold text-[#1D4B7A] tabular-nums">
                    {summary.totalCups}
                  </p>
                </div>
                <div className="bg-[#FAF5E9] rounded-2xl border border-[#E5DAC1] p-4">
                  <p className="text-xs text-[#4E657E]">Bulk Savings Given</p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold text-[#132B45] tabular-nums">
                    {formatINR(summary.totalBulkSavings)}
                  </p>
                </div>
              </div>

              {/* Product & Daily Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl border border-[#D5E0EC] p-4 sm:p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#132B45]">
                    Product Sales Breakdown
                  </h3>
                  <div className="space-y-2.5 tabular-nums">
                    {summary.productBreakdown.map((p) => (
                      <div
                        key={p.productId}
                        className="flex items-center justify-between text-xs sm:text-sm py-2 border-b border-[#EAF0F6] last:border-b-0"
                      >
                        <div>
                          <p className="font-semibold text-[#132B45]">
                            {p.name}
                          </p>
                          <p className="text-xs text-[#4E657E]">
                            {p.cups} cups sold
                          </p>
                        </div>
                        <p className="font-bold text-[#132B45]">
                          {formatINR(p.revenue)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {!isAllTime && (
                  <div className="bg-white rounded-2xl border border-[#D5E0EC] p-4 sm:p-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#132B45]">
                      Daily Breakdown (Mon – Sun)
                    </h3>
                    <div className="space-y-1.5 tabular-nums">
                      {summary.dailyBreakdown.map((d) => (
                        <div
                          key={d.dayLabel}
                          className="flex items-center justify-between text-xs py-1.5 border-b border-[#EAF0F6] last:border-b-0"
                        >
                          <span className="font-semibold text-[#132B45] w-24">
                            {d.dayLabel}, {d.dateLabel}
                          </span>
                          <span className="text-[#4E657E]">
                            {d.ordersCount} orders · {d.cups} cups
                          </span>
                          <span className="font-bold text-[#132B45] text-right min-w-[72px]">
                            {formatINR(d.revenue)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Delivered Records & CSV Export */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#132B45]">
                    Delivered Receipts ({scopedRecords.length})
                  </h3>

                  {scopedRecords.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadSalesCsv(
                          scopedRecords,
                          isAllTime
                            ? 'All-Time'
                            : selectedBucket?.weekKey || 'Week'
                        )
                      }
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#EAF2FA] text-xs font-semibold text-[#1D4B7A] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV
                    </button>
                  )}
                </div>

                {scopedRecords.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-[#D5E0EC] p-8 text-center text-sm text-[#4E657E]">
                    No delivered sales recorded in this period yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {scopedRecords.map((rec) => (
                      <article
                        key={rec.orderId}
                        className="bg-white rounded-2xl border border-[#D5E0EC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4E657E] tabular-nums">
                            <span className="font-mono font-semibold text-[#132B45]">
                              #{rec.orderId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {formatShortDateTime(
                                rec.deliveredAt || rec.createdAt
                              )}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#166534]">
                              {rec.paymentMode}
                            </span>
                          </div>

                          <p className="font-bold text-sm text-[#132B45]">
                            {rec.customerName}{' '}
                            <span className="font-normal text-xs text-[#4E657E]">
                              ({rec.deliveryAddress} · {rec.phone})
                            </span>
                          </p>

                          <p className="text-xs text-[#4E657E]">
                            {rec.items
                              .map((i) => `${i.name} × ${i.quantity}`)
                              .join(' · ')}
                            {rec.cashCollectedBy
                              ? ` · Collected by ${rec.cashCollectedBy}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 tabular-nums">
                          <div className="text-left sm:text-right">
                            <p className="text-base font-bold text-[#132B45]">
                              {formatINR(rec.totalAmount)}
                            </p>
                            <p className="text-xs text-[#4E657E]">
                              {rec.totalCups} cups
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => printDeliveryMemo(rec)}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Print A5
                            </button>

                            <button
                              type="button"
                              disabled={downloadingMemoId === rec.orderId}
                              onClick={async () => {
                                setDownloadingMemoId(rec.orderId);
                                try {
                                  await downloadDeliveryMemo(rec);
                                } finally {
                                  setDownloadingMemoId(null);
                                }
                              }}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-xs font-semibold text-[#132B45] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#1D4B7A]" />
                              {downloadingMemoId === rec.orderId
                                ? 'PNG...'
                                : 'PNG Memo'}
                            </button>

                            {isOwner &&
                              (confirmDeleteSaleId === rec.orderId ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={deletingSaleId === rec.orderId}
                                    onClick={async () => {
                                      setDeletingSaleId(rec.orderId);
                                      setSalesActionFeedback(null);
                                      try {
                                        const res =
                                          await deleteSalesRecordFromFirestore(
                                            rec.orderId
                                          );
                                        if (!res.cloudDeleted && res.error) {
                                          setSalesActionFeedback({
                                            text: res.error,
                                            isError: true,
                                          });
                                        }
                                      } finally {
                                        setDeletingSaleId(null);
                                        setConfirmDeleteSaleId(null);
                                      }
                                    }}
                                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
                                  >
                                    {deletingSaleId === rec.orderId
                                      ? 'Deleting...'
                                      : 'Confirm Delete'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingSaleId === rec.orderId}
                                    onClick={() => setConfirmDeleteSaleId(null)}
                                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D5E0EC] bg-white text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                                  >
                                    Keep
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDeleteSaleId(rec.orderId)
                                  }
                                  aria-label={`Delete receipt ${rec.orderId}`}
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#4E657E] hover:text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete
                                </button>
                              ))}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* TAB 2: STAFF UPI QR CODE SHOWCASE */}
        {activeTab === 'upi_qr' && (
          <div className="max-w-md mx-auto">
            <div className="bg-white rounded-3xl border border-[#D5E0EC] p-6 sm:p-8 text-center space-y-5">
              <div>
                <BrandLogo className="w-12 h-12 mx-auto mb-2" />
                <p className="text-xs font-semibold text-[#1D4B7A]">
                  Scan to Pay on Delivery
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#132B45]">
                  {config.upiName || 'K9 Dairy Delights'}
                </h2>
                <div className="mt-2 inline-flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-[#132B45] select-all">
                    {config.upiId}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyUpi}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-xs font-semibold text-[#132B45] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedUpi ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#166534]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              {qrOrderContext && (
                <div className="rounded-xl bg-[#FAF5E9] border border-[#E5DAC1] px-4 py-3 text-xs text-left space-y-1">
                  <div className="flex justify-between font-semibold text-[#132B45]">
                    <span>Order #{qrOrderContext.orderId}</span>
                    <span className="tabular-nums">
                      {formatINR(qrOrderContext.totalAmount)}
                    </span>
                  </div>
                  <p className="text-[#4E657E]">
                    {qrOrderContext.customerName} · {qrOrderContext.totalCups} cups
                  </p>
                </div>
              )}

              {/* Large Scannable QR Code */}
              <div className="k9-qr-frame inline-block p-4 bg-white rounded-2xl border-2 border-[#1D4B7A]/20">
                <QRCodeSVG
                  value={staffUpiQrUri}
                  size={220}
                  level="M"
                  bgColor="#FFFFFF"
                  fgColor="#132B45"
                />
              </div>

              {numericQrAmount > 0 && (
                <p className="text-xl font-bold text-[#132B45] tabular-nums">
                  Amount: {formatINR(numericQrAmount)}
                </p>
              )}

              <div className="text-left space-y-2">
                <label
                  htmlFor="staff-qr-amount"
                  className="block text-xs font-semibold text-[#132B45]"
                >
                  Optional Amount (₹) for QR
                </label>
                <div className="flex gap-2">
                  <input
                    id="staff-qr-amount"
                    type="number"
                    min={0}
                    value={qrAmount}
                    onChange={(e) => {
                      setQrAmount(e.target.value);
                      if (qrOrderContext) setQrOrderContext(null);
                    }}
                    placeholder="Leave blank for any amount"
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono tabular-nums text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35 focus:border-[#1D4B7A]"
                  />
                  {qrAmount && (
                    <button
                      type="button"
                      onClick={() => {
                        setQrAmount('');
                        setQrOrderContext(null);
                      }}
                      className="min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-white text-xs font-semibold text-[#4E657E] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {orderActionError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3 text-left break-words"
                >
                  {orderActionError}
                </p>
              )}

              {qrOrderContext && !qrOrderContext.cashCollected && (
                <button
                  type="button"
                  disabled={busyOrderId === qrOrderContext.orderId}
                  onClick={() => handleMarkCashCollected(qrOrderContext)}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#166534] hover:bg-[#14532D] active:bg-[#14532D] disabled:bg-[#CBD5E1] disabled:text-[#475569] text-white text-sm font-semibold cursor-pointer"
                >
                  {busyOrderId === qrOrderContext.orderId
                    ? 'Updating...'
                    : `Confirm Payment Received (${formatINR(
                        qrOrderContext.totalAmount
                      )})`}
                </button>
              )}
            </div>
          </div>
        )}

        {/* TAB: CUSTOMER NOTICE & BROADCAST */}
        {activeTab === 'notice' && (
          <div className="space-y-6 max-w-3xl mx-auto">
            {!isOwner && (
              <div className="rounded-2xl border border-[#D5E0EC] bg-white p-4 flex items-center gap-3 text-xs text-[#4E657E]">
                <Lock className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                <span>
                  Staff can view the active customer announcement. Only an Admin (Owner) can publish or turn off notices.
                </span>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-[#D5E0EC] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-[#1D4B7A]" />
                  <h2 className="text-base font-bold text-[#132B45]">
                    Customer Information &amp; Broadcast
                  </h2>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    config.announcement?.enabled
                      ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#166534]'
                      : 'border-[#D5E0EC] bg-[#F6F9FC] text-[#4E657E]'
                  }`}
                >
                  {config.announcement?.enabled
                    ? 'Live on Customer App'
                    : 'Not Active'}
                </span>
              </div>

              <p className="text-xs text-[#4E657E]">
                Publish advance notices to all wholesale customers — such as upcoming item rate changes or temporary store closures and how long the store will be closed.
              </p>

              {isOwner && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs font-semibold text-[#4E657E]">
                    Quick Templates:
                  </span>
                  <button
                    type="button"
                    onClick={() => applyNoticeTemplate('rate_change')}
                    className="min-h-[34px] px-3 py-1 rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-xs font-semibold text-[#132B45] cursor-pointer"
                  >
                    Rate Change Notice
                  </button>
                  <button
                    type="button"
                    onClick={() => applyNoticeTemplate('store_closure')}
                    className="min-h-[34px] px-3 py-1 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-xs font-semibold text-[#991B1B] cursor-pointer"
                  >
                    Store Closure + Duration
                  </button>
                  <button
                    type="button"
                    onClick={() => applyNoticeTemplate('general')}
                    className="min-h-[34px] px-3 py-1 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-xs font-semibold text-[#132B45] cursor-pointer"
                  >
                    General Notice
                  </button>
                </div>
              )}

              <form onSubmit={handlePublishNotice} className="space-y-4 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="notice-type"
                      className="block text-xs font-semibold text-[#132B45] mb-1.5"
                    >
                      Notice Category
                    </label>
                    <select
                      id="notice-type"
                      disabled={!isOwner}
                      value={noticeType}
                      onChange={(e) => {
                        const nextType = e.target.value as AnnouncementType;
                        setNoticeType(nextType);
                        if (
                          nextType === 'store_closure' &&
                          (!noticeDuration || noticeDuration.includes('...'))
                        ) {
                          setNoticeDuration(
                            formatClosureDurationLabel(
                              closureFromDate,
                              closureToDate,
                              closureCalendarOptions
                            )
                          );
                        }
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-medium text-[#132B45] disabled:opacity-60"
                    >
                      <option value="rate_change">
                        Rate Change (Item Rate Thlak Danglam)
                      </option>
                      <option value="store_closure">
                        Store Closure (Dawr Khar &amp; Hun Chhung)
                      </option>
                      <option value="general">General Announcement</option>
                    </select>
                  </div>

                  {noticeType !== 'store_closure' ? (
                    <div>
                      <label
                        htmlFor="notice-duration"
                        className="block text-xs font-semibold text-[#132B45] mb-1.5"
                      >
                        Effective Date / Timing (Optional)
                      </label>
                      <input
                        id="notice-duration"
                        type="text"
                        disabled={!isOwner}
                        value={noticeDuration}
                        onChange={(e) => setNoticeDuration(e.target.value)}
                        placeholder="e.g. Effective 1 Dec 2026"
                        className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] disabled:opacity-60"
                      />
                    </div>
                  ) : (
                    <div className="flex items-end">
                      <div className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-xs font-semibold text-[#991B1B] flex items-center gap-2">
                        <CalendarClock className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          {noticeDuration || 'Select closure dates below'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {noticeType === 'store_closure' && (
                  <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2]/60 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="closure-from-date"
                        className="block text-xs font-semibold text-[#991B1B] mb-1.5"
                      >
                        Closed From (Calendar Date)
                      </label>
                      <select
                        id="closure-from-date"
                        disabled={!isOwner}
                        value={closureFromDate}
                        onChange={(e) =>
                          updateClosureDateRange(e.target.value, closureToDate)
                        }
                        className="w-full min-h-[42px] px-3 rounded-xl border border-[#FECACA] bg-white text-sm font-medium text-[#132B45] disabled:opacity-60"
                      >
                        {closureCalendarOptions.map((opt) => (
                          <option key={opt.iso} value={opt.iso}>
                            {opt.dropdownLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="closure-to-date"
                        className="block text-xs font-semibold text-[#991B1B] mb-1.5"
                      >
                        Closed Until (Calendar Date)
                      </label>
                      <select
                        id="closure-to-date"
                        disabled={!isOwner}
                        value={closureToDate < closureFromDate ? closureFromDate : closureToDate}
                        onChange={(e) =>
                          updateClosureDateRange(closureFromDate, e.target.value)
                        }
                        className="w-full min-h-[42px] px-3 rounded-xl border border-[#FECACA] bg-white text-sm font-medium text-[#132B45] disabled:opacity-60"
                      >
                        {closureCalendarOptions
                          .filter((opt) => opt.iso >= closureFromDate)
                          .map((opt) => (
                            <option key={opt.iso} value={opt.iso}>
                              {opt.dropdownLabel}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="notice-title"
                    className="block text-xs font-semibold text-[#132B45] mb-1.5"
                  >
                    Headline
                  </label>
                  <input
                    id="notice-title"
                    type="text"
                    required
                    disabled={!isOwner}
                    value={noticeTitle}
                    onChange={(e) => setNoticeTitle(e.target.value)}
                    placeholder="e.g. Upcoming Item Rate Change Notice"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-semibold text-[#132B45] disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="notice-message"
                    className="block text-xs font-semibold text-[#132B45] mb-1.5"
                  >
                    Message for Customers
                  </label>
                  <textarea
                    id="notice-message"
                    rows={4}
                    required
                    disabled={!isOwner}
                    value={noticeMessage}
                    onChange={(e) => setNoticeMessage(e.target.value)}
                    placeholder="Write clear details for your shopkeepers (rate change details or reason & duration of store closure)..."
                    className="w-full px-3 py-2.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] disabled:opacity-60"
                  />
                </div>

                {isOwner && (
                  <label className="flex items-center gap-2.5 text-xs font-medium text-[#132B45] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sendPushWithNotice}
                      onChange={(e) => setSendPushWithNotice(e.target.checked)}
                      className="w-4 h-4 accent-[#1D4B7A] rounded"
                    />
                    <span>
                      Also send push notification to subscribed customer phones
                    </span>
                  </label>
                )}

                {/* Live Customer Preview */}
                {(noticeTitle.trim() || noticeMessage.trim()) && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-[#4E657E]">
                      Customer App Preview
                    </p>
                    <div
                      className={`rounded-2xl border p-4 space-y-1.5 ${
                        noticeType === 'store_closure'
                          ? 'border-[#FECACA] bg-[#FEF2F2]'
                          : noticeType === 'rate_change'
                          ? 'border-[#E5DAC1] bg-[#FAF5E9]'
                          : 'border-[#D5E0EC] bg-[#F6F9FC]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {noticeType === 'store_closure' ? (
                          <AlertTriangle className="w-4 h-4 text-[#991B1B] shrink-0" />
                        ) : (
                          <Megaphone className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                        )}
                        <span
                          className={`text-sm font-bold ${
                            noticeType === 'store_closure'
                              ? 'text-[#991B1B]'
                              : 'text-[#132B45]'
                          }`}
                        >
                          {noticeTitle.trim() || 'Customer Notice'}
                        </span>
                      </div>
                      {noticeDuration.trim() && (
                        <p className="text-xs font-semibold text-[#1D4B7A]">
                          {noticeDuration.trim()}
                        </p>
                      )}
                      <p className="text-xs sm:text-sm text-[#132B45] whitespace-pre-line">
                        {noticeMessage.trim()}
                      </p>
                    </div>
                  </div>
                )}

                {noticeFeedback && (
                  <p
                    role={noticeFeedback.isError ? 'alert' : 'status'}
                    className={`text-xs font-medium rounded-xl px-4 py-3 border break-words ${
                      noticeFeedback.isError
                        ? 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                        : 'text-[#166534] bg-[#ECFDF5] border-[#A7F3D0]'
                    }`}
                  >
                    {noticeFeedback.text}
                  </p>
                )}

                {isOwner && (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={savingNotice}
                      className="flex-1 min-w-[200px] min-h-[46px] px-5 py-2.5 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <Megaphone className="w-4 h-4" />
                      {savingNotice
                        ? 'Publishing...'
                        : 'Publish Notice to Customers'}
                    </button>

                    {config.announcement?.enabled && (
                      <button
                        type="button"
                        disabled={savingNotice}
                        onClick={handleHideNotice}
                        className="min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] text-xs font-semibold text-[#4E657E] hover:text-[#991B1B] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <EyeOff className="w-4 h-4" />
                        Turn Off Notice
                      </button>
                    )}
                  </div>
                )}
              </form>
            </div>
          </div>
        )}

        {/* TAB: ITEM STOCK MANAGEMENT */}
        {activeTab === 'stock' && (
          <form
            onSubmit={handleSaveStock}
            className="space-y-5 max-w-3xl mx-auto"
          >
            {!isOwner && (
              <div className="rounded-2xl border border-[#D5E0EC] bg-white p-4 flex items-center gap-3 text-xs text-[#4E657E]">
                <Lock className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                <span>
                  Staff can view live stock counts. Only an Admin (Owner) can save stock updates.
                </span>
              </div>
            )}

            <div className="space-y-4">
              {PRODUCT_ORDER.map((id) => {
                const product = config.products[id];
                const currentDraft = stockDraft[id] ?? 0;

                return (
                  <div
                    key={id}
                    className="bg-white rounded-2xl border border-[#D5E0EC] p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-[#132B45]">
                          {product.name}
                        </h3>
                        <p className="text-xs text-[#4E657E]">
                          Live Store Stock:{' '}
                          <span className="font-semibold text-[#132B45] tabular-nums">
                            {product.stock} cups
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <label
                          htmlFor={`stock-${id}`}
                          className="text-xs font-semibold text-[#4E657E]"
                        >
                          Updated Stock:
                        </label>
                        <input
                          id={`stock-${id}`}
                          type="number"
                          min={0}
                          disabled={!isOwner}
                          value={currentDraft}
                          onChange={(e) =>
                            setStockDraft((prev) => ({
                              ...prev,
                              [id]: Math.max(
                                0,
                                Math.floor(Number(e.target.value) || 0)
                              ),
                            }))
                          }
                          className="w-28 min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-base font-mono font-bold text-center tabular-nums text-[#132B45] disabled:opacity-60"
                        />
                      </div>
                    </div>

                    {isOwner && (
                      <div className="flex flex-wrap items-center gap-2">
                        {[-10, 10, 25, 50, 100].map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() =>
                              setStockDraft((prev) => ({
                                ...prev,
                                [id]: Math.max(0, (prev[id] ?? 0) + delta),
                              }))
                            }
                            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-xs font-semibold text-[#132B45] tabular-nums cursor-pointer"
                          >
                            {delta > 0 ? `+${delta}` : delta} cups
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {stockFeedback && (
              <p
                role={stockFeedback.isError ? 'alert' : 'status'}
                className={`text-xs font-medium rounded-xl px-4 py-3 border break-words ${
                  stockFeedback.isError
                    ? 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                    : 'text-[#166534] bg-white border-[#D5E0EC]'
                }`}
              >
                {stockFeedback.text}
              </p>
            )}

            {isOwner && (
              <button
                type="submit"
                disabled={savingStock}
                className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {savingStock ? 'Updating Stock...' : 'Save Stock Updates'}
              </button>
            )}
          </form>
        )}

        {/* TAB: SAVED CUSTOMERS (WHOLESALE SHOPKEEPERS) */}
        {activeTab === 'customers' && (
          <div className="space-y-6 max-w-4xl mx-auto">
            <form
              onSubmit={handleAddCustomer}
              className="bg-white rounded-2xl border border-[#D5E0EC] p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#1D4B7A]" />
                <h2 className="text-base font-bold text-[#132B45]">
                  Save Customer / Wholesale Shopkeeper
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={custShopName}
                  onChange={(e) => setCustShopName(e.target.value)}
                  placeholder="Shop Name (Dawr Hming)"
                  className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                />
                <input
                  type="text"
                  value={custOwnerName}
                  onChange={(e) => setCustOwnerName(e.target.value)}
                  placeholder="Owner Name"
                  className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                />
                <input
                  type="tel"
                  required
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="10-digit Mobile"
                  className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono text-[#132B45]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="email"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                />
                <input
                  type="text"
                  value={custAddress}
                  onChange={(e) => setCustAddress(e.target.value)}
                  placeholder="Veng / Delivery Address"
                  className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                />
              </div>

              {customerNotice && (
                <p className="text-xs font-medium text-[#166534]">
                  {customerNotice}
                </p>
              )}

              <button
                type="submit"
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold cursor-pointer"
              >
                Save Customer to Portal
              </button>
            </form>

            <div className="space-y-3">
              <h3 className="text-base font-bold text-[#132B45]">
                Registered Customers ({customers.length})
              </h3>

              {customers.length === 0 ? (
                <div className="bg-white rounded-2xl border border-[#D5E0EC] p-8 text-center text-sm text-[#4E657E]">
                  No customers logged in yet. When customers sign in with phone/email, they appear here automatically.
                </div>
              ) : (
                customers.map((cust) => (
                  <div
                    key={cust.id}
                    className="bg-white rounded-2xl border border-[#D5E0EC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#132B45]">
                          {cust.shopName}
                        </span>
                        {cust.ownerName && (
                          <span className="text-xs text-[#4E657E]">
                            ({cust.ownerName})
                          </span>
                        )}
                        <span
                          className={`text-xs font-semibold ${
                            cust.status === 'blocked'
                              ? 'text-[#991B1B]'
                              : 'text-[#166534]'
                          }`}
                        >
                          · {cust.status === 'blocked' ? 'Blocked' : 'Active'}
                        </span>
                      </div>

                      <div className="text-xs text-[#4E657E] flex flex-wrap items-center gap-x-4 gap-y-1">
                        <a
                          href={`tel:${cust.phone}`}
                          className="font-mono text-[#132B45] hover:underline inline-flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3 text-[#1D4B7A]" />
                          {cust.phone}
                        </a>
                        {cust.email && <span>{cust.email}</span>}
                        <span>Veng: {cust.address}</span>
                        {cust.locationUrl && (
                          <a
                            href={cust.locationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#1D4B7A] underline"
                          >
                            <MapPin className="w-3 h-3" />
                            Map
                          </a>
                        )}
                      </div>
                    </div>

                    {isOwner && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleCustomerBlock(cust)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                        >
                          {cust.status === 'blocked' ? 'Activate' : 'Block'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomer(cust.id)}
                          aria-label={`Remove ${cust.shopName}`}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#D5E0EC] text-[#4E657E] hover:text-[#991B1B] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ADMINS & STAFF MANAGEMENT */}
        {activeTab === 'team' && (
          <div className="space-y-6 max-w-4xl mx-auto">
            {!isOwner ? (
              <div className="rounded-2xl border border-[#D5E0EC] bg-white p-4 flex items-center gap-3 text-xs text-[#4E657E]">
                <Lock className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                <span>
                  Only an Admin (Owner) can add, modify, or remove Admins and Delivery Staff.
                </span>
              </div>
            ) : (
              <form
                onSubmit={handleAddTeamMember}
                className="bg-white rounded-2xl border border-[#D5E0EC] p-5 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#1D4B7A]" />
                  <h2 className="text-base font-bold text-[#132B45]">
                    Add Admin or Delivery Staff
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder="Full Name"
                    className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                  />
                  <input
                    type="text"
                    required
                    value={memberIdentifier}
                    onChange={(e) => setMemberIdentifier(e.target.value)}
                    placeholder="Phone or Email"
                    className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                  />
                  <select
                    aria-label="Select team role"
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as AdminRole)}
                    className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-medium text-[#132B45]"
                  >
                    <option value="staff">Staff (Delivery)</option>
                    <option value="owner">Admin (Owner)</option>
                  </select>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={6}
                    value={memberPin}
                    onChange={(e) =>
                      setMemberPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    placeholder="PIN (4–6 digits)"
                    className="min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono text-[#132B45]"
                  />
                </div>

                {teamNotice && (
                  <p className="text-xs font-medium text-[#166534]">
                    {teamNotice}
                  </p>
                )}

                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold cursor-pointer"
                >
                  Add Team Member
                </button>
              </form>
            )}

            <div className="space-y-3">
              <h3 className="text-base font-bold text-[#132B45]">
                Registered Admins &amp; Staff ({teamMembers.length})
              </h3>

              {teamMembers.map((member) => (
                <div
                  key={member.id}
                  className="bg-white rounded-2xl border border-[#D5E0EC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#132B45]">
                        {member.name}
                      </span>
                      <span aria-hidden="true" className="text-[#4E657E]">
                        ·
                      </span>
                      <span className="text-xs font-semibold text-[#1D4B7A]">
                        {member.role === 'owner'
                          ? 'Admin (Owner)'
                          : 'Staff (Delivery)'}
                      </span>
                      <span aria-hidden="true" className="text-[#4E657E]">
                        ·
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          member.active ? 'text-[#166534]' : 'text-[#991B1B]'
                        }`}
                      >
                        {member.active ? 'Active' : 'Disabled'}
                      </span>
                    </div>
                    <p className="text-xs text-[#4E657E] font-mono mt-0.5">
                      Login: {member.identifier} · PIN: {member.pin}
                    </p>
                  </div>

                  {isOwner && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleTeamActive(member)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                      >
                        {member.active ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTeamMember(member)}
                        aria-label={`Remove ${member.name}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#D5E0EC] text-[#4E657E] hover:text-[#991B1B] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: STORE SETTINGS */}
        {activeTab === 'settings' && (
          <form
            onSubmit={handleSaveSettings}
            className="space-y-6 max-w-3xl mx-auto"
          >
            {!isOwner && (
              <div className="rounded-2xl border border-[#D5E0EC] bg-white p-4 flex items-center gap-3 text-xs text-[#4E657E]">
                <Lock className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                <span>
                  Staff can inspect prices and stock. Only an Admin (Owner) can modify store settings.
                </span>
              </div>
            )}

            {/* App Settings & Theme Card */}
            <div className="bg-white rounded-2xl border border-[#D5E0EC] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Palette className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                  <div>
                    <h3 className="text-base font-bold text-[#132B45]">
                      App Settings &amp; Theme
                    </h3>
                    <p className="text-xs text-[#4E657E]">
                      Change your display theme or set the default theme for all customers.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onOpenAppSettings}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-xs font-semibold text-[#132B45] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#1D4B7A]" />
                  Open App Settings
                </button>
              </div>

              {isOwner && (
                <div className="pt-3 border-t border-[#EAF0F6] space-y-2">
                  <label
                    htmlFor="store-default-theme"
                    className="block text-xs font-semibold text-[#132B45]"
                  >
                    Official Store Default Theme
                  </label>
                  <select
                    id="store-default-theme"
                    value={draftConfig.defaultTheme || 'classic'}
                    onChange={async (e) => {
                      const nextTheme = e.target.value as AppThemeId;
                      const nextConfig: StoreConfig = {
                        ...draftConfig,
                        defaultTheme: nextTheme,
                      };
                      setDraftConfig(nextConfig);
                      setSavingSettings(true);
                      const result = await saveStoreConfigToFirestore(nextConfig);
                      setSavingSettings(false);
                      setSettingsFeedback(
                        result.cloudSaved
                          ? {
                              text: 'Default store theme updated in Firestore.',
                              isError: false,
                            }
                          : {
                              text:
                                result.error ||
                                'Unable to update default store theme in Firestore.',
                              isError: true,
                            }
                      );
                    }}
                    className="w-full sm:w-72 min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-medium text-[#132B45]"
                  >
                    {APP_THEMES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {t.subtitle}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-[#D5E0EC] p-5 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-[#132B45]">
                  Store Open Status
                </h3>
                <p className="text-xs text-[#4E657E] mt-0.5">
                  {draftConfig.isStoreOpen
                    ? 'Shopkeepers can place new wholesale orders.'
                    : 'Store is closed. Ordering is paused.'}
                </p>
              </div>

              <button
                type="button"
                disabled={!isOwner || savingSettings}
                onClick={async () => {
                  const nextConfig: StoreConfig = {
                    ...draftConfig,
                    isStoreOpen: !draftConfig.isStoreOpen,
                  };
                  setDraftConfig(nextConfig);
                  setSavingSettings(true);
                  const result = await saveStoreConfigToFirestore(nextConfig);
                  setSavingSettings(false);
                  setSettingsFeedback(
                    result.cloudSaved
                      ? {
                          text: `Store is now ${
                            nextConfig.isStoreOpen ? 'OPEN' : 'CLOSED'
                          } (synced).`,
                          isError: false,
                        }
                      : {
                          text:
                            result.error ||
                            'Unable to update store status in Firestore.',
                          isError: true,
                        }
                  );
                }}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:bg-[#CBD5E1] disabled:text-[#475569] whitespace-nowrap ${
                  draftConfig.isStoreOpen
                    ? 'bg-[#166534] hover:bg-[#14532D] text-white'
                    : 'bg-[#991B1B] hover:bg-[#7F1D1D] text-white'
                }`}
              >
                {draftConfig.isStoreOpen ? 'Store Open' : 'Store Closed'}
              </button>
            </div>

            <div className="space-y-3">
              <h3 className="text-base font-bold text-[#132B45]">
                Wholesale Prices &amp; Stock
              </h3>

              {PRODUCT_ORDER.map((id) => {
                const p = draftConfig.products[id];
                return (
                  <div
                    key={id}
                    className="bg-white rounded-2xl border border-[#D5E0EC] p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#132B45]">{p.name}</span>
                      <span className="text-xs text-[#4E657E]">
                        Unit: {p.unit}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs text-[#4E657E] mb-1">
                          Base Price (₹)
                        </label>
                        <input
                          type="number"
                          min={1}
                          disabled={!isOwner}
                          value={p.price}
                          onChange={(e) =>
                            updateProductField(id, 'price', e.target.value)
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono tabular-nums text-[#132B45] disabled:opacity-60"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-[#4E657E] mb-1">
                          Bulk Price (₹)
                        </label>
                        <input
                          type="number"
                          min={1}
                          disabled={!isOwner}
                          value={p.bulkPrice}
                          onChange={(e) =>
                            updateProductField(id, 'bulkPrice', e.target.value)
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono tabular-nums text-[#132B45] disabled:opacity-60"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-[#4E657E] mb-1">
                          Bulk Min Cups
                        </label>
                        <input
                          type="number"
                          min={1}
                          disabled={!isOwner}
                          value={p.bulkMinQty}
                          onChange={(e) =>
                            updateProductField(id, 'bulkMinQty', e.target.value)
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono tabular-nums text-[#132B45] disabled:opacity-60"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-[#4E657E] mb-1">
                          Stock (cups)
                        </label>
                        <input
                          type="number"
                          min={0}
                          disabled={!isOwner}
                          value={p.stock}
                          onChange={(e) =>
                            updateProductField(id, 'stock', e.target.value)
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono tabular-nums text-[#132B45] disabled:opacity-60"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-white rounded-2xl border border-[#D5E0EC] p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#132B45] mb-1.5">
                  UPI Display Name
                </label>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={draftConfig.upiName}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      upiName: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#132B45] mb-1.5">
                  Merchant UPI ID
                </label>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={draftConfig.upiId}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      upiId: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono text-[#132B45] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#132B45] mb-1.5">
                  Order WhatsApp Number
                </label>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={draftConfig.whatsappNumber}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      whatsappNumber: e.target.value,
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono text-[#132B45] disabled:opacity-60"
                />
              </div>
            </div>

            {settingsFeedback && (
              <p
                role={settingsFeedback.isError ? 'alert' : 'status'}
                className={`text-xs font-medium rounded-xl px-4 py-3 border break-words ${
                  settingsFeedback.isError
                    ? 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                    : 'text-[#166534] bg-white border-[#D5E0EC]'
                }`}
              >
                {settingsFeedback.text}
              </p>
            )}

            {isOwner && (
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {savingSettings
                  ? 'Saving Settings...'
                  : 'Save Settings to Firestore'}
              </button>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
