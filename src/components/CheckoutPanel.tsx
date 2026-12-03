import { FormEvent, useState } from 'react';
import {
  Check,
  MessageCircle,
  Banknote,
  ShoppingBag,
  ArrowRight,
  RotateCcw,
  XCircle,
  MapPin,
  UserCheck,
  LogIn,
} from 'lucide-react';
import { DairyOrder, ProductId, StoreConfig, WholesaleUser } from '../types';
import {
  buildWhatsAppOrderUrl,
  computeOrderSummary,
  formatINR,
  generateOrderId,
} from '../lib/pricing';
import {
  authenticateWholesaleUser,
  cancelOrderInFirestore,
  loginCustomerByPhoneOrEmail,
  placeOrderInFirestore,
} from '../lib/firebase';

const SHOP_PROFILE_KEY = 'k9_dairy_shop_profile';
const MY_ORDER_IDS_KEY = 'k9_dairy_my_order_ids';

interface SavedShopProfile {
  shopName: string;
  ownerName: string;
  phone: string;
  email: string;
  veng: string;
  locationUrl: string;
}

function loadShopProfile(): SavedShopProfile {
  try {
    const raw = localStorage.getItem(SHOP_PROFILE_KEY);
    if (raw) return JSON.parse(raw) as SavedShopProfile;
  } catch {
    // Ignore
  }
  return {
    shopName: '',
    ownerName: '',
    phone: '',
    email: '',
    veng: '',
    locationUrl: '',
  };
}

