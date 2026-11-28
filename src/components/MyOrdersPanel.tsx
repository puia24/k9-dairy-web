import { useEffect, useState } from 'react';
import { CalendarClock, MessageCircle, Package, XCircle } from 'lucide-react';
import { DairyOrder, StoreConfig } from '../types';
import {
  cancelOrderInFirestore,
  normalizeIdentifier,
  subscribeLiveOrders,
} from '../lib/firebase';
import {
  buildWhatsAppOrderUrl,
  formatINR,
  formatShortDateTime,
} from '../lib/pricing';

const MY_ORDER_IDS_KEY = 'k9_dairy_my_order_ids';
const SHOP_PROFILE_KEY = 'k9_dairy_shop_profile';

function loadSavedOrderIds(): string[] {
  try {
    const raw = localStorage.getItem(MY_ORDER_IDS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function loadSavedPhone(): string {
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
}

export function MyOrdersPanel({ config, activePhone }: MyOrdersPanelProps) {
  const [allOrders, setAllOrders] = useState<DairyOrder[]>([]);
  const [lookupPhone, setLookupPhone] = useState(
    () => activePhone || loadSavedPhone()
  );
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (activePhone) {
      setLookupPhone(activePhone);
    }
  }, [activePhone]);

  useEffect(() => {
    const unsubscribe = subscribeLiveOrders((list) => {
      setAllOrders(list);
    });
    return () => unsubscribe();
  }, []);

  const savedIds = loadSavedOrderIds();
  const normPhone = normalizeIdentifier(lookupPhone);

  const visibleOrders = allOrders.filter((o) => {
    if (savedIds.includes(o.orderId)) return true;
    if (normPhone.length >= 10 && normalizeIdentifier(o.phone) === normPhone) {
      return true;
    }
    return false;
  });

  const handleCancelOrder = async (order: DairyOrder) => {
    setBusyId(order.orderId);
    await cancelOrderInFirestore(
      order.orderId,
      `${order.customerName} (Shopkeeper)`
    );
    setBusyId(null);
    setConfirmCancelId(null);
  };

  return (
    <section id="my-orders" className="scroll-mt-20 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-[#132B45]">
            My Wholesale Orders
          </h2>
          <p className="mt-1 text-sm text-[#4E657E]">
            Check live delivery date &amp; time updates or cancel active orders.
          </p>
        </div>

        <div className="sm:w-64">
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
            className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#D5E0EC] bg-white text-xs font-mono text-[#132B45] placeholder:text-[#4E657E]/60 focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
          />
        </div>
      </div>

      {visibleOrders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#D5E0EC] p-10 text-center">
          <Package className="w-8 h-8 mx-auto text-[#4E657E]/50" />
          <p className="mt-3 text-sm font-medium text-[#132B45]">
            No orders shown yet
          </p>
          <p className="mt-1 text-xs text-[#4E657E]">
            Orders you place here (or matching your mobile number above) will appear with live delivery schedules.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleOrders.map((order) => {
            const canCancel =
              (order.status === 'pending' || order.status === 'confirmed') &&
              !order.cashCollected;

            const statusColor =
              order.status === 'cancelled'
                ? 'text-[#991B1B]'
                : order.status === 'delivered' || order.status === 'confirmed'
                ? 'text-[#166534]'
                : 'text-[#1D4B7A]';

            return (
              <article
                key={order.orderId}
                className="bg-white rounded-2xl border border-[#D5E0EC] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#4E657E] tabular-nums">
                      <span className="font-mono font-semibold text-[#132B45]">
                        #{order.orderId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatShortDateTime(order.createdAt)}</span>
                    </div>

                    <p className={`mt-1 text-sm font-bold capitalize ${statusColor}`}>
                      Status: {order.status}
                    </p>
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

                {order.scheduledDeliveryDate &&
                  order.scheduledDeliveryTime &&
                  order.status !== 'cancelled' && (
                    <div className="rounded-xl bg-[#FAF5E9] border border-[#E5DAC1] px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-[#132B45] font-medium">
                      <CalendarClock className="w-4 h-4 text-[#1D4B7A] shrink-0" />
                      <span>
                        Delivery Scheduled: {order.scheduledDeliveryDate} ·{' '}
                        {order.scheduledDeliveryTime}
                      </span>
                    </div>
                  )}

                <div className="pt-2 border-t border-[#EAF0F6] text-xs text-[#132B45] space-y-1 tabular-nums">
                  {order.items.map((item) => (
                    <div key={item.productId} className="flex justify-between">
                      <span>
                        {item.name} × {item.quantity} ({formatINR(item.unitPrice)}/cup)
                      </span>
                      <span className="font-medium">
                        {formatINR(item.lineTotal)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-[#EAF0F6] flex flex-wrap items-center justify-between gap-2">
                  {order.status !== 'cancelled' ? (
                    <a
                      href={buildWhatsAppOrderUrl(order, config.whatsappNumber)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-xs font-semibold text-[#166534] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp Summary
                    </a>
                  ) : (
                    <span className="text-xs text-[#991B1B]">
                      Cancelled by {order.cancelledBy || 'User'}
                    </span>
                  )}

                  {canCancel && (
                    <div className="ml-auto flex items-center gap-2">
                      {confirmCancelId === order.orderId ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === order.orderId}
                            onClick={() => handleCancelOrder(order)}
                            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#991B1B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            {busyId === order.orderId
                              ? 'Cancelling...'
                              : 'Confirm Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D5E0EC] bg-white text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                          >
                            Keep
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(order.orderId)}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel Order
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
