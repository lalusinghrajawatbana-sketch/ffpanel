import type {
  AdminSettings,
  DownloadLog,
  Order,
  Payment,
  Product,
  ProductCategory,
  ProductColor,
  ProductIcon,
  ProductStatus,
  SupportMessage,
} from '../types/marketplace';
import { ALLOWED_CATEGORIES, ALLOWED_COLORS, ALLOWED_ICONS } from './marketplaceLogic';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidFirestoreId(id: string): boolean {
  return SAFE_ID_RE.test(id);
}

export function normalizeTimestamp(value: unknown, fallback = new Date().toISOString()): string {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && value !== null) {
    const maybe = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybe.toDate === 'function') {
      try {
        return maybe.toDate().toISOString();
      } catch {
        return fallback;
      }
    }
    if (typeof maybe.seconds === 'number') {
      return new Date(maybe.seconds * 1000).toISOString();
    }
  }
  return fallback;
}

/**
 * Merges two arrays of versioned records by `id`.
 * Prefers the record with the newer `updatedAt` (or `downloadedAt`/`createdAt`) timestamp,
 * ensuring cloud Firestore records and server records never erase each other.
 */
export function mergeById<
  T extends { id: string; updatedAt?: string; createdAt?: string; downloadedAt?: string },
>(primary: T[], secondary: T[]): T[] {
  const map = new Map<string, T>();

  const timeOf = (item: T): number => {
    const raw = item.updatedAt || item.downloadedAt || item.createdAt || '';
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  for (const item of secondary) {
    if (item && item.id) {
      map.set(item.id, item);
    }
  }

  for (const item of primary) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else if (timeOf(item) >= timeOf(existing)) {
      map.set(item.id, { ...existing, ...item });
    } else {
      map.set(item.id, { ...item, ...existing });
    }
  }

  return Array.from(map.values()).sort((a, b) => timeOf(b) - timeOf(a));
}

export function buildFirestoreProductPayload(
  product: Product,
  createdByUid: string,
  timestampToken: unknown
): Record<string, unknown> {
  const category: ProductCategory = ALLOWED_CATEGORIES.includes(product.category)
    ? product.category
    : 'Other';
  const color: ProductColor = ALLOWED_COLORS.includes(product.color) ? product.color : 'purple';
  const icon: ProductIcon = ALLOWED_ICONS.includes(product.icon) ? product.icon : 'tools';
  const status: ProductStatus = product.status === 'draft' ? 'draft' : 'published';

  const payload: Record<string, unknown> = {
    id: product.id.slice(0, 128),
    name: product.name.trim().slice(0, 120),
    description: product.description.trim().slice(0, 2000),
    category,
    price: Math.max(1, Math.min(1000000, Number(product.price) || 1)),
    version: (product.version || 'v1.0.0').trim().slice(0, 40),
    tag: (product.tag || 'NEW').trim().slice(0, 32),
    color,
    icon,
    thumbnailUrl: (product.thumbnailUrl || '').slice(0, 500),
    screenshots: (product.screenshots || [])
      .filter((s) => typeof s === 'string' && s.length <= 500)
      .slice(0, 8),
    fileName: (product.fileName || '').slice(0, 255),
    fileSize: Math.max(0, Math.min(524288000, Number(product.fileSize) || 0)),
    fileMime: (product.fileMime || 'application/zip').slice(0, 120),
    status,
    createdBy: createdByUid.slice(0, 128),
    createdAt: timestampToken,
    updatedAt: timestampToken,
  };

  if (product.oldPrice && product.oldPrice > 0 && product.oldPrice <= 2000000) {
    payload.oldPrice = Number(product.oldPrice);
  }
  return payload;
}

export function buildFirestoreOrderPayload(
  order: Order,
  uid: string,
  timestampToken: unknown
): Record<string, unknown> {
  // Strictly matches `isValidOrder` allowed keys in firestore.rules (no extra keys).
  return {
    id: order.id.slice(0, 128),
    userId: uid.slice(0, 128),
    customerName: order.customerName.trim().slice(0, 120),
    customerEmail: order.customerEmail.trim().slice(0, 200),
    productId: order.productId.slice(0, 128),
    productName: order.productName.trim().slice(0, 120),
    amount: Math.max(1, Math.min(1000000, Number(order.amount) || 1)),
    status: 'PENDING_VERIFICATION',
    downloadRevoked: false,
    paymentId: order.paymentId.slice(0, 128),
    utr: order.utr.trim().slice(0, 64),
    screenshotUrl: (order.screenshotUrl || '').slice(0, 500),
    createdAt: timestampToken,
    updatedAt: timestampToken,
  };
}

export function buildFirestorePaymentPayload(
  payment: Payment,
  uid: string,
  timestampToken: unknown
): Record<string, unknown> {
  // Strictly matches `isValidPayment` allowed keys in firestore.rules.
  return {
    id: payment.id.slice(0, 128),
    orderId: payment.orderId.slice(0, 128),
    userId: uid.slice(0, 128),
    productId: payment.productId.slice(0, 128),
    amount: Math.max(1, Math.min(1000000, Number(payment.amount) || 1)),
    utr: payment.utr.trim().slice(0, 64),
    screenshotUrl: (payment.screenshotUrl || '').slice(0, 500),
    status: 'PENDING',
    createdAt: timestampToken,
    updatedAt: timestampToken,
  };
}

export function buildFirestoreDownloadPayload(
  log: DownloadLog,
  uid: string,
  timestampToken: unknown
): Record<string, unknown> {
  return {
    id: log.id.slice(0, 128),
    orderId: log.orderId.slice(0, 128),
    productId: log.productId.slice(0, 128),
    productName: log.productName.trim().slice(0, 120),
    userId: uid.slice(0, 128),
    customerEmail: log.customerEmail.trim().slice(0, 200),
    fileName: log.fileName.trim().slice(0, 255),
    downloadedAt: timestampToken,
  };
}

