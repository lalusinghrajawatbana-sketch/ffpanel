import type {
  AnalyticsSummary,
  DownloadLog,
  Order,
  OrderStatus,
  Product,
  ProductCategory,
  ProductColor,
  ProductIcon,
  ProductStatus,
} from '../types/marketplace';

export const ALLOWED_CATEGORIES: ProductCategory[] = [
  'Premium Panel',
  'Tools',
  'Performance',
  'Overlays',
  'Other',
];

export const ALLOWED_COLORS: ProductColor[] = ['pink', 'purple', 'blue', 'red'];
export const ALLOWED_ICONS: ProductIcon[] = [
  'crown',
  'tools',
  'zap',
  'target',
  'smartphone',
];

export const ALLOWED_PRODUCT_EXTENSIONS = new Set([
  '.apk',
  '.zip',
  '.pdf',
  '.json',
  '.txt',
  '.rar',
  '.7z',
]);

export const ALLOWED_IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.svg',
]);

export const MAX_PRODUCT_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

const PROHIBITED_TERMS = [
  'aimbot',
  'wallhack',
  'anti-cheat bypass',
  'anticheat bypass',
  'memory injector',
  'auto headshot hack',
  'mod menu cheat',
  'esp hack',
];

export interface ProductInput {
  name: string;
  description: string;
  category: string;
  price: number;
  oldPrice?: number | null;
  version: string;
  tag?: string;
  color?: string;
  icon?: string;
  status?: string;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateProductInput(input: ProductInput): ValidationResult {
  const name = (input.name ?? '').trim();
  const description = (input.description ?? '').trim();
  const version = (input.version ?? '').trim();

  if (name.length < 2 || name.length > 120) {
    return { valid: false, error: 'Product name must be between 2 and 120 characters.' };
  }
  if (description.length < 4 || description.length > 2000) {
    return { valid: false, error: 'Product description must be between 4 and 2000 characters.' };
  }
  if (!ALLOWED_CATEGORIES.includes(input.category as ProductCategory)) {
    return { valid: false, error: 'Please choose a valid product category.' };
  }
  if (!Number.isFinite(input.price) || input.price <= 0 || input.price > 1000000) {
    return { valid: false, error: 'Price must be a positive number up to ₹10,00,000.' };
  }
  if (
    input.oldPrice !== undefined &&
    input.oldPrice !== null &&
    (!Number.isFinite(input.oldPrice) || input.oldPrice < 0 || input.oldPrice > 2000000)
  ) {
    return { valid: false, error: 'Compare-at price must be a valid non-negative number.' };
  }
  if (version.length < 1 || version.length > 40) {
    return { valid: false, error: 'Version number must be between 1 and 40 characters.' };
  }
  if (input.status && !['published', 'draft'].includes(input.status)) {
    return { valid: false, error: 'Publish status must be published or draft.' };
  }

  const combined = `${name} ${description}`.toLowerCase();
  for (const term of PROHIBITED_TERMS) {
    if (combined.includes(term)) {
      return {
        valid: false,
        error:
          'Only lawful, authorized digital products are permitted. Cheats, aimbots, injectors, and anti-cheat bypass tools are not allowed.',
      };
    }
  }

  return { valid: true };
}

export function validateUtr(utr: string): ValidationResult {
  const cleaned = (utr ?? '').trim();
  if (cleaned.length < 6 || cleaned.length > 64) {
    return {
      valid: false,
      error: 'Transaction ID / UTR must be between 6 and 64 characters.',
    };
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Transaction ID / UTR may only contain letters, numbers, hyphens, and underscores.',
    };
  }
  return { valid: true };
}

export function validateEmail(email: string): boolean {
  const cleaned = (email ?? '').trim();
  return cleaned.length >= 5 && cleaned.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);
}

export function validateAdminUsername(username: string): boolean {
  const cleaned = (username ?? '').trim();
  if (validateEmail(cleaned)) return true;
  return cleaned.length >= 3 && cleaned.length <= 64 && /^@?[a-zA-Z0-9._-]+$/.test(cleaned);
}

export function validateUploadFile(
  fileName: string,
  sizeBytes: number,
  kind: 'product' | 'image'
): ValidationResult {
  const lower = (fileName ?? '').toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';

  if (sizeBytes <= 0) {
    return { valid: false, error: 'Uploaded file cannot be empty.' };
  }

  if (kind === 'product') {
    if (!ALLOWED_PRODUCT_EXTENSIONS.has(ext)) {
      return {
        valid: false,
        error: 'Unsupported product file type. Allowed: APK, ZIP, PDF, JSON, TXT, RAR, 7Z.',
      };
    }
    if (sizeBytes > MAX_PRODUCT_FILE_BYTES) {
      return { valid: false, error: 'Product file exceeds the 100 MB limit.' };
    }
    return { valid: true };
  }

  if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: 'Unsupported image type. Allowed: PNG, JPG, JPEG, WEBP, SVG.',
    };
  }
  if (sizeBytes > MAX_IMAGE_FILE_BYTES) {
    return { valid: false, error: 'Image file exceeds the 5 MB limit.' };
  }
  return { valid: true };
}

