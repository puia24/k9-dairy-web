import { PRODUCT_ORDER, ProductId, SalesRecord } from '../types';

export interface WeekBucket {
  weekKey: string; // YYYY-MM-DD (Monday of the week)
  label: string;
  startMs: number;
  endMs: number;
  records: SalesRecord[];
}

export interface WeeklySalesSummary {
  totalRevenue: number;
  totalOrders: number;
  totalCups: number;
  totalBulkSavings: number;
  productBreakdown: Array<{
    productId: ProductId;
    name: string;
    cups: number;
    revenue: number;
  }>;
  dailyBreakdown: Array<{
    dayLabel: string;
    dateLabel: string;
    ordersCount: number;
    cups: number;
    revenue: number;
  }>;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getMondayStart(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 = Sun, 1 = Mon...
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function formatWeekKey(monday: Date): string {
  return `${monday.getFullYear()}-${pad2(monday.getMonth() + 1)}-${pad2(
    monday.getDate()
  )}`;
}

export function formatWeekLabel(monday: Date): string {
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return `${monday.getDate()} ${MONTH_SHORT[monday.getMonth()]} – ${sunday.getDate()} ${
    MONTH_SHORT[sunday.getMonth()]
  } ${sunday.getFullYear()}`;
}

export function getCurrentWeekKey(): string {
  return formatWeekKey(getMondayStart(new Date()));
}

export function getLastWeekKey(): string {
  const monday = getMondayStart(new Date());
  monday.setDate(monday.getDate() - 7);
  return formatWeekKey(monday);
}

export function groupSalesByWeek(records: SalesRecord[]): WeekBucket[] {
  const map = new Map<string, WeekBucket>();

  const ensureBucket = (monday: Date) => {
    const key = formatWeekKey(monday);
    const existing = map.get(key);
    if (existing) return existing;
    const end = new Date(monday);
    end.setDate(monday.getDate() + 7);
    const bucket: WeekBucket = {
      weekKey: key,
      label: formatWeekLabel(monday),
      startMs: monday.getTime(),
      endMs: end.getTime(),
      records: [],
    };
    map.set(key, bucket);
    return bucket;
  };

  // Always ensure current week and last week exist in selector
  const thisMonday = getMondayStart(new Date());
  ensureBucket(thisMonday);
  const lastMonday = new Date(thisMonday);
  lastMonday.setDate(thisMonday.getDate() - 7);
  ensureBucket(lastMonday);

  for (const r of records) {
    const ms = r.deliveredAtMs || r.createdAtMs || Date.now();
    const monday = getMondayStart(new Date(ms));
    const bucket = ensureBucket(monday);
    bucket.records.push(r);
  }

  return Array.from(map.values()).sort((a, b) => b.startMs - a.startMs);
}

const DEFAULT_NAMES: Record<ProductId, string> = {
  sweet_dhoi: 'Sweet Dhoi',
  plain_dhoi: 'Plain Dhoi',
  rasmalai: 'Rasmalai',
};

export function summarizeSalesRecords(
  records: SalesRecord[],
  weekMondayKey?: string
): WeeklySalesSummary {
  let totalRevenue = 0;
  let totalCups = 0;
  let totalBulkSavings = 0;

  const productMap: Record<
    ProductId,
    { name: string; cups: number; revenue: number }
  > = {
    sweet_dhoi: { name: DEFAULT_NAMES.sweet_dhoi, cups: 0, revenue: 0 },
    plain_dhoi: { name: DEFAULT_NAMES.plain_dhoi, cups: 0, revenue: 0 },
    rasmalai: { name: DEFAULT_NAMES.rasmalai, cups: 0, revenue: 0 },
  };

  for (const r of records) {
    totalRevenue += Number(r.totalAmount || 0);
    totalCups += Number(r.totalCups || 0);
    totalBulkSavings += Number(r.bulkSavings || 0);

    for (const item of r.items || []) {
      const pid = productMap[item.productId] ? item.productId : 'sweet_dhoi';
      productMap[pid].name = item.name || productMap[pid].name;
      productMap[pid].cups += Number(item.quantity || 0);
      productMap[pid].revenue += Number(item.lineTotal || 0);
    }
  }

  const dailyBreakdown: WeeklySalesSummary['dailyBreakdown'] = [];
  if (weekMondayKey) {
    const [y, m, d] = weekMondayKey.split('-').map(Number);
    const monday = new Date(y, (m || 1) - 1, d || 1);
    for (let i = 0; i < 7; i += 1) {
      const dayStart = new Date(monday);
      dayStart.setDate(monday.getDate() + i);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(dayStart);
      dayEnd.setDate(dayStart.getDate() + 1);
      const dayStartMs = dayStart.getTime();
      const dayEndMs = dayEnd.getTime();

      const dayRecords = records.filter((r) => {
        const ms = r.deliveredAtMs || r.createdAtMs || 0;
        return ms >= dayStartMs && ms < dayEndMs;
      });

      dailyBreakdown.push({
        dayLabel: DAY_SHORT[i],
        dateLabel: `${dayStart.getDate()} ${MONTH_SHORT[dayStart.getMonth()]}`,
        ordersCount: dayRecords.length,
        cups: dayRecords.reduce((s, r) => s + (r.totalCups || 0), 0),
        revenue: dayRecords.reduce((s, r) => s + (r.totalAmount || 0), 0),
      });
    }
  }

  return {
    totalRevenue,
    totalOrders: records.length,
    totalCups,
    totalBulkSavings,
    productBreakdown: PRODUCT_ORDER.map((id) => ({
      productId: id,
      name: productMap[id].name,
      cups: productMap[id].cups,
      revenue: productMap[id].revenue,
    })),
    dailyBreakdown,
  };
}

function escapeCsv(val: unknown): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadSalesCsv(records: SalesRecord[], filenameSuffix: string) {
  const header = [
    'Order ID',
    'Delivered At',
    'Shop Name',
    'Owner',
    'Phone',
    'Address',
    'Payment Mode',
    'Items',
    'Total Cups',
    'Bulk Savings (INR)',
    'Total Amount (INR)',
    'Collected By',
  ];

  const rows = records.map((r) => [
    r.orderId,
    r.deliveredAt || r.createdAt,
    r.customerName,
    r.ownerName || '',
    r.phone,
    r.deliveryAddress,
    r.paymentMode,
    (r.items || []).map((i) => `${i.name} x${i.quantity}`).join('; '),
    r.totalCups,
    r.bulkSavings,
    r.totalAmount,
    r.cashCollectedBy || '',
  ]);

  const csv = [header, ...rows]
    .map((row) => row.map(escapeCsv).join(','))
    .join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `K9-Sales-${filenameSuffix}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