export function buildFirestoreSupportPayload(
  msg: SupportMessage,
  uid: string,
  timestampToken: unknown
): Record<string, unknown> {
  return {
    id: msg.id.slice(0, 128),
    userId: uid.slice(0, 128),
    name: msg.name.trim().slice(0, 120),
    email: msg.email.trim().slice(0, 200),
    subject: msg.subject.trim().slice(0, 160),
    message: msg.message.trim().slice(0, 2000),
    status: 'open',
    createdAt: timestampToken,
  };
}

export function parseFirestoreProduct(data: Record<string, unknown>): Product {
  return {
    id: String(data.id || ''),
    name: String(data.name || ''),
    description: String(data.description || ''),
    category: (ALLOWED_CATEGORIES.includes(data.category as ProductCategory)
      ? data.category
      : 'Other') as ProductCategory,
    price: Number(data.price || 0),
    oldPrice: typeof data.oldPrice === 'number' ? data.oldPrice : null,
    version: String(data.version || 'v1.0.0'),
    tag: String(data.tag || 'NEW'),
    color: (ALLOWED_COLORS.includes(data.color as ProductColor)
      ? data.color
      : 'purple') as ProductColor,
    icon: (ALLOWED_ICONS.includes(data.icon as ProductIcon)
      ? data.icon
      : 'tools') as ProductIcon,
    thumbnailUrl: String(data.thumbnailUrl || ''),
    screenshots: Array.isArray(data.screenshots)
      ? data.screenshots.filter((x): x is string => typeof x === 'string')
      : [],
    fileName: String(data.fileName || ''),
    fileSize: Number(data.fileSize || 0),
    fileMime: String(data.fileMime || 'application/zip'),
    status: data.status === 'draft' ? 'draft' : 'published',
    createdBy: String(data.createdBy || ''),
    createdAt: normalizeTimestamp(data.createdAt),
    updatedAt: normalizeTimestamp(data.updatedAt),
  };
}

export function parseFirestoreOrder(data: Record<string, unknown>): Order {
  const status =
    data.status === 'PAID' || data.status === 'REJECTED' ? data.status : 'PENDING_VERIFICATION';
  return {
    id: String(data.id || ''),
    userId: String(data.userId || ''),
    customerName: String(data.customerName || ''),
    customerEmail: String(data.customerEmail || ''),
    productId: String(data.productId || ''),
    productName: String(data.productName || ''),
    amount: Number(data.amount || 0),
    status,
    downloadRevoked: Boolean(data.downloadRevoked),
    revokedReason: typeof data.revokedReason === 'string' ? data.revokedReason : undefined,
    paymentId: String(data.paymentId || ''),
    utr: String(data.utr || ''),
    screenshotUrl: String(data.screenshotUrl || ''),
    createdAt: normalizeTimestamp(data.createdAt),
    updatedAt: normalizeTimestamp(data.updatedAt),
  };
}

export function parseFirestorePayment(data: Record<string, unknown>): Payment {
  const status =
    data.status === 'APPROVED' || data.status === 'REJECTED' ? data.status : 'PENDING';
  return {
    id: String(data.id || ''),
    orderId: String(data.orderId || ''),
    userId: String(data.userId || ''),
    productId: String(data.productId || ''),
    amount: Number(data.amount || 0),
    utr: String(data.utr || ''),
    screenshotUrl: String(data.screenshotUrl || ''),
    status,
    verifiedBy: typeof data.verifiedBy === 'string' ? data.verifiedBy : undefined,
    rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : undefined,
    createdAt: normalizeTimestamp(data.createdAt),
    updatedAt: normalizeTimestamp(data.updatedAt),
  };
}

export function parseFirestoreDownload(data: Record<string, unknown>): DownloadLog {
  return {
    id: String(data.id || ''),
    orderId: String(data.orderId || ''),
    productId: String(data.productId || ''),
    productName: String(data.productName || ''),
    userId: String(data.userId || ''),
    customerEmail: String(data.customerEmail || ''),
    fileName: String(data.fileName || ''),
    downloadedAt: normalizeTimestamp(data.downloadedAt),
  };
}

export function parseFirestoreSettings(
  data: Record<string, unknown>,
  fallback: AdminSettings
): AdminSettings {
  return {
    id: String(data.id || fallback.id),
    upiId: typeof data.upiId === 'string' ? data.upiId : fallback.upiId,
    upiPayeeName:
      typeof data.upiPayeeName === 'string' && data.upiPayeeName.trim()
        ? data.upiPayeeName
        : fallback.upiPayeeName,
    qrImageUrl: typeof data.qrImageUrl === 'string' ? data.qrImageUrl : fallback.qrImageUrl,
    supportEmail:
      typeof data.supportEmail === 'string' ? data.supportEmail : fallback.supportEmail,
    supportHandle:
      typeof data.supportHandle === 'string' ? data.supportHandle : fallback.supportHandle,
    supportHours:
      typeof data.supportHours === 'string' ? data.supportHours : fallback.supportHours,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : fallback.updatedBy,
    updatedAt: normalizeTimestamp(data.updatedAt, fallback.updatedAt),
  };
}

export function parseFirestoreSupport(data: Record<string, unknown>): SupportMessage {
  return {
    id: String(data.id || ''),
    userId: String(data.userId || ''),
    name: String(data.name || ''),
    email: String(data.email || ''),
    subject: String(data.subject || ''),
    message: String(data.message || ''),
    status: data.status === 'resolved' ? 'resolved' : 'open',
    createdAt: normalizeTimestamp(data.createdAt),
  };
}
