import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Flame,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AdminSettings,
  AnalyticsSummary,
  DownloadLog,
  Order,
  Product,
  ProductCategory,
  ProductColor,
  ProductIcon,
  ProductStatus,
  SupportMessage,
} from '../types/marketplace';
import {
  ALLOWED_CATEGORIES,
  ALLOWED_COLORS,
  ALLOWED_ICONS,
  formatFileSize,
  formatINR,
} from '../lib/marketplaceLogic';
import {
  createProductAdmin,
  deleteProductAdmin,
  fetchAdminOverview,
  fetchProtectedProofBlobUrl,
  revokeOrderDownloadAdmin,
  toggleProductStatusAdmin,
  updateAdminSettings,
  updateProductAdmin,
  updateSupportStatusAdmin,
  verifyOrderAdmin,
} from '../lib/api';
import { ProductIconBadge } from './ProductIconBadge';

type AdminTab = 'overview' | 'products' | 'orders' | 'settings' | 'logs';

interface Props {
  adminEmail: string;
  adminToken: string | null;
  onExitToStore: () => void;
  onLogout: () => void;
  onStorefrontDataChanged: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

const EMPTY_FORM = {
  name: '',
  description: '',
  category: 'Premium Panel' as ProductCategory,
  price: '',
  oldPrice: '',
  version: 'v1.0.0',
  tag: 'NEW',
  color: 'purple' as ProductColor,
  icon: 'tools' as ProductIcon,
  status: 'published' as ProductStatus,
};

export function AdminDashboard({
  adminEmail,
  adminToken,
  onExitToStore,
  onLogout,
  onStorefrontDataChanged,
  onNotify,
}: Props) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [downloads, setDownloads] = useState<DownloadLog[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [settings, setSettings] = useState<AdminSettings | null>(null);

  // Product form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [shotFiles, setShotFiles] = useState<File[]>([]);
  const [productBinary, setProductBinary] = useState<File | null>(null);
  const [submittingProduct, setSubmittingProduct] = useState(false);

  // Orders filter & proof modal
  const [orderFilter, setOrderFilter] = useState<'ALL' | 'PENDING_VERIFICATION' | 'PAID' | 'REJECTED'>('ALL');
  const [proofModal, setProofModal] = useState<{
    order: Order;
    blobUrl: string;
  } | null>(null);
  const [rejectDraft, setRejectDraft] = useState<Record<string, string>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Settings form state
  const [upiId, setUpiId] = useState('');
  const [upiPayeeName, setUpiPayeeName] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportHandle, setSupportHandle] = useState('');
  const [supportHours, setSupportHours] = useState('');
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [qrPreview, setQrPreview] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminOverview(adminToken);
      setAnalytics(data.analytics);
      setProducts(data.products);
      setOrders(data.orders);
      setDownloads(data.downloads);
      setSupportMessages(data.supportMessages);
      setSettings(data.settings);
      setUpiId(data.settings.upiId || '');
      setUpiPayeeName(data.settings.upiPayeeName || 'ALL FF PANEL APP');
      setSupportEmail(data.settings.supportEmail || '');
      setSupportHandle(data.settings.supportHandle || '');
      setSupportHours(data.settings.supportHours || '');
      setQrPreview(data.settings.qrImageUrl || '');
    } catch (err) {
      onNotify(
        'error',
        'Failed to load admin overview',
        err instanceof Error ? err.message : 'Please check your admin session.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [adminToken]);

  useEffect(() => {
    return () => {
      if (proofModal?.blobUrl) {
        URL.revokeObjectURL(proofModal.blobUrl);
      }
    };
  }, [proofModal]);

  const resetProductForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setThumbFile(null);
    setShotFiles([]);
    setProductBinary(null);
  };

  const handleEditProduct = (p: Product) => {
    setEditingId(p.id);
    setForm({
      name: p.name,
      description: p.description,
      category: p.category,
      price: String(p.price),
      oldPrice: p.oldPrice ? String(p.oldPrice) : '',
      version: p.version,
      tag: p.tag,
      color: p.color,
      icon: p.icon,
      status: p.status,
    });
    setThumbFile(null);
    setShotFiles([]);
    setProductBinary(null);
    setTab('products');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingProduct(true);
    try {
      const fd = new FormData();
      fd.append('name', form.name.trim());
      fd.append('description', form.description.trim());
      fd.append('category', form.category);
      fd.append('price', form.price);
      if (form.oldPrice) fd.append('oldPrice', form.oldPrice);
      fd.append('version', form.version.trim() || 'v1.0.0');
      fd.append('tag', form.tag.trim() || 'NEW');
      fd.append('color', form.color);
      fd.append('icon', form.icon);
      fd.append('status', form.status);
      if (thumbFile) fd.append('thumbnail', thumbFile);
      for (const s of shotFiles.slice(0, 6)) {
        fd.append('screenshots', s);
      }
      if (productBinary) fd.append('productFile', productBinary);

      if (editingId) {
        await updateProductAdmin(editingId, fd, adminToken);
        onNotify('success', 'Product updated', `"${form.name}" changes are now live.`);
      } else {
        await createProductAdmin(fd, adminToken);
        onNotify(
          'success',
          'Product uploaded',
          form.status === 'published'
            ? `"${form.name}" is now published on the public storefront.`
            : `"${form.name}" saved as draft.`
        );
      }
      resetProductForm();
      await loadOverview();
      onStorefrontDataChanged();
    } catch (err) {
      onNotify(
        'error',
        'Product save failed',
        err instanceof Error ? err.message : 'Please verify all fields and file types.'
      );
    } finally {
      setSubmittingProduct(false);
    }
  };

  const handleToggleStatus = async (p: Product) => {
    const nextStatus = p.status === 'published' ? 'draft' : 'published';
    setActionBusyId(p.id);
    try {
      await toggleProductStatusAdmin(p.id, nextStatus, adminToken);
      onNotify(
        'info',
        nextStatus === 'published' ? 'Product published' : 'Product unpublished',
        `"${p.name}" is now ${nextStatus}.`
      );
      await loadOverview();
      onStorefrontDataChanged();
    } catch (err) {
      onNotify('error', 'Status update failed', err instanceof Error ? err.message : '');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDeleteProduct = async (p: Product) => {
    setActionBusyId(p.id);
    try {
      await deleteProductAdmin(p.id, adminToken);
      onNotify('success', 'Product deleted', `"${p.name}" was removed from the store.`);
      if (editingId === p.id) resetProductForm();
      await loadOverview();
      onStorefrontDataChanged();
    } catch (err) {
      onNotify('error', 'Delete failed', err instanceof Error ? err.message : '');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleVerifyOrder = async (order: Order, action: 'APPROVE' | 'REJECT') => {
    setActionBusyId(order.id);
    try {
      const reason = rejectDraft[order.id] || '';
      await verifyOrderAdmin(order.id, action, reason, adminToken, order);
      onNotify(
        action === 'APPROVE' ? 'success' : 'info',
        action === 'APPROVE' ? 'Payment approved (PAID)' : 'Order rejected',
        action === 'APPROVE'
          ? `Order ${order.id} is now PAID and secure download access is unlocked.`
          : `Order ${order.id} has been marked rejected.`
      );
      await loadOverview();
      onStorefrontDataChanged();
    } catch (err) {
      onNotify('error', 'Verification failed', err instanceof Error ? err.message : '');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRevokeToggle = async (order: Order) => {
    setActionBusyId(order.id);
    try {
      const nextRevoked = !order.downloadRevoked;
      await revokeOrderDownloadAdmin(
        order.id,
        nextRevoked,
        nextRevoked ? 'Revoked by administrator from dashboard' : '',
        adminToken
      );
      onNotify(
        'info',
        nextRevoked ? 'Download access revoked' : 'Download access restored',
        `Order ${order.id} download permissions updated immediately.`
      );
      await loadOverview();
      onStorefrontDataChanged();
    } catch (err) {
      onNotify('error', 'Revocation failed', err instanceof Error ? err.message : '');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleInspectProof = async (order: Order) => {
    if (!order.screenshotUrl) {
      onNotify('info', 'No screenshot uploaded', 'This historical order has no attached proof image.');
      return;
    }
    try {
      const blobUrl = await fetchProtectedProofBlobUrl(order.screenshotUrl, adminToken);
      setProofModal({ order, blobUrl });
    } catch (err) {
      onNotify('error', 'Unable to open proof', err instanceof Error ? err.message : '');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const fd = new FormData();
      fd.append('upiId', upiId.trim());
      fd.append('upiPayeeName', upiPayeeName.trim());
      fd.append('supportEmail', supportEmail.trim());
      fd.append('supportHandle', supportHandle.trim());
      fd.append('supportHours', supportHours.trim());
      if (qrFile) fd.append('qrImage', qrFile);

      const res = await updateAdminSettings(fd, adminToken);
      setSettings(res.settings);
      setQrPreview(res.settings.qrImageUrl || '');
      setQrFile(null);
      onNotify('success', 'Store settings updated', 'Your UPI QR code and checkout details are live.');
      onStorefrontDataChanged();
    } catch (err) {
      onNotify('error', 'Settings update failed', err instanceof Error ? err.message : '');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleSupportTicket = async (msg: SupportMessage) => {
    const nextStatus = msg.status === 'resolved' ? 'open' : 'resolved';
    try {
      await updateSupportStatusAdmin(msg.id, nextStatus, adminToken);
      await loadOverview();
      onNotify('success', 'Support ticket updated', `Marked as ${nextStatus}.`);
    } catch (err) {
      onNotify('error', 'Failed to update ticket', err instanceof Error ? err.message : '');
    }
  };

  const filteredOrders = orders.filter((o) =>
    orderFilter === 'ALL' ? true : o.status === orderFilter
  );

  const pendingCount = analytics?.pendingPayments ?? 0;

  return (
    <div className="min-h-screen bg-[#07060d] text-[#f7f4ff] flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full lg:w-[260px] shrink-0 bg-[#0d0a16] border-b lg:border-b-0 lg:border-r border-[#34214b] p-4 sm:p-5 flex flex-col justify-between gap-4">
        <div>
          <div className="flex items-center justify-between lg:justify-start gap-3 pb-4 border-b border-[#2b1b3e]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="ff-brand-mark shrink-0">
                <Flame size={28} />
              </span>
              <div className="min-w-0">
                <p className="font-display font-extrabold text-base tracking-tight truncate">
                  ALL <span className="text-[#ff315c]">FF</span> ADMIN
                </p>
                <p className="text-[11px] text-[#9f93ad] truncate">{adminEmail}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onExitToStore}
              className="lg:hidden ff-secondary-btn px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap"
            >
              Storefront
            </button>
          </div>

          <nav
            aria-label="Admin sections"
            className="mt-4 flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0"
          >
            {(
              [
                { id: 'overview', label: 'Analytics Overview', icon: BarChart3 },
                { id: 'products', label: 'Products & Upload', icon: Package },
                {
                  id: 'orders',
                  label: pendingCount > 0 ? `Orders (${pendingCount} pending)` : 'Orders & Payments',
                  icon: ShoppingBag,
                },
                { id: 'settings', label: 'UPI QR & Settings', icon: QrCode },
                { id: 'logs', label: 'Downloads & Support', icon: Download },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'ff-nav-active shadow-lg'
                      : 'text-[#c9b7d7] hover:bg-[#191128] hover:text-white'
                  }`}
                >
                  <Icon size={16} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:flex flex-col gap-2 pt-4 border-t border-[#2b1b3e]">
          <button
            type="button"
            onClick={onExitToStore}
            className="ff-secondary-btn w-full py-2.5 px-3.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft size={15} />
            Back to Public Store
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2.5 px-3.5 rounded-xl text-xs font-bold text-[#ff738f] hover:bg-[#3a111c]/60 border border-transparent hover:border-[#ff496f]/40 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut size={15} />
            Sign Out Admin
          </button>
        </div>
      </aside>

      {/* Main Admin Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="px-5 sm:px-8 py-4 border-b border-[#34214b] bg-[#0b0813]/90 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold text-[#c45cff] uppercase tracking-widest">
              Store Management Console
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
              {tab === 'overview' && 'Analytics & Revenue Overview'}
              {tab === 'products' && 'Digital Products & Upload Manager'}
              {tab === 'orders' && 'Payment Verification & Order Control'}
              {tab === 'settings' && 'UPI QR Code & Storefront Settings'}
              {tab === 'logs' && 'Download Activity & Support Tickets'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={loadOverview}
              disabled={loading}
              className="ff-secondary-btn px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                resetProductForm();
                setTab('products');
              }}
              className="ff-primary-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus size={15} />
              Upload Product
            </button>
          </div>
        </header>

        <main className="p-5 sm:p-8 flex-1 overflow-y-auto space-y-6">
          {/* TAB 1: ANALYTICS OVERVIEW */}
          {tab === 'overview' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
                {[
                  {
                    label: 'Total Revenue',
                    value: formatINR(analytics?.totalRevenue ?? 0),
                    sub: `${analytics?.paidOrders ?? 0} verified paid`,
                    icon: ShieldCheck,
                    accent: 'text-emerald-400',
                  },
                  {
                    label: 'Pending Payments',
                    value: String(analytics?.pendingPayments ?? 0),
                    sub: 'Awaiting manual check',
                    icon: Clock,
                    accent: 'text-amber-400',
                  },
                  {
                    label: 'Total Orders',
                    value: String(analytics?.totalOrders ?? 0),
                    sub: `${analytics?.rejectedOrders ?? 0} rejected`,
                    icon: ShoppingBag,
                    accent: 'text-[#e68aff]',
                  },
                  {
                    label: 'Total Products',
                    value: String(analytics?.totalProducts ?? 0),
                    sub: `${analytics?.publishedProducts ?? 0} published live`,
                    icon: Package,
                    accent: 'text-[#c45cff]',
                  },
                  {
                    label: 'Total Customers',
                    value: String(analytics?.totalCustomers ?? 0),
                    sub: `${analytics?.totalDownloads ?? 0} downloads logged`,
                    icon: Users,
                    accent: 'text-[#58a7ff]',
                  },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <div
                      key={kpi.label}
                      className="ff-panel rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-center justify-between text-xs text-[#a99db8]">
                        <span>{kpi.label}</span>
                        <Icon size={16} className={kpi.accent} />
                      </div>
                      <p className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white">
                        {kpi.value}
                      </p>
                      <p className="text-[11px] text-[#8d7fa0]">{kpi.sub}</p>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                <div className="xl:col-span-7 ff-panel rounded-2xl p-5">
                  <div className="mb-4">
                    <h2 className="font-display text-base font-bold text-white">
                      7-Day Verified Revenue (INR)
                    </h2>
                    <p className="text-xs text-[#9f93ad]">
                      Only admin-approved PAID orders are counted in revenue.
                    </p>
                  </div>
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={analytics?.revenueByDay || []}>
                        <defs>
                          <linearGradient id="ffRevGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#d11be9" stopOpacity={0.5} />
                            <stop offset="95%" stopColor="#6424ed" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#2d1f42" />
                        <XAxis dataKey="date" stroke="#9f93ad" fontSize={12} />
                        <YAxis stroke="#9f93ad" fontSize={12} />
                        <Tooltip
                          formatter={(value) => formatINR(Number(value ?? 0))}
                          contentStyle={{
                            backgroundColor: '#130d1e',
                            borderColor: '#6d35a3',
                            borderRadius: 12,
                            color: '#fff',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="revenue"
                          stroke="#e68aff"
                          strokeWidth={2.5}
                          fill="url(#ffRevGrad)"
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="xl:col-span-5 ff-panel rounded-2xl p-5">
                  <div className="mb-4">
                    <h2 className="font-display text-base font-bold text-white">
                      Revenue by Category
                    </h2>
                    <p className="text-xs text-[#9f93ad]">
                      Performance across digital product categories.
                    </p>
                  </div>
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics?.categoryBreakdown || []}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#2d1f42" />
                        <XAxis dataKey="category" stroke="#9f93ad" fontSize={11} />
                        <YAxis stroke="#9f93ad" fontSize={12} />
                        <Tooltip
                          formatter={(value) => formatINR(Number(value ?? 0))}
                          contentStyle={{
                            backgroundColor: '#130d1e',
                            borderColor: '#6d35a3',
                            borderRadius: 12,
                            color: '#fff',
                          }}
                        />
                        <Bar
                          dataKey="revenue"
                          fill="#ff315c"
                          radius={[6, 6, 0, 0]}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Quick Pending Payment Requests */}
              <div className="ff-panel rounded-2xl p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-display text-base font-bold text-white">
                    Pending Payment Verifications
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('orders')}
                    className="text-xs font-semibold text-[#c45cff] hover:text-white cursor-pointer"
                  >
                    Manage all orders →
                  </button>
                </div>
                {orders.filter((o) => o.status === 'PENDING_VERIFICATION').length === 0 ? (
                  <p className="text-xs text-[#9f93ad] py-4">
                    All payment requests have been reviewed. New customer UPI submissions will appear here immediately.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {orders
                      .filter((o) => o.status === 'PENDING_VERIFICATION')
                      .slice(0, 5)
                      .map((order) => (
                        <div
                          key={order.id}
                          className="rounded-xl bg-[#100c18] border border-[#46305d] p-3.5 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div>
                            <p className="text-sm font-semibold text-white">
                              {order.productName} ·{' '}
                              <span className="font-mono-tabular text-[#e68aff]">
                                {formatINR(order.amount)}
                              </span>
                            </p>
                            <p className="text-xs text-[#a99db8] font-mono-tabular">
                              {order.customerName} ({order.customerEmail}) · UTR: {order.utr}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleInspectProof(order)}
                              className="ff-secondary-btn px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              Inspect Proof
                            </button>
                            <button
                              type="button"
                              disabled={actionBusyId === order.id}
                              onClick={() => handleVerifyOrder(order, 'APPROVE')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                            >
                              Approve PAID
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: PRODUCTS & UPLOAD FORM */}
          {tab === 'products' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Upload / Edit Product Form */}
              <form
                onSubmit={handleSaveProduct}
                className="xl:col-span-5 ff-panel rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-[#c45cff] uppercase tracking-wider">
                      {editingId ? 'Edit Listing' : 'New Digital Product'}
                    </p>
                    <h2 className="font-display text-lg font-bold text-white">
                      {editingId ? 'Update Product Details' : 'Upload Digital Product'}
                    </h2>
                  </div>
                  {editingId && (
                    <button
                      type="button"
                      onClick={resetProductForm}
                      className="text-xs text-[#a99db8] hover:text-white cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div>
                  <label htmlFor="prod-name" className="block text-xs text-[#c9b7d7] mb-1">
                    Product Name *
                  </label>
                  <input
                    id="prod-name"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Pro HUD Studio Pack"
                    className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="prod-desc" className="block text-xs text-[#c9b7d7] mb-1">
                    Product Description *
                  </label>
                  <textarea
                    id="prod-desc"
                    required
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Describe features, compatibility, and included files..."
                    className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm resize-y"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="prod-category" className="block text-xs text-[#c9b7d7] mb-1">
                      Category *
                    </label>
                    <select
                      id="prod-category"
                      value={form.category}
                      onChange={(e) =>
                        setForm({ ...form, category: e.target.value as ProductCategory })
                      }
                      className="ff-input w-full rounded-xl px-3 py-2.5 text-sm"
                    >
                      {ALLOWED_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="prod-version" className="block text-xs text-[#c9b7d7] mb-1">
                      Version Number *
                    </label>
                    <input
                      id="prod-version"
                      required
                      value={form.version}
                      onChange={(e) => setForm({ ...form, version: e.target.value })}
                      placeholder="v2.0.0"
                      className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="prod-price" className="block text-xs text-[#c9b7d7] mb-1">
                      Price (INR) *
                    </label>
                    <input
                      id="prod-price"
                      type="number"
                      min="1"
                      required
                      value={form.price}
                      onChange={(e) => setForm({ ...form, price: e.target.value })}
                      placeholder="199"
                      className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label htmlFor="prod-oldprice" className="block text-xs text-[#c9b7d7] mb-1">
                      Compare Price (Optional)
                    </label>
                    <input
                      id="prod-oldprice"
                      type="number"
                      min="0"
                      value={form.oldPrice}
                      onChange={(e) => setForm({ ...form, oldPrice: e.target.value })}
                      placeholder="499"
                      className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="prod-tag" className="block text-xs text-[#c9b7d7] mb-1">
                      Label Tag
                    </label>
                    <input
                      id="prod-tag"
                      value={form.tag}
                      onChange={(e) => setForm({ ...form, tag: e.target.value })}
                      placeholder="NEW"
                      className="ff-input w-full rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="prod-color" className="block text-xs text-[#c9b7d7] mb-1">
                      Accent
                    </label>
                    <select
                      id="prod-color"
                      value={form.color}
                      onChange={(e) => setForm({ ...form, color: e.target.value as ProductColor })}
                      className="ff-input w-full rounded-xl px-2.5 py-2 text-xs"
                    >
                      {ALLOWED_COLORS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="prod-icon" className="block text-xs text-[#c9b7d7] mb-1">
                      Fallback Icon
                    </label>
                    <select
                      id="prod-icon"
                      value={form.icon}
                      onChange={(e) => setForm({ ...form, icon: e.target.value as ProductIcon })}
                      className="ff-input w-full rounded-xl px-2.5 py-2 text-xs"
                    >
                      {ALLOWED_ICONS.map((ic) => (
                        <option key={ic} value={ic}>
                          {ic}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#34214b]">
                  <div>
                    <label htmlFor="prod-thumb" className="block text-xs text-[#c9b7d7] mb-1">
                      Product Logo / Thumbnail (PNG, JPG, WEBP)
                    </label>
                    <input
                      id="prod-thumb"
                      type="file"
                      accept="image/*"
                      onChange={(e) => setThumbFile(e.target.files?.[0] ?? null)}
                      className="ff-input w-full rounded-xl px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label htmlFor="prod-shots" className="block text-xs text-[#c9b7d7] mb-1">
                      Product Screenshots (up to 6 images)
                    </label>
                    <input
                      id="prod-shots"
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => setShotFiles(Array.from(e.target.files || []).slice(0, 6))}
                      className="ff-input w-full rounded-xl px-3 py-2 text-xs"
                    />
                    {shotFiles.length > 0 && (
                      <p className="text-[11px] text-[#c45cff] mt-1">
                        {shotFiles.length} screenshot(s) selected
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="prod-binary" className="block text-xs text-[#c9b7d7] mb-1">
                      Private Deliverable File (APK, ZIP, PDF, RAR, 7Z — max 100 MB)
                    </label>
                    <input
                      id="prod-binary"
                      type="file"
                      accept=".apk,.zip,.pdf,.json,.txt,.rar,.7z"
                      onChange={(e) => setProductBinary(e.target.files?.[0] ?? null)}
                      className="ff-input w-full rounded-xl px-3 py-2 text-xs"
                    />
                    <p className="text-[11px] text-[#8d7fa0] mt-1">
                      Stored in the private server vault. Never exposed publicly; delivered only via short-lived signed links.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="prod-status" className="block text-xs text-[#c9b7d7] mb-1">
                      Publish Status
                    </label>
                    <select
                      id="prod-status"
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value as ProductStatus })}
                      className="ff-input w-full rounded-xl px-3 py-2.5 text-sm"
                    >
                      <option value="published">Published (Live on Storefront immediately)</option>
                      <option value="draft">Draft (Hidden from public storefront)</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingProduct}
                  className="ff-primary-btn w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload size={16} />
                  {submittingProduct
                    ? 'Uploading...'
                    : editingId
                      ? 'Save Product Changes'
                      : 'Publish Digital Product'}
                </button>
              </form>

              {/* Existing Products Table */}
              <div className="xl:col-span-7 ff-panel rounded-2xl p-5 sm:p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-display text-lg font-bold text-white">
                    Store Products ({products.length})
                  </h2>
                  <span className="text-xs text-[#9f93ad]">
                    Published items sync instantly to storefront
                  </span>
                </div>

                {products.length === 0 ? (
                  <p className="text-sm text-[#9f93ad] py-8 text-center">
                    No products uploaded yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {products.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[#100c18] border border-[#3e2b50] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <ProductIconBadge
                            name={p.name}
                            thumbnailUrl={p.thumbnailUrl}
                            icon={p.icon}
                            color={p.color}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-semibold text-sm text-white truncate">
                                {p.name}
                              </h3>
                              <span
                                className={`text-[11px] font-bold ${
                                  p.status === 'published' ? 'text-emerald-400' : 'text-amber-400'
                                }`}
                              >
                                {p.status === 'published' ? 'Published' : 'Draft'}
                              </span>
                            </div>
                            <p className="text-xs text-[#a99db8] font-mono-tabular mt-0.5">
                              {p.category} · {p.version} · {formatINR(p.price)} ·{' '}
                              {p.fileName || 'package.zip'} ({formatFileSize(p.fileSize)})
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <button
                            type="button"
                            disabled={actionBusyId === p.id}
                            onClick={() => handleToggleStatus(p)}
                            aria-label={`${p.status === 'published' ? 'Unpublish' : 'Publish'} ${p.name}`}
                            className="ff-secondary-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            {p.status === 'published' ? <EyeOff size={13} /> : <Eye size={13} />}
                            {p.status === 'published' ? 'Unpublish' : 'Publish'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditProduct(p)}
                            aria-label={`Edit ${p.name}`}
                            className="ff-secondary-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 size={13} />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={actionBusyId === p.id}
                            onClick={() => handleDeleteProduct(p)}
                            aria-label={`Delete ${p.name}`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#3a111c] text-[#ff6b86] border border-[#ff496f]/40 hover:bg-[#521526] flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={13} />
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: ORDERS & PAYMENT VERIFICATION */}
          {tab === 'orders' && (
            <div className="ff-panel rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    Customer Orders & Manual Payment Verification
                  </h2>
                  <p className="text-xs text-[#9f93ad] mt-0.5">
                    Verify UTR & uploaded screenshot evidence before marking an order PAID.
                  </p>
                </div>

                <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#0e0a16] border border-[#34214b]">
                  {(
                    [
                      ['ALL', 'All'],
                      ['PENDING_VERIFICATION', 'Pending'],
                      ['PAID', 'Paid'],
                      ['REJECTED', 'Rejected'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setOrderFilter(key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        orderFilter === key ? 'ff-nav-active' : 'text-[#b5a7c7] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredOrders.length === 0 ? (
                <p className="text-sm text-[#9f93ad] py-8 text-center">
                  No orders match this status filter.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {filteredOrders.map((order) => (
                    <article
                      key={order.id}
                      data-testid={`admin-order-${order.id}`}
                      className="rounded-xl bg-[#100c18] border border-[#3e2b50] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-semibold text-sm text-white">
                              {order.productName}
                            </h3>
                            <span className="font-mono-tabular text-sm font-bold text-[#e68aff]">
                              {formatINR(order.amount)}
                            </span>
                            <span
                              className={`text-xs font-bold ${
                                order.status === 'PAID'
                                  ? 'text-emerald-400'
                                  : order.status === 'PENDING_VERIFICATION'
                                    ? 'text-amber-400'
                                    : 'text-[#ff6b86]'
                              }`}
                            >
                              · {order.status}
                            </span>
                            {order.downloadRevoked && (
                              <span className="text-xs font-bold text-[#ff6b86]">
                                · DOWNLOAD REVOKED
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#b5a7c7]">
                            Customer: <strong className="text-white">{order.customerName}</strong> (
                            {order.customerEmail})
                          </p>
                          <p className="text-xs font-mono-tabular text-[#9f93ad]">
                            Order ID: {order.id} · UTR/Ref: <strong className="text-white">{order.utr}</strong> ·{' '}
                            {new Date(order.createdAt).toLocaleString()}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleInspectProof(order)}
                            className="ff-secondary-btn px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <ImageIcon size={14} />
                            View Proof
                          </button>

                          {order.status !== 'PAID' && (
                            <button
                              type="button"
                              disabled={actionBusyId === order.id}
                              onClick={() => handleVerifyOrder(order, 'APPROVE')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 size={14} />
                              Approve Payment
                            </button>
                          )}

                          {order.status === 'PAID' && (
                            <button
                              type="button"
                              disabled={actionBusyId === order.id}
                              onClick={() => handleRevokeToggle(order)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                                order.downloadRevoked
                                  ? 'bg-emerald-700 hover:bg-emerald-600 text-white'
                                  : 'bg-[#3a111c] hover:bg-[#521526] text-[#ff6b86] border border-[#ff496f]/40'
                              }`}
                            >
                              {order.downloadRevoked ? <RotateCcw size={14} /> : <Ban size={14} />}
                              {order.downloadRevoked ? 'Restore Download' : 'Revoke Download'}
                            </button>
                          )}
                        </div>
                      </div>

                      {order.status !== 'REJECTED' && (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2.5 border-t border-[#2a1d39]">
                          <input
                            type="text"
                            aria-label={`Rejection reason for order ${order.id}`}
                            value={rejectDraft[order.id] || ''}
                            onChange={(e) =>
                              setRejectDraft((prev) => ({
                                ...prev,
                                [order.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional rejection reason (e.g. UTR not found in bank statement)"
                            className="ff-input flex-1 rounded-lg px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={actionBusyId === order.id}
                            onClick={() => handleVerifyOrder(order, 'REJECT')}
                            className="px-3 py-1.5 rounded-lg bg-[#3a111c] hover:bg-[#521526] text-[#ff6b86] border border-[#ff496f]/40 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <XCircle size={14} />
                            Reject Order
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: UPI QR & STORE SETTINGS */}
          {tab === 'settings' && (
            <form
              onSubmit={handleSaveSettings}
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              <div className="lg:col-span-5 ff-panel rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-white">Active UPI QR Code</h2>
                <p className="text-xs text-[#9f93ad] leading-relaxed">
                  Upload your verified merchant UPI QR code image. Customers immediately see this QR code when clicking Buy Now.
                </p>

                <div className="p-4 rounded-xl bg-[#100c18] border border-[#3e2b50] flex flex-col items-center gap-3">
                  <div className="w-52 h-52 rounded-xl bg-white p-3 grid place-items-center overflow-hidden">
                    {qrPreview ? (
                      <img
                        src={qrPreview}
                        alt="Active seller UPI QR code"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="text-center text-[#5d2876] p-3">
                        <QrCode size={72} className="mx-auto mb-2" />
                        <p className="text-xs font-extrabold">NO QR UPLOADED</p>
                      </div>
                    )}
                  </div>
                  <p className="text-xs font-mono-tabular text-[#d9c7ee]">
                    {upiId || 'Not configured'}
                  </p>
                </div>

                <div>
                  <label htmlFor="settings-qr-file" className="block text-xs text-[#c9b7d7] mb-1.5">
                    Upload New UPI QR Image (PNG, JPG, WEBP)
                  </label>
                  <input
                    id="settings-qr-file"
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      setQrFile(f);
                      if (f) {
                        setQrPreview(URL.createObjectURL(f));
                      }
                    }}
                    className="ff-input w-full rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="lg:col-span-7 ff-panel rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-white">
                  UPI Payee & Support Information
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="settings-payee" className="block text-xs text-[#c9b7d7] mb-1">
                      UPI Payee / Store Name
                    </label>
                    <input
                      id="settings-payee"
                      required
                      value={upiPayeeName}
                      onChange={(e) => setUpiPayeeName(e.target.value)}
                      className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-upi" className="block text-xs text-[#c9b7d7] mb-1">
                      UPI ID (VPA)
                    </label>
                    <input
                      id="settings-upi"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="yourstore@upi"
                      className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="settings-email" className="block text-xs text-[#c9b7d7] mb-1">
                      Support Email
                    </label>
                    <input
                      id="settings-email"
                      type="email"
                      value={supportEmail}
                      onChange={(e) => setSupportEmail(e.target.value)}
                      className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-handle" className="block text-xs text-[#c9b7d7] mb-1">
                      Support Handle (Telegram / Discord)
                    </label>
                    <input
                      id="settings-handle"
                      value={supportHandle}
                      onChange={(e) => setSupportHandle(e.target.value)}
                      className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="settings-hours" className="block text-xs text-[#c9b7d7] mb-1">
                    Support Hours
                  </label>
                  <input
                    id="settings-hours"
                    value={supportHours}
                    onChange={(e) => setSupportHours(e.target.value)}
                    className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="ff-primary-btn px-6 py-3 rounded-xl font-bold text-sm cursor-pointer"
                >
                  {savingSettings ? 'Saving Settings...' : 'Save UPI QR & Store Settings'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 5: DOWNLOAD LOGS & SUPPORT */}
          {tab === 'logs' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-7 ff-panel rounded-2xl p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-white mb-4 flex items-center gap-2">
                  <Download size={18} className="text-[#c45cff]" />
                  Download Activity Audit Log ({downloads.length})
                </h2>
                {downloads.length === 0 ? (
                  <p className="text-xs text-[#9f93ad] py-6">No customer downloads recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#34214b] text-[#9f93ad]">
                          <th className="py-2.5 pr-3 font-semibold">Timestamp</th>
                          <th className="py-2.5 pr-3 font-semibold">Customer</th>
                          <th className="py-2.5 pr-3 font-semibold">Product / File</th>
                          <th className="py-2.5 font-semibold">Order</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#251836]">
                        {downloads.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2.5 pr-3 font-mono-tabular text-[#b5a7c7] whitespace-nowrap">
                              {new Date(d.downloadedAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 pr-3 text-white">{d.customerEmail}</td>
                            <td className="py-2.5 pr-3">
                              <span className="text-white font-medium block">{d.productName}</span>
                              <span className="font-mono-tabular text-[11px] text-[#9f93ad]">
                                {d.fileName}
                              </span>
                            </td>
                            <td className="py-2.5 font-mono-tabular text-[#c45cff]">{d.orderId}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="xl:col-span-5 ff-panel rounded-2xl p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-white mb-4 flex items-center gap-2">
                  <MessageSquare size={18} className="text-[#ff496f]" />
                  Customer Support Tickets ({supportMessages.length})
                </h2>
                {supportMessages.length === 0 ? (
                  <p className="text-xs text-[#9f93ad] py-6">No support inquiries yet.</p>
                ) : (
                  <div className="space-y-3">
                    {supportMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className="rounded-xl bg-[#100c18] border border-[#3e2b50] p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-white">{msg.subject}</p>
                            <p className="text-[11px] text-[#a99db8]">
                              {msg.name} · {msg.email}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleSupportTicket(msg)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                              msg.status === 'resolved'
                                ? 'bg-emerald-900/60 text-emerald-300 border border-emerald-500/40'
                                : 'bg-amber-900/50 text-amber-300 border border-amber-500/40'
                            }`}
                          >
                            {msg.status === 'resolved' ? 'Resolved' : 'Mark Resolved'}
                          </button>
                        </div>
                        <p className="text-xs text-[#c8bdd5] leading-relaxed">{msg.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Protected Payment Proof Lightbox */}
      {proofModal && (
        <div
          className="fixed inset-0 z-50 bg-[#030207]/90 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Payment verification screenshot"
          onClick={() => setProofModal(null)}
        >
          <div
            className="max-w-xl w-full rounded-2xl bg-[#171020] border border-[#8742b1] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  Payment Evidence — {proofModal.order.id}
                </h3>
                <p className="text-xs font-mono-tabular text-[#c45cff]">
                  UTR: {proofModal.order.utr} · Amount: {formatINR(proofModal.order.amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProofModal(null)}
                aria-label="Close payment screenshot"
                className="w-8 h-8 rounded-lg border border-[#3e2b50] text-white grid place-items-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-auto rounded-xl bg-[#090610] border border-[#34214b] p-2">
              <img
                src={proofModal.blobUrl}
                alt={`Payment screenshot for order ${proofModal.order.id}`}
                className="w-full h-auto rounded-lg object-contain"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setProofModal(null)}
                className="ff-secondary-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                Close
              </button>
              {proofModal.order.status !== 'PAID' && (
                <button
                  type="button"
                  onClick={async () => {
                    const o = proofModal.order;
                    setProofModal(null);
                    await handleVerifyOrder(o, 'APPROVE');
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  Approve Payment (PAID)
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
