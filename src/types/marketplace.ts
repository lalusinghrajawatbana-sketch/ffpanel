export type ProductCategory =
  | 'Premium Panel'
  | 'Tools'
  | 'Performance'
  | 'Overlays'
  | 'Other';

export type ProductColor = 'pink' | 'purple' | 'blue' | 'red';
export type ProductIcon = 'crown' | 'tools' | 'zap' | 'target' | 'smartphone';
export type ProductStatus = 'published' | 'draft';

export interface Product {
  id: string;
  name: string;
  description: string;
  category: ProductCategory;
  price: number;
  oldPrice?: number | null;
  version: string;
  tag: string;
  color: ProductColor;
  icon: ProductIcon;
  thumbnailUrl?: string;
  screenshots: string[];
  fileName?: string;
  fileSize?: number;
  fileMime?: string;
  privateFileId?: string;
  status: ProductStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type OrderStatus = 'PENDING_VERIFICATION' | 'PAID' | 'REJECTED';
export type PaymentStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Order {
  id: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  productId: string;
  productName: string;
  amount: number;
  status: OrderStatus;
  downloadRevoked: boolean;
  revokedReason?: string;
  paymentId: string;
  utr: string;
  screenshotUrl?: string;
  verifiedBy?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  orderId: string;
  userId: string;
  productId: string;
  amount: number;
  utr: string;
  screenshotUrl?: string;
  status: PaymentStatus;
  verifiedBy?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadLog {
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  userId: string;
  customerEmail: string;
  fileName: string;
  downloadedAt: string;
}

export interface AdminSettings {
  id: string;
  upiId: string;
  upiPayeeName: string;
  qrImageUrl: string;
  supportEmail: string;
  supportHandle: string;
  supportHours: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface SupportMessage {
  id: string;
  userId: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface AnalyticsSummary {
  totalProducts: number;
  publishedProducts: number;
  totalOrders: number;
  totalCustomers: number;
  totalRevenue: number;
  pendingPayments: number;
  paidOrders: number;
  rejectedOrders: number;
  totalDownloads: number;
  revenueByDay: { date: string; revenue: number; orders: number }[];
  categoryBreakdown: { category: string; count: number; revenue: number }[];
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
}
