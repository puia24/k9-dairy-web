export type ProductId = 'sweet_dhoi' | 'plain_dhoi' | 'rasmalai';

export type AppThemeId =
  | 'classic'
  | 'warm_cream'
  | 'meadow_green'
  | 'royal_plum'
  | 'midnight_dark';

export type AppFontScale = 'compact' | 'standard' | 'large';

export interface AppSettings {
  theme: AppThemeId;
  hasCustomTheme?: boolean;
  fontScale: AppFontScale;
  soundEnabled: boolean;
  defaultTab: 'catalog' | 'my_orders';
}

export interface ProductConfig {
  id: ProductId;
  name: string;
  subtitle: string;
  unit: string;
  price: number;
  bulkPrice: number;
  bulkMinQty: number;
  stock: number;
  image: string;
}

export type AnnouncementType = 'rate_change' | 'store_closure' | 'general';

export interface StoreAnnouncement {
  enabled: boolean;
  type: AnnouncementType;
  title: string;
  message: string;
  durationLabel?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface StoreConfig {
  isStoreOpen: boolean;
  upiId: string;
  upiName: string;
  whatsappNumber: string;
  defaultTheme?: AppThemeId;
  products: Record<ProductId, ProductConfig>;
  announcement?: StoreAnnouncement;
  updatedAt?: string;
}

export type PaymentMode = 'UPI' | 'COD';
export type AdminRole = 'owner' | 'staff';
export type WholesaleUserStatus = 'pending' | 'approved' | 'blocked';
export type OrderStatus = 'pending' | 'confirmed' | 'delivered' | 'cancelled';

export interface WholesaleUser {
  id: string;
  shopName: string;
  ownerName: string;
  phone: string;
  email?: string;
  address: string; // Veng / Locality / Delivery address
  locationUrl?: string; // Optional shared GPS / Google Maps link
  passcode?: string; // Optional passcode if Admin sets one
  status: WholesaleUserStatus;
  createdAt: string;
  approvedAt?: string;
  approvedBy?: string;
}

export interface TeamMember {
  id: string;
  name: string;
  identifier: string; // Phone or Email
  role: AdminRole;
  pin: string;
  active: boolean;
  createdAt: string;
}

export type AuthSession =
  | { type: 'shopkeeper'; user: WholesaleUser }
  | { type: 'team'; member: TeamMember };

export interface OrderItem {
  productId: ProductId;
  name: string;
  quantity: number;
  originalQuantity?: number;
  unitPrice: number;
  regularUnitPrice: number;
  lineTotal: number;
  bulkApplied: boolean;
}

export interface DairyOrder {
  docId?: string;
  deleted?: boolean;
  orderId: string;
  userId?: string;
  customerName: string;
  ownerName?: string;
  phone: string;
  deliveryAddress: string;
  locationUrl?: string;
  paymentMode: PaymentMode;
  upiId?: string;
  transactionRef?: string;
  items: OrderItem[];
  totalCups: number;
  subtotalRegular: number;
  bulkSavings: number;
  totalAmount: number;
  status: OrderStatus;
  scheduledDeliveryDate?: string;
  scheduledDeliveryTime?: string;
  respondedBy?: string;
  respondedAt?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  itemsAdjustedAt?: string;
  itemsAdjustedBy?: string;
  cashCollected: boolean;
  cashCollectedBy?: string;
  cashCollectedRole?: AdminRole;
  cashCollectedAt?: string;
  createdAt: string;
  createdAtMs: number;
}

export interface SalesRecord {
  orderId: string;
  userId?: string;
  customerName: string;
  ownerName?: string;
  phone: string;
  deliveryAddress: string;
  paymentMode: PaymentMode;
  items: OrderItem[];
  totalCups: number;
  subtotalRegular: number;
  bulkSavings: number;
  totalAmount: number;
  cashCollected: boolean;
  cashCollectedBy?: string;
  scheduledDeliveryDate?: string;
  scheduledDeliveryTime?: string;
  createdAt: string;
  createdAtMs: number;
  deliveredAt: string;
  deliveredAtMs: number;
}

export const PRODUCT_ORDER: ProductId[] = ['sweet_dhoi', 'plain_dhoi', 'rasmalai'];

export const DEFAULT_STORE_CONFIG: StoreConfig = {
  isStoreOpen: true,
  upiId: 'apuiifanai187@oksbi',
  upiName: 'K9 Dairy Delights',
  whatsappNumber: '9774462943',
  products: {
    sweet_dhoi: {
      id: 'sweet_dhoi',
      name: 'Sweet Dhoi',
      subtitle: 'Caramelized Mishti Dhoi, slow-cultured in wholesale cups',
      unit: 'cup',
      price: 18,
      bulkPrice: 17,
      bulkMinQty: 20,
      stock: 250,
      image: '/src/assets/images/product_sweet_dhoi_1795809801488.jpg',
    },
    plain_dhoi: {
      id: 'plain_dhoi',
      name: 'Plain Dhoi',
      subtitle: 'Thick, pure cultured curd with rich creamy set',
      unit: 'cup',
      price: 18,
      bulkPrice: 17,
      bulkMinQty: 20,
      stock: 250,
      image: '/src/assets/images/product_plain_dhoi_1795809801167.jpg',
    },
    rasmalai: {
      id: 'rasmalai',
      name: 'Rasmalai',
      subtitle: 'Soft chhena patties in saffron-pistachio rabri milk',
      unit: 'cup',
      price: 36,
      bulkPrice: 36,
      bulkMinQty: 20,
      stock: 150,
      image: '/src/assets/images/product_rasmalai_1795809801901.jpg',
    },
  },
};
