import {
  DairyOrder,
  OrderItem,
  PRODUCT_ORDER,
  ProductConfig,
  ProductId,
  StoreConfig,
} from '../types';

export function formatINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function isDhoiProduct(productId: ProductId): boolean {
  return productId === 'sweet_dhoi' || productId === 'plain_dhoi';
}

export function getCombinedDhoiQty(
  quantities: Partial<Record<ProductId, number>>
): number {
  return (
    Math.max(0, Math.floor(quantities.sweet_dhoi || 0)) +
    Math.max(0, Math.floor(quantities.plain_dhoi || 0))
  );
}

export function getEffectiveUnitPrice(
  product: ProductConfig,
  quantity: number,
  combinedDhoiQty?: number
): {
  unitPrice: number;
  bulkApplied: boolean;
  hasBulkTier: boolean;
} {
  const hasBulkTier = product.bulkPrice < product.price && product.bulkMinQty > 0;
  const qualifyingQty = isDhoiProduct(product.id)
    ? Math.max(quantity, combinedDhoiQty ?? quantity)
    : quantity;
  const bulkApplied = hasBulkTier && qualifyingQty >= product.bulkMinQty;
  return {
    unitPrice: bulkApplied ? product.bulkPrice : product.price,
    bulkApplied,
    hasBulkTier,
  };
}

export function computeOrderSummary(
  quantities: Record<ProductId, number>,
  config: StoreConfig
): {
  items: OrderItem[];
  totalCups: number;
  subtotalRegular: number;
  bulkSavings: number;
  totalAmount: number;
} {
  const items: OrderItem[] = [];
  let totalCups = 0;
  let subtotalRegular = 0;
  let totalAmount = 0;
  const combinedDhoiQty = getCombinedDhoiQty(quantities);

  for (const id of PRODUCT_ORDER) {
    const qty = Math.max(0, Math.floor(quantities[id] || 0));
    if (qty <= 0) continue;

    const product = config.products[id];
    const { unitPrice, bulkApplied } = getEffectiveUnitPrice(
      product,
      qty,
      combinedDhoiQty
    );
    const lineRegular = qty * product.price;
    const lineTotal = qty * unitPrice;

    items.push({
      productId: id,
      name: product.name,
      quantity: qty,
      unitPrice,
      regularUnitPrice: product.price,
      lineTotal,
      bulkApplied,
    });

    totalCups += qty;
    subtotalRegular += lineRegular;
    totalAmount += lineTotal;
  }

  return {
    items,
    totalCups,
    subtotalRegular,
    bulkSavings: Math.max(0, subtotalRegular - totalAmount),
    totalAmount,
  };
}

export function generateOrderId(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `K9-${yy}${mm}${dd}-${rand}`;
}

export function buildUpiPaymentUri(
  upiId: string,
  amount = 0,
  note = 'K9 Dairy Delights Wholesale',
  merchantName = 'K9 Dairy Delights'
): string {
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: merchantName.trim() || 'K9 Dairy Delights',
    cu: 'INR',
    tn: note,
  });
  if (amount > 0) {
    params.set('am', String(amount));
  }
  return `upi://pay?${params.toString()}`;
}

export function buildWhatsAppOrderUrl(
  order: DairyOrder,
  rawWhatsappNumber: string
): string {
  const digits = rawWhatsappNumber.replace(/\D/g, '');
  const waNumber =
    digits.length === 10 ? `91${digits}` : digits || '919774462943';

  const itemLines = order.items
    .map(
      (item) =>
        `• ${item.name}: ${item.quantity} cups × ₹${item.unitPrice} = ₹${item.lineTotal}${
          item.bulkApplied ? ' (Bulk Rate)' : ''
        }`
    )
    .join('\n');

  const paymentLine =
    order.paymentMode === 'UPI'
      ? 'Payment: Paid via Staff UPI QR'
      : 'Payment: Pay on Delivery (Cash / UPI QR)';

  const savingsLine =
    order.bulkSavings > 0 ? `\nBulk Savings: ₹${order.bulkSavings}` : '';

  const message = [
    `*K9 Dairy Delights — Wholesale Order*`,
    `Order ID: ${order.orderId}`,
    `Shop: ${order.customerName}`,
    order.ownerName ? `Owner: ${order.ownerName}` : undefined,
    `Phone: ${order.phone}`,
    `Veng / Address: ${order.deliveryAddress}`,
    order.locationUrl ? `Location: ${order.locationUrl}` : undefined,
    ``,
    `*Order Items (${order.totalCups} cups):*`,
    itemLines,
    savingsLine,
    `*Total Payable: ₹${order.totalAmount}*`,
    paymentLine,
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  return `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;
}

export function buildAdminScheduleWhatsAppUrl(order: DairyOrder): string {
  const digits = order.phone.replace(/\D/g, '');
  const waNumber = digits.length === 10 ? `91${digits}` : digits;

  const scheduleLine =
    order.scheduledDeliveryDate && order.scheduledDeliveryTime
      ? `Scheduled Delivery: ${order.scheduledDeliveryDate} · ${order.scheduledDeliveryTime}`
      : 'Your order has been confirmed and is being prepared.';

  const msg = [
    `*K9 Dairy Delights — Delivery Update*`,
    `Hello ${order.customerName},`,
    `Your wholesale order *#${order.orderId}* (${order.totalCups} cups · ₹${order.totalAmount}) is *${order.status.toUpperCase()}*.`,
    scheduleLine,
  ].join('\n');

  return `https://wa.me/${waNumber}?text=${encodeURIComponent(msg)}`;
}

export function formatShortDateTime(isoString?: string): string {
  if (!isoString) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export function getDeliveryDateOptions(): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  const today = new Date();

  for (let i = 0; i < 7; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const formatted = new Intl.DateTimeFormat('en-IN', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    }).format(d);

    const prefix = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : '';
    const label = prefix ? `${prefix} (${formatted})` : formatted;
    options.push({ value: label, label });
  }
  return options;
}

export const DELIVERY_TIME_SLOTS: string[] = [
  '6:00 AM – 8:00 AM (Morning Batch)',
  '8:00 AM – 10:00 AM',
  '10:00 AM – 12:00 PM',
  '12:00 PM – 2:00 PM',
  '2:00 PM – 4:00 PM',
  '4:00 PM – 6:00 PM',
  '6:00 PM – 8:00 PM',
];