export function canTransitionOrderStatus(
  current: OrderStatus,
  next: OrderStatus,
  actorRole: 'admin' | 'customer'
): boolean {
  if (actorRole !== 'admin') {
    return false;
  }
  if (current === next) {
    return true;
  }
  if (current === 'PENDING_VERIFICATION') {
    return next === 'PAID' || next === 'REJECTED';
  }
  if (current === 'REJECTED') {
    return next === 'PAID' || next === 'PENDING_VERIFICATION';
  }
  if (current === 'PAID') {
    return next === 'REJECTED';
  }
  return false;
}

export function canDownloadOrder(
  order: Pick<Order, 'status' | 'downloadRevoked' | 'userId' | 'customerEmail'>,
  requester: { userId?: string | null; email?: string | null; isAdmin?: boolean }
): { allowed: boolean; reason?: string } {
  const isOwner =
    (Boolean(requester.userId) && order.userId === requester.userId) ||
    (Boolean(requester.email) &&
      order.customerEmail.toLowerCase() === requester.email!.toLowerCase());

  if (!isOwner && !requester.isAdmin) {
    return { allowed: false, reason: 'You do not own this order.' };
  }
  if (order.status !== 'PAID') {
    return {
      allowed: false,
      reason:
        order.status === 'REJECTED'
          ? 'Payment was rejected for this order.'
          : 'Payment verification is still pending admin approval.',
    };
  }
  if (order.downloadRevoked) {
    return {
      allowed: false,
      reason: 'Download access for this order has been revoked by an administrator.',
    };
  }
  return { allowed: true };
}

export function filterProducts(
  products: Product[],
  query: string,
  category: string,
  sortBy: 'featured' | 'price-asc' | 'price-desc' | 'newest' = 'featured'
): Product[] {
  const q = query.trim().toLowerCase();
  const filtered = products.filter((p) => {
    if (category && category !== 'All' && p.category !== category) {
      return false;
    }
    if (!q) return true;
    const haystack = `${p.name} ${p.category} ${p.description} ${p.tag} ${p.version}`.toLowerCase();
    return haystack.includes(q);
  });

  const sorted = [...filtered];
  if (sortBy === 'price-asc') {
    sorted.sort((a, b) => a.price - b.price);
  } else if (sortBy === 'price-desc') {
    sorted.sort((a, b) => b.price - a.price);
  } else if (sortBy === 'newest') {
    sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return sorted;
}

export function computeDashboardAnalytics(
  products: Product[],
  orders: Order[],
  downloads: DownloadLog[],
  explicitCustomerCount?: number
): AnalyticsSummary {
  const publishedProducts = products.filter((p) => p.status === 'published').length;
  const paidOrders = orders.filter((o) => o.status === 'PAID');
  const pendingPayments = orders.filter((o) => o.status === 'PENDING_VERIFICATION').length;
  const rejectedOrders = orders.filter((o) => o.status === 'REJECTED').length;
  const totalRevenue = paidOrders.reduce((sum, o) => sum + (Number(o.amount) || 0), 0);

  const uniqueCustomers = new Set(
    orders.map((o) => (o.customerEmail || o.userId).toLowerCase())
  );
  const totalCustomers = Math.max(uniqueCustomers.size, explicitCustomerCount ?? 0);

  // Build 7-day revenue series
  const dayMap = new Map<string, { revenue: number; orders: number }>();
  const today = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    dayMap.set(key, { revenue: 0, orders: 0 });
  }

  for (const order of orders) {
    const key = (order.createdAt || '').slice(0, 10);
    const entry = dayMap.get(key);
    if (entry) {
      entry.orders += 1;
      if (order.status === 'PAID') {
        entry.revenue += Number(order.amount) || 0;
      }
    }
  }

  const revenueByDay = Array.from(dayMap.entries()).map(([date, vals]) => ({
    date: date.slice(5),
    revenue: vals.revenue,
    orders: vals.orders,
  }));

  const productById = new Map(products.map((p) => [p.id, p]));
  const catMap = new Map<string, { count: number; revenue: number }>();
  for (const p of products) {
    const cur = catMap.get(p.category) ?? { count: 0, revenue: 0 };
    cur.count += 1;
    catMap.set(p.category, cur);
  }
  for (const o of paidOrders) {
    const cat = productById.get(o.productId)?.category ?? 'Other';
    const cur = catMap.get(cat) ?? { count: 0, revenue: 0 };
    cur.revenue += Number(o.amount) || 0;
    catMap.set(cat, cur);
  }

  const categoryBreakdown = Array.from(catMap.entries()).map(([category, vals]) => ({
    category,
    count: vals.count,
    revenue: vals.revenue,
  }));

  return {
    totalProducts: products.length,
    publishedProducts,
    totalOrders: orders.length,
    totalCustomers,
    totalRevenue,
    pendingPayments,
    paidOrders: paidOrders.length,
    rejectedOrders,
    totalDownloads: downloads.length,
    revenueByDay,
    categoryBreakdown,
  };
}

export function formatINR(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeStatus(status?: string): ProductStatus {
  return status === 'draft' ? 'draft' : 'published';
}