function saveShopProfile(profile: SavedShopProfile) {
  try {
    localStorage.setItem(SHOP_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore
  }
}

function recordLocalOrderId(orderId: string) {
  try {
    const raw = localStorage.getItem(MY_ORDER_IDS_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const next = [orderId, ...list.filter((id) => id !== orderId)].slice(0, 50);
    localStorage.setItem(MY_ORDER_IDS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

interface CheckoutPanelProps {
  quantities: Record<ProductId, number>;
  config: StoreConfig;
  customerUser: WholesaleUser | null;
  onCustomerLoggedIn: (user: WholesaleUser) => void;
  onCustomerLogout: () => void;
  onResetCart: () => void;
  onUpdateQuantity: (id: ProductId, qty: number) => void;
  onOrderActivity: (phone: string) => void;
  onViewMyOrders?: () => void;
}

export function CheckoutPanel({
  quantities,
  config,
  customerUser,
  onCustomerLoggedIn,
  onCustomerLogout,
  onResetCart,
  onUpdateQuantity,
  onOrderActivity,
  onViewMyOrders,
}: CheckoutPanelProps) {
  const summary = computeOrderSummary(quantities, config);
  const initialProfile = loadShopProfile();

  // Quick login state (when customerUser is null)
  const [quickIdentifier, setQuickIdentifier] = useState('');
  const [quickLoggingIn, setQuickLoggingIn] = useState(false);
  const [quickLoginError, setQuickLoginError] = useState<string | null>(null);

  // First-time registration & order form state (hidden completely once logged in)
  const [shopName, setShopName] = useState(initialProfile.shopName);
  const [ownerName, setOwnerName] = useState(initialProfile.ownerName);
  const [phone, setPhone] = useState(initialProfile.phone);
  const [email, setEmail] = useState(initialProfile.email);
  const [deliveryAddress, setDeliveryAddress] = useState(initialProfile.veng);
  const [locationUrl, setLocationUrl] = useState(initialProfile.locationUrl);
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<DairyOrder | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const handleQuickLogin = async (e: FormEvent) => {
    e.preventDefault();
    setQuickLoginError(null);
    setQuickLoggingIn(true);
    const res = await loginCustomerByPhoneOrEmail(quickIdentifier);
    setQuickLoggingIn(false);

    if (res.ok && res.user) {
      onCustomerLoggedIn(res.user);
      return;
    }

    if (res.notFound) {
      const trimmed = quickIdentifier.trim();
      if (trimmed.includes('@')) {
        setEmail(trimmed);
      } else {
        setPhone(trimmed.replace(/\D/g, '').slice(-10));
      }
      setQuickLoginError(
        res.message || 'Not registered yet. Enter your shop details below.'
      );
      return;
    }

    setQuickLoginError(res.message || 'Unable to log in.');
  };

  const handleShareLocation = () => {
    setLocationNote(null);
    if (!navigator.geolocation) {
      setLocationNote(
        'GPS not supported on this browser. You can paste a Google Maps link.'
      );
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setLocationUrl(`https://maps.google.com/?q=${lat},${lng}`);
        setLocating(false);
        setLocationNote('GPS location attached.');
      },
      () => {
        setLocating(false);
        setLocationNote(
          'Unable to get GPS. You can still place your order without it.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const submitOrderForUser = async (user: WholesaleUser) => {
    for (const item of summary.items) {
      const available = config.products[item.productId]?.stock ?? 0;
      if (available <= 0) {
        setFormError(
          `${item.name} is currently out of stock. Please update your cart.`
        );
        return;
      }
      if (item.quantity > available) {
        setFormError(
          `Requested quantity for ${item.name} exceeds available stock. Please adjust quantity.`
        );
        return;
      }
    }

    saveShopProfile({
      shopName: user.shopName,
      ownerName: user.ownerName,
      phone: user.phone,
      email: user.email || '',
      veng: user.address,
      locationUrl: user.locationUrl || '',
    });

    const now = Date.now();
    const orderId = generateOrderId();
    const newOrder: DairyOrder = {
      orderId,
      userId: user.id,
      customerName: user.shopName,
      ...(user.ownerName ? { ownerName: user.ownerName } : {}),
      phone: user.phone,
      deliveryAddress: user.address,
      ...(user.locationUrl ? { locationUrl: user.locationUrl } : {}),
      paymentMode: 'COD',
      items: summary.items,
      totalCups: summary.totalCups,
      subtotalRegular: summary.subtotalRegular,
      bulkSavings: summary.bulkSavings,
      totalAmount: summary.totalAmount,
      status: 'pending',
      cashCollected: false,
      createdAt: new Date(now).toISOString(),
      createdAtMs: now,
    };

    const res = await placeOrderInFirestore(newOrder);
    if (!res.cloudSaved) {
      setFormError(
        res.error || 'Unable to place order in Firebase Firestore.'
      );
      return;
    }

    recordLocalOrderId(orderId);
    onOrderActivity(user.phone);

    setPlacedOrder(newOrder);
    setConfirmCancel(false);
    onResetCart();
  };

  const handleLoggedInOrderSubmit = async () => {
    if (!customerUser) return;
    setFormError(null);

    if (!config.isStoreOpen) {
      setFormError(
        'Store is currently closed. Please check back when dispatch opens.'
      );
      return;
    }

    if (summary.items.length === 0) {
      setFormError('Add at least 1 cup from the wholesale catalog above.');
      return;
    }

    setSubmitting(true);
    await submitOrderForUser(customerUser);
    setSubmitting(false);
  };

  const handleGuestRegisterAndSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!config.isStoreOpen) {
      setFormError(
        'Store is currently closed. Please check back when dispatch opens.'
      );
      return;
    }

    if (summary.items.length === 0) {
      setFormError('Add at least 1 cup from the wholesale catalog above.');
      return;
    }

    const cleanShop = shopName.trim();
    const cleanOwner = ownerName.trim();
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const cleanAddress = deliveryAddress.trim();

    if (cleanShop.length < 2) {
      setFormError('Please enter your shop name (Dawr hming).');
      return;
    }
    if (cleanPhone.length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (cleanAddress.length < 3) {
      setFormError('Please enter your locality / Veng and delivery address.');
      return;
    }

    setSubmitting(true);

    // Save customer to Admin Portal (wholesaleUsers) & log them in automatically
    const authRes = await authenticateWholesaleUser({
      shopName: cleanShop,
      ownerName: cleanOwner,
      phone: cleanPhone,
      email: email.trim(),
      address: cleanAddress,
      locationUrl: locationUrl.trim(),
    });

    if (!authRes.ok || !authRes.user) {
      setFormError(authRes.message || 'Unable to register customer account.');
      setSubmitting(false);
      return;
    }

    onCustomerLoggedIn(authRes.user);
    await submitOrderForUser(authRes.user);
    setSubmitting(false);
  };

  const handleCancelJustPlaced = async () => {
    if (!placedOrder) return;
    setFormError(null);
    setCancelling(true);
    const res = await cancelOrderInFirestore(
      placedOrder.orderId,
      `${placedOrder.customerName} (Shopkeeper)`
    );
    setCancelling(false);
    setConfirmCancel(false);
    if (!res.cloudSaved) {
      setFormError(res.error || 'Unable to cancel order in Firestore.');
      return;
    }
    setPlacedOrder((prev) =>
      prev ? { ...prev, status: 'cancelled' } : null
    );
  };

  const handleStartNewOrder = () => {
    setPlacedOrder(null);
    setFormError(null);
    setConfirmCancel(false);
  };

  if (placedOrder) {
    const whatsappHref = buildWhatsAppOrderUrl(placedOrder, config.whatsappNumber);
    const isCancelled = placedOrder.status === 'cancelled';

    return (
      <section
        id="checkout"
        className="bg-white rounded-2xl border border-[#D5E0EC] p-6 md:p-8"
        aria-live="polite"
      >
        <div className="max-w-2xl mx-auto">
          <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#D5E0EC]">
            <div>
              <p
                className={`text-xs font-medium flex items-center gap-1.5 ${
                  isCancelled ? 'text-[#991B1B]' : 'text-[#166534]'
                }`}
              >
                {isCancelled ? (
                  <XCircle className="w-4 h-4" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                {isCancelled ? 'Order cancelled' : 'Order recorded'}
              </p>
              <h2 className="mt-1 text-2xl md:text-3xl font-bold text-[#132B45]">
                Order #{placedOrder.orderId}{' '}
                {isCancelled ? 'Cancelled' : 'Confirmed'}
              </h2>
              <p className="mt-1 text-sm text-[#4E657E]">
                {isCancelled
                  ? 'This wholesale order has been cancelled.'
                  : 'Send your order summary on WhatsApp to confirm dispatch timing with K9 Dairy Delights.'}
              </p>
            </div>
          </div>

          {formError && (
            <p
              role="alert"
              className="mt-4 text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3"
            >
              {formError}
            </p>
          )}

          {/* Receipt Breakdown */}
          <div className="mt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-[#4E657E]">Shop &amp; Owner</p>
                <p className="font-semibold text-[#132B45] mt-0.5">
                  {placedOrder.customerName}
                  {placedOrder.ownerName ? ` (${placedOrder.ownerName})` : ''}
                </p>
                <p className="text-[#4E657E] font-mono tabular-nums">
                  {placedOrder.phone}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#4E657E]">Veng / Delivery Address</p>
                <p className="text-[#132B45] mt-0.5">
                  {placedOrder.deliveryAddress}
                </p>
                {placedOrder.locationUrl && (
                  <a
                    href={placedOrder.locationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4B7A] underline mt-1"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Shared Location
                  </a>
                )}
              </div>
            </div>

            <div className="border-t border-b border-[#D5E0EC] py-4 space-y-2.5">
              {placedOrder.items.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between text-sm tabular-nums"
                >
                  <div>
                    <span className="font-medium text-[#132B45]">
                      {item.name}
                    </span>
                    <span className="text-[#4E657E] ml-2">
                      {item.quantity} cups × {formatINR(item.unitPrice)}
                    </span>
                    {item.bulkApplied && (
                      <span className="ml-2 text-xs text-[#166534] font-medium">
                        Bulk rate
                      </span>
                    )}
                  </div>
                  <span className="font-semibold text-[#132B45]">
                    {formatINR(item.lineTotal)}
                  </span>
                </div>
              ))}

              {placedOrder.bulkSavings > 0 && (
                <div className="flex items-center justify-between text-xs text-[#166534] font-medium pt-1 tabular-nums">
                  <span>Wholesale 20+ cup savings</span>
                  <span>−{formatINR(placedOrder.bulkSavings)}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-base font-bold text-[#132B45] tabular-nums">
              <span>Total Payable on Delivery (Cash or Staff UPI QR)</span>
              <span className="text-xl">{formatINR(placedOrder.totalAmount)}</span>
            </div>
          </div>

          <div className="mt-8 flex flex-col sm:flex-row flex-wrap gap-3">
            {!isCancelled && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-h-[48px] px-6 py-3 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                Send Order via WhatsApp
              </a>
            )}

            {onViewMyOrders && (
              <button
                type="button"
                onClick={onViewMyOrders}
                className="min-h-[48px] px-5 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                Track in My Orders
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            {!isCancelled && !confirmCancel && (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="min-h-[48px] px-5 py-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <XCircle className="w-4 h-4" />
                Cancel Order
              </button>
            )}

            {!isCancelled && confirmCancel && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancelJustPlaced}
                  className="min-h-[48px] px-4 py-3 rounded-xl bg-[#991B1B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  className="min-h-[48px] px-4 py-3 rounded-xl border border-[#D5E0EC] bg-white text-xs font-semibold text-[#132B45] cursor-pointer whitespace-nowrap"
                >
                  Keep Order
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleStartNewOrder}
              className="min-h-[48px] px-5 py-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] hover:bg-[#EAF2FA] text-[#132B45] font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Place Another Order
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section id="checkout" className="scroll-mt-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left: Live Order Summary */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#D5E0EC] p-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#EAF0F6]">
            <h2 className="text-xl font-bold text-[#132B45]">
              Wholesale Order Summary
            </h2>
            <span className="text-xs font-medium text-[#4E657E] tabular-nums">
              {summary.totalCups} {summary.totalCups === 1 ? 'cup' : 'cups'}
            </span>
          </div>

          {summary.items.length === 0 ? (
            <div className="py-10 text-center">
              <ShoppingBag className="w-8 h-8 mx-auto text-[#4E657E]/50" />
              <p className="mt-3 text-sm font-medium text-[#132B45]">
                Your order bag is empty
              </p>
              <p className="mt-1 text-xs text-[#4E657E]">
                Select cup quantities above. Orders of 20+ Sweet &amp; Plain Dhoi cups (combined) drop to ₹17/cup.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="divide-y divide-[#EAF0F6]">
                {summary.items.map((item) => (
                  <div
                    key={item.productId}
                    className="py-3 flex items-center justify-between gap-3 text-sm tabular-nums"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#132B45] truncate">
                        {item.name}
                      </p>
                      <p className="text-xs text-[#4E657E]">
                        {item.quantity} × {formatINR(item.unitPrice)}
                        {item.bulkApplied && (
                          <span className="ml-1.5 text-[#166534] font-medium">
                            (20+ bulk rate)
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-semibold text-[#132B45]">
                        {formatINR(item.lineTotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.productId, 0)}
                        className="text-xs text-[#4E657E] hover:text-[#132B45] underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-[#D5E0EC] space-y-2 text-sm tabular-nums">
                <div className="flex justify-between text-[#4E657E]">
                  <span>Standard wholesale value</span>
                  <span>{formatINR(summary.subtotalRegular)}</span>
                </div>
                {summary.bulkSavings > 0 && (
                  <div className="flex justify-between text-[#166534] font-medium">
                    <span>Bulk discount (20+ cups)</span>
                    <span>−{formatINR(summary.bulkSavings)}</span>
                  </div>
                )}
                <div className="flex justify-between text-lg font-bold text-[#132B45] pt-2 border-t border-[#EAF0F6]">
                  <span>Total Payable</span>
                  <span>{formatINR(summary.totalAmount)}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Logged-In Direct Checkout OR First-Time Login & Registration */}
        {customerUser ? (
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#D5E0EC] p-6 space-y-5">
            <div className="pb-4 border-b border-[#EAF0F6] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <UserCheck className="w-5 h-5 text-[#166534] shrink-0" />
                <div>
                  <h2 className="text-xl font-bold text-[#132B45]">
                    Ready to Order
                  </h2>
                  <p className="text-xs text-[#4E657E]">
                    Signed in as{' '}
                    <span className="font-semibold text-[#132B45]">
                      {customerUser.shopName}
                    </span>{' '}
                    ({customerUser.phone} · {customerUser.address})
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onCustomerLogout}
                className="text-xs font-semibold text-[#1D4B7A] hover:underline cursor-pointer whitespace-nowrap"
              >
                Switch Account
              </button>
            </div>

            <div className="rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] p-4 flex items-start gap-3 text-sm text-[#132B45]">
              <Banknote className="w-5 h-5 text-[#1D4B7A] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Pay on Delivery</p>
                <p className="mt-0.5 text-xs text-[#4E657E] tabular-nums">
                  Pay {formatINR(summary.totalAmount)} in cash or scan our delivery staff&apos;s UPI QR code when your cups arrive.
                </p>
              </div>
            </div>

            {formError && (
              <p
                role="alert"
                className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3.5 py-2.5"
              >
                {formError}
              </p>
            )}

            <button
              type="button"
              onClick={handleLoggedInOrderSubmit}
              disabled={
                submitting || !config.isStoreOpen || summary.items.length === 0
              }
              className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] disabled:bg-[#D5E0EC] disabled:text-[#4E657E] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {!config.isStoreOpen ? (
                'Store Currently Closed'
              ) : submitting ? (
                'Placing Wholesale Order...'
              ) : (
                <>
                  <span>
                    Place Wholesale Order{' '}
                    {summary.totalAmount > 0
                      ? `(${formatINR(summary.totalAmount)})`
                      : ''}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#D5E0EC] p-6 space-y-6">
            {/* Fast Phone/Email Login for Returning Shopkeepers */}
            <form
              onSubmit={handleQuickLogin}
              className="rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] p-4 space-y-3"
            >
              <div className="flex items-center gap-2">
                <LogIn className="w-4 h-4 text-[#1D4B7A]" />
                <p className="text-xs font-bold text-[#132B45]">
                  Already a Customer? Login with Phone or Email
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={quickIdentifier}
                  onChange={(e) => setQuickIdentifier(e.target.value)}
                  placeholder="Enter 10-digit phone or email"
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-[#D5E0EC] bg-white text-sm text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
                />
                <button
                  type="submit"
                  disabled={quickLoggingIn}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  {quickLoggingIn ? 'Logging in...' : 'Login'}
                </button>
              </div>
              {quickLoginError && (
                <p className="text-xs text-[#991B1B] font-medium">
                  {quickLoginError}
                </p>
              )}
            </form>

            {/* First-time Shop Registration & Order Form */}
            <form onSubmit={handleGuestRegisterAndSubmit} className="space-y-4">
              <div className="pb-3 border-b border-[#EAF0F6]">
                <h2 className="text-lg font-bold text-[#132B45]">
                  First-Time Shop Details (Saved for Next Time)
                </h2>
                <p className="mt-0.5 text-xs text-[#4E657E]">
                  Once registered &amp; logged in, this form will not appear again.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="customer-name"
                    className="block text-xs font-semibold text-[#132B45] mb-1.5"
                  >
                    Shop Name (Dawr Hming)
                  </label>
                  <input
                    id="customer-name"
                    type="text"
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="e.g. Liana General Store"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
                  />
                </div>

                <div>
                  <label
                    htmlFor="owner-name"
                    className="block text-xs font-semibold text-[#132B45] mb-1.5"
                  >
                    Owner Name (A Neitu Hming)
                  </label>
                  <input
                    id="owner-name"
                    type="text"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Shop owner name"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="customer-phone"
                    className="block text-xs font-semibold text-[#132B45] mb-1.5"
                  >
                    Mobile Number
                  </label>
                  <input
                    id="customer-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono tabular-nums text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
                  />
                </div>

                <div>
                  <label
                    htmlFor="customer-email"
                    className="block text-xs font-semibold text-[#132B45] mb-1.5"
                  >
                    Email (Optional)
                  </label>
                  <input
                    id="customer-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="shop@example.com"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="delivery-address"
                  className="block text-xs font-semibold text-[#132B45] mb-1.5"
                >
                  Veng / Delivery Address (Awmna Veng)
                </label>
                <textarea
                  id="delivery-address"
                  rows={2}
                  required
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Veng, street, shop landmark"
                  className="w-full p-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
                />
              </div>

              {/* Optional Location Share */}
              <div className="rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#132B45]">
                    Share Shop Location (Optional)
                  </span>
                  <button
                    type="button"
                    disabled={locating}
                    onClick={handleShareLocation}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D5E0EC] bg-white hover:bg-[#EAF2FA] text-xs font-semibold text-[#1D4B7A] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {locationUrl ? (
                      <Check className="w-3.5 h-3.5 text-[#166534]" />
                    ) : (
                      <MapPin className="w-3.5 h-3.5" />
                    )}
                    {locating ? 'Getting GPS...' : 'Share GPS Location'}
                  </button>
                </div>

                <input
                  type="text"
                  value={locationUrl}
                  onChange={(e) => setLocationUrl(e.target.value)}
                  placeholder="Optional: Google Maps link or GPS coordinates"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#D5E0EC] bg-white text-xs text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
                />

                {locationNote && (
                  <p className="text-[11px] text-[#4E657E]">{locationNote}</p>
                )}
              </div>

              <div className="rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] p-4 flex items-start gap-3 text-sm text-[#132B45]">
                <Banknote className="w-5 h-5 text-[#1D4B7A] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Pay on Delivery</p>
                  <p className="mt-0.5 text-xs text-[#4E657E] tabular-nums">
                    Pay {formatINR(summary.totalAmount)} in cash or scan our delivery staff&apos;s UPI QR code when your cups arrive.
                  </p>
                </div>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3.5 py-2.5"
                >
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={
                  submitting || !config.isStoreOpen || summary.items.length === 0
                }
                className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] disabled:bg-[#D5E0EC] disabled:text-[#4E657E] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {!config.isStoreOpen ? (
                  'Store Currently Closed'
                ) : submitting ? (
                  'Saving & Placing Order...'
                ) : (
                  <>
                    <span>
                      Save Shop &amp; Place Order{' '}
                      {summary.totalAmount > 0
                        ? `(${formatINR(summary.totalAmount)})`
                        : ''}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}
