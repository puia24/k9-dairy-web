import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  MessageCircle,
  Package,
  Printer,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  DairyOrder,
  SalesRecord,
  StoreConfig,
  WholesaleUser,
} from '../types';
import {
  buildSalesRecordFromOrder,
  cancelOrderInFirestore,
  hideOrderForCustomer,
  loadCustomerHiddenOrderIds,
  normalizeIdentifier,
  subscribeLiveOrders,
  subscribeSalesRecords,
} from '../lib/firebase';
import { downloadDeliveryMemo, printDeliveryMemo } from '../lib/memo';
import { PushPermissionState } from '../lib/notifications';
import { BrandLogo } from './BrandLogo';
import {
  buildWhatsAppOrderUrl,
  formatINR,
  formatShortDateTime,
} from '../lib/pricing';

export const MY_ORDER_IDS_KEY = 'k9_dairy_my_order_ids';
export const SHOP_PROFILE_KEY = 'k9_dairy_shop_profile';

export function loadSavedOrderIds(): string[] {
  try {
    const raw = localStorage.getItem(MY_ORDER_IDS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function removeSavedOrderId(orderId: string) {
  try {
    const next = loadSavedOrderIds().filter((id) => id !== orderId);
    localStorage.setItem(MY_ORDER_IDS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

export function loadSavedShopPhone(): string {
  try {
    const raw = localStorage.getItem(SHOP_PROFILE_KEY);
    if (!raw) return '';
    return (JSON.parse(raw) as { phone?: string }).phone || '';
  } catch {
    return '';
  }
}

interface MyOrdersPanelProps {
  config: StoreConfig;
  activePhone: string;
  customerUser?: WholesaleUser | null;
  orders?: DairyOrder[];
  salesRecords?: SalesRecord[];
  pushPermission?: PushPermissionState;
  onEnablePush?: () => void;
  onBackToCatalog?: () => void;
  onHiddenOrderChange?: () => void;
}

export function MyOrdersPanel({
  config,
  activePhone,
  customerUser = null,
  orders: externalOrders,
  salesRecords: externalSalesRecords,
  pushPermission = 'default',
  onEnablePush,
  onBackToCatalog,
  onHiddenOrderChange,
}: MyOrdersPanelProps) {
  const [internalOrders, setInternalOrders] = useState<DairyOrder[]>([]);
  const [internalSalesRecords, setInternalSalesRecords] = useState<
    SalesRecord[]
  >([]);
  const [lookupPhone, setLookupPhone] = useState(
    () => customerUser?.phone || activePhone || loadSavedShopPhone()
  );
  const [hiddenOrderIds, setHiddenOrderIds] = useState<string[]>(() =>
    loadCustomerHiddenOrderIds()
  );
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [downloadingMemoId, setDownloadingMemoId] = useState<string | null>(
    null
  );
  const [previewMemo, setPreviewMemo] = useState<SalesRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const nextPhone = customerUser?.phone || activePhone;
    if (nextPhone) {
      setLookupPhone(nextPhone);
    }
  }, [activePhone, customerUser]);

  useEffect(() => {
    if (externalOrders) return;
    const unsubscribe = subscribeLiveOrders(
      (list) => {
        setInternalOrders(list);
        setActionError(null);
      },
      (errMessage) => {
        setActionError(errMessage);
      }
    );
    return () => unsubscribe();
  }, [externalOrders]);

  useEffect(() => {
    if (externalSalesRecords) return;
    const unsubscribe = subscribeSalesRecords(
      (list) => setInternalSalesRecords(list),
      () => {}
    );
    return () => unsubscribe();
  }, [externalSalesRecords]);

  const allOrders = externalOrders ?? internalOrders;
  const allSalesRecords = externalSalesRecords ?? internalSalesRecords;
  const savedIds = loadSavedOrderIds();
  const normPhone = normalizeIdentifier(lookupPhone);
  const normCustomerPhone = customerUser?.phone
    ? normalizeIdentifier(customerUser.phone)
    : '';
  const hiddenSet = new Set(hiddenOrderIds);

  const matchesCustomer = (item: {
    orderId: string;
    userId?: string;
    phone: string;
  }) => {
    if (hiddenSet.has(item.orderId)) return false;
    if (savedIds.includes(item.orderId)) return true;
    if (customerUser && item.userId && item.userId === customerUser.id)
      return true;
    if (
      normCustomerPhone.length >= 10 &&
      normalizeIdentifier(item.phone) === normCustomerPhone
    ) {
      return true;
    }
    if (normPhone.length >= 10 && normalizeIdentifier(item.phone) === normPhone) {
      return true;
    }
    return false;
  };

  const customerOrders = allOrders.filter(matchesCustomer);
  const activeOrders = customerOrders.filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled'
  );

  // Merge salesRecords + any in-flight delivered orders from active collection
  const salesById = new Map<string, SalesRecord>();
  for (const r of allSalesRecords) {
    if (matchesCustomer(r)) {
      salesById.set(r.orderId, r);
    }
  }
  for (const o of customerOrders) {
    if (o.status === 'delivered' && !salesById.has(o.orderId)) {
      salesById.set(o.orderId, buildSalesRecordFromOrder(o));
    }
  }

  const deliveredMemos = Array.from(salesById.values()).sort(
    (a, b) =>
      (b.deliveredAtMs || b.createdAtMs || 0) -
      (a.deliveredAtMs || a.createdAtMs || 0)
  );

  const handleCancelOrder = async (order: DairyOrder) => {
    setBusyId(order.orderId);
    setActionError(null);
    try {
      const res = await cancelOrderInFirestore(
        order.orderId,
        `${order.customerName} (Shopkeeper)`,
        order.docId
      );
      if (!res.cloudSaved && res.error) {
        setActionError(res.error);
      }
    } finally {
      setBusyId(null);
      setConfirmCancelId(null);
    }
  };

  const handleDeleteFromHistory = (orderId: string) => {
    hideOrderForCustomer(orderId);
    removeSavedOrderId(orderId);
    setHiddenOrderIds(loadCustomerHiddenOrderIds());
    setConfirmDeleteId(null);
    if (previewMemo?.orderId === orderId) {
      setPreviewMemo(null);
    }
    onHiddenOrderChange?.();
  };

  const handleDownloadMemo = async (record: SalesRecord) => {
    setDownloadingMemoId(record.orderId);
    try {
      await downloadDeliveryMemo(record);
    } finally {
      setDownloadingMemoId(null);
    }
  };

  return (
    <section id="my-orders" className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#132B45]">
            My Wholesale Orders
          </h2>
          <p className="mt-1 text-sm text-[#4E657E]">
            Live delivery updates &amp; downloadable delivery memos from K9 Dairy Delights.
          </p>
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor="track-phone" className="sr-only">
            Track orders by phone number
          </label>
          <input
            id="track-phone"
            type="tel"
            inputMode="tel"
            value={lookupPhone}
            onChange={(e) => setLookupPhone(e.target.value)}
            placeholder="Filter by 10-digit phone"
            className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#D5E0EC] bg-white text-sm sm:text-xs font-mono text-[#132B45] placeholder:text-[#4E657E]/60 focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
          />
        </div>
      </div>

      {/* Customer Push Notification Opt-in Banner */}
      {onEnablePush && pushPermission !== 'unsupported' && (
        <div className="rounded-2xl border border-[#D5E0EC] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#132B45] min-w-0 flex-1">
            {pushPermission === 'granted' ? (
              <BellRing className="w-4 h-4 text-[#166534] shrink-0" />
            ) : (
              <Bell className="w-4 h-4 text-[#1D4B7A] shrink-0" />
            )}
            <span className="break-words">
              {pushPermission === 'granted'
                ? 'Push alerts active — you will be notified as soon as Admin confirms your delivery time.'
                : pushPermission === 'denied'
                ? 'Browser notifications are blocked in your browser settings. Live updates still show here.'
                : 'Turn on push notifications to get alerted when K9 Dairy responds to your order.'}
            </span>
          </div>

          {pushPermission === 'default' && (
            <button
              type="button"
              onClick={onEnablePush}
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] active:bg-[#153A60] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Enable Push Alerts
            </button>
          )}
        </div>
      )}

      {actionError && (
        <p
          role="alert"
          className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3 break-words"
        >
          {actionError}
        </p>
      )}

      {activeOrders.length === 0 && deliveredMemos.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#D5E0EC] p-8 sm:p-10 text-center space-y-4">
          <Package className="w-8 h-8 mx-auto text-[#4E657E]/50" />
          <div>
            <p className="text-sm font-medium text-[#132B45]">
              No orders shown yet
            </p>
            <p className="mt-1 text-xs text-[#4E657E]">
              Orders you place (or matching your mobile number above) will appear here with live delivery updates and downloadable memos.
            </p>
          </div>
          {onBackToCatalog && (
            <button
              type="button"
              onClick={onBackToCatalog}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] active:bg-[#153A60] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Go to Wholesale Catalog
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Active Orders */}
          {activeOrders.length > 0 && (
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-[#132B45] uppercase tracking-wide">
                Active Orders ({activeOrders.length})
              </h3>
              {activeOrders.map((order) => {
                const canCancel =
                  (order.status === 'pending' || order.status === 'confirmed') &&
                  !order.cashCollected;
                const isBusy = busyId === order.orderId;

                return (
                  <article
                    key={order.orderId}
                    className="bg-white rounded-2xl border border-[#D5E0EC] p-4 sm:p-5 space-y-3 min-w-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#4E657E] tabular-nums">
                          <span className="font-mono font-semibold text-[#132B45]">
                            #{order.orderId}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDateTime(order.createdAt)}</span>
                        </div>

                        <p
                          className={`mt-1 text-sm font-bold capitalize ${
                            order.status === 'confirmed'
                              ? 'text-[#166534]'
                              : 'text-[#1D4B7A]'
                          }`}
                        >
                          Status: {order.status}
                        </p>
                      </div>

                      <div className="text-right tabular-nums shrink-0">
                        <p className="text-lg font-bold text-[#132B45]">
                          {formatINR(order.totalAmount)}
                        </p>
                        <p className="text-xs text-[#4E657E]">
                          {order.totalCups} cups
                        </p>
                      </div>
                    </div>

                    {order.scheduledDeliveryDate &&
                      order.scheduledDeliveryTime && (
                        <div className="rounded-xl bg-[#FAF5E9] border border-[#E5DAC1] px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-[#132B45] font-medium">
                          <CalendarClock className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                          <span className="break-words">
                            Delivery Scheduled: {order.scheduledDeliveryDate} ·{' '}
                            {order.scheduledDeliveryTime}
                          </span>
                        </div>
                      )}

                    <div className="pt-2 border-t border-[#EAF0F6] text-xs text-[#132B45] space-y-1 tabular-nums">
                      {order.items.map((item) => (
                        <div
                          key={item.productId}
                          className="flex justify-between gap-2"
                        >
                          <span className="min-w-0 break-words">
                            {item.name} × {item.quantity} (
                            {formatINR(item.unitPrice)}/cup)
                            {item.originalQuantity !== undefined &&
                            item.originalQuantity !== item.quantity ? (
                              <span className="ml-1.5 text-[11px] text-[#B45309] font-medium">
                                (ordered {item.originalQuantity})
                              </span>
                            ) : null}
                          </span>
                          <span className="font-medium shrink-0">
                            {formatINR(item.lineTotal)}
                          </span>
                        </div>
                      ))}
                      {order.itemsAdjustedAt && (
                        <p className="pt-1 text-[11px] font-medium text-[#B45309]">
                          Order quantity adjusted based on available stock
                          {order.itemsAdjustedBy
                            ? ` (${order.itemsAdjustedBy})`
                            : ''}
                          .
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#EAF0F6] flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={buildWhatsAppOrderUrl(order, config.whatsappNumber)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-xs font-semibold text-[#166534] inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp Summary
                      </a>

                      <div className="ml-auto flex flex-wrap items-center gap-2">
                        {canCancel &&
                          (confirmCancelId === order.orderId ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleCancelOrder(order)}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] disabled:bg-[#E2E8F0] disabled:text-[#475569] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {isBusy ? 'Cancelling...' : 'Confirm Cancel'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmCancelId(null)}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#F6F9FC] text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setConfirmCancelId(order.orderId);
                              }}
                              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Cancel Order
                            </button>
                          ))}

                        {confirmDeleteId === order.orderId ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteFromHistory(order.orderId)
                              }
                              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#F6F9FC] text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                            >
                              Keep
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmCancelId(null);
                              setConfirmDeleteId(order.orderId);
                            }}
                            aria-label={`Delete order ${order.orderId} from history`}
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

          {/* Delivered Orders & Downloadable Memos */}
          {deliveredMemos.length > 0 && (
            <div id="delivered-memos" className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#132B45] uppercase tracking-wide">
                  Delivered Orders &amp; Memos ({deliveredMemos.length})
                </h3>
                <p className="text-xs text-[#4E657E] mt-0.5">
                  Download your official K9 Dairy delivery memo after each completed delivery.
                </p>
              </div>

              {deliveredMemos.map((record) => {
                const isDownloading = downloadingMemoId === record.orderId;

                return (
                  <article
                    key={record.orderId}
                    className="bg-white rounded-2xl border border-[#D5E0EC] p-4 sm:p-5 space-y-3 min-w-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#4E657E] tabular-nums">
                          <span className="font-mono font-semibold text-[#132B45]">
                            #{record.orderId}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Delivered{' '}
                            {formatShortDateTime(
                              record.deliveredAt || record.createdAt
                            )}
                          </span>
                        </div>

                        <p className="mt-1 text-sm font-bold text-[#166534] inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>
                            Delivered{record.cashCollected ? ' & Paid' : ''}
                          </span>
                        </p>
                      </div>

                      <div className="text-right tabular-nums shrink-0">
                        <p className="text-lg font-bold text-[#132B45]">
                          {formatINR(record.totalAmount)}
                        </p>
                        <p className="text-xs text-[#4E657E]">
                          {record.totalCups} cups
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#EAF0F6] text-xs text-[#132B45] space-y-1 tabular-nums">
                      {record.items.map((item) => (
                        <div
                          key={item.productId}
                          className="flex justify-between gap-2"
                        >
                          <span className="min-w-0 break-words">
                            {item.name} × {item.quantity} (
                            {formatINR(item.unitPrice)}/cup)
                          </span>
                          <span className="font-medium shrink-0">
                            {formatINR(item.lineTotal)}
                          </span>
                        </div>
                      ))}
                      {record.bulkSavings > 0 && (
                        <div className="flex justify-between text-[#166534] font-medium pt-1">
                          <span>20+ Cup Bulk Savings</span>
                          <span>-{formatINR(record.bulkSavings)}</span>
                        </div>
                      )}
                    </div>

                    {record.cashCollectedBy && (
                      <p className="text-xs text-[#4E657E]">
                        Confirmed by {record.cashCollectedBy}
                      </p>
                    )}

                    <div className="pt-3 border-t border-[#EAF0F6] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => printDeliveryMemo(record)}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] active:bg-[#153A60] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Print A5 Memo
                        </button>

                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={() => handleDownloadMemo(record)}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] disabled:opacity-60 text-[#132B45] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5 text-[#1D4B7A]" />
                          {isDownloading ? 'Preparing...' : 'Download PNG'}
                        </button>

                        <button
                          type="button"
                          onClick={() => setPreviewMemo(record)}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-[#132B45] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#1D4B7A]" />
                          Preview
                        </button>
                      </div>

                      <div className="ml-auto flex items-center gap-2">
                        {confirmDeleteId === record.orderId ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteFromHistory(record.orderId)
                              }
                              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#F6F9FC] text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                            >
                              Keep
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmCancelId(null);
                              setConfirmDeleteId(record.orderId);
                            }}
                            aria-label={`Hide memo ${record.orderId}`}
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

      {/* Delivery Memo Preview Modal */}
      {previewMemo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Delivery Memo Preview"
          className="fixed inset-0 z-50 bg-[#132B45]/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-3xl border border-[#D5E0EC] max-w-lg w-full overflow-hidden shadow-xl">
            <div className="bg-[#1D4B7A] px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-3 min-w-0">
                <BrandLogo className="w-10 h-10 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs text-[#D5E0EC] font-semibold uppercase tracking-wide">
                    Official Delivery Memo
                  </p>
                  <h3 className="font-display text-lg font-bold text-[#FAF5E9] truncate">
                    K9 Dairy Delights · #{previewMemo.orderId}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewMemo(null)}
                aria-label="Close memo preview"
                className="min-h-[36px] min-w-[36px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs sm:text-sm">
              <div className="rounded-xl bg-[#FAF5E9] border border-[#E5DAC1] p-3.5 space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-[#4E657E]">Shop</span>
                  <span className="font-bold text-[#132B45] text-right">
                    {previewMemo.customerName}
                    {previewMemo.ownerName ? ` (${previewMemo.ownerName})` : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#4E657E]">Address / Phone</span>
                  <span className="font-medium text-[#132B45] text-right">
                    {previewMemo.deliveryAddress} · {previewMemo.phone}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#4E657E]">Delivered On</span>
                  <span className="font-medium text-[#132B45] text-right">
                    {formatShortDateTime(
                      previewMemo.deliveredAt || previewMemo.createdAt
                    )}
                  </span>
                </div>
              </div>

              <div className="space-y-2 tabular-nums">
                {previewMemo.items.map((item) => (
                  <div
                    key={item.productId}
                    className="flex justify-between gap-2 pb-1.5 border-b border-[#EAF0F6]"
                  >
                    <div>
                      <p className="font-semibold text-[#132B45]">
                        {item.name} × {item.quantity}
                      </p>
                      <p className="text-xs text-[#4E657E]">
                        {formatINR(item.unitPrice)}/cup
                        {item.bulkApplied ? ' · 20+ Bulk Rate' : ''}
                      </p>
                    </div>
                    <span className="font-bold text-[#132B45]">
                      {formatINR(item.lineTotal)}
                    </span>
                  </div>
                ))}

                {previewMemo.bulkSavings > 0 && (
                  <div className="flex justify-between text-xs font-semibold text-[#166534]">
                    <span>Wholesale Bulk Savings</span>
                    <span>-{formatINR(previewMemo.bulkSavings)}</span>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-[#1D4B7A] text-white px-4 py-3 flex items-center justify-between tabular-nums">
                <span className="text-xs font-semibold text-[#FAF5E9]">
                  TOTAL ({previewMemo.totalCups} CUPS) ·{' '}
                  {previewMemo.cashCollected ? 'PAID' : 'DELIVERED'}
                </span>
                <span className="text-lg font-bold">
                  {formatINR(previewMemo.totalAmount)}
                </span>
              </div>

              {previewMemo.cashCollectedBy && (
                <p className="text-xs text-[#4E657E]">
                  Confirmed by {previewMemo.cashCollectedBy}
                </p>
              )}

              <div className="pt-2 grid grid-cols-2 gap-6 items-end text-[11px] text-[#4E657E]">
                <div className="text-center">
                  <div className="h-11" />
                  <div className="border-t border-[#94A3B8] pt-1 font-semibold text-center">
                    Receiver Signature
                  </div>
                </div>
                <div className="text-center">
                  <div className="h-11 flex items-end justify-center pb-0.5">
                    <div className="k9-qr-frame bg-white rounded px-1.5 inline-flex items-end justify-center">
                      <img
                        src="/assets/aistudio/My_Signature_Final_ccfe4f8f.png"
                        alt="Authorized Signature"
                        className="max-h-11 w-auto object-contain"
                      />
                    </div>
                  </div>
                  <div className="border-t border-[#94A3B8] pt-1 font-semibold text-center">
                    K9 Dairy Delights · Authorized
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPreviewMemo(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D5E0EC] bg-white text-xs font-semibold text-[#132B45] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={downloadingMemoId === previewMemo.orderId}
                  onClick={() => handleDownloadMemo(previewMemo)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] hover:bg-[#F4E8CF] text-[#132B45] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#1D4B7A]" />
                  {downloadingMemoId === previewMemo.orderId
                    ? 'Downloading...'
                    : 'Download PNG'}
                </button>
                <button
                  type="button"
                  onClick={() => printDeliveryMemo(previewMemo)}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print A5 Memo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
