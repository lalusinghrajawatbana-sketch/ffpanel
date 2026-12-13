import type {
  AdminSettings,
  AnalyticsSummary,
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
import {
  ALLOWED_CATEGORIES,
  ALLOWED_COLORS,
  ALLOWED_ICONS,
  computeDashboardAnalytics,
} from './marketplaceLogic';
import { buildFirestoreProductPayload, mergeById } from './firestoreSyncLogic';
import {
  auth,
  db,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  OperationType,
  handleFirestoreError,
  fetchPublishedProductsFromFirestore,
  fetchAdminSettingsFromFirestore,
  fetchMyCloudOrdersAndDownloads,
  fetchAdminCloudSnapshot,
  persistOrderAndPaymentToFirestore,
  persistDownloadLogToFirestore,
  persistSupportMessageToFirestore,
  updateOrderVerificationInFirestore,
  updateOrderRevocationInFirestore,
  updateSupportStatusInFirestore,
} from './firebase';

export interface BootstrapResponse {
  products: Product[];
  settings: AdminSettings;
  adminSetupRequired: boolean;
  envAdminConfigured: boolean;
}

export interface AdminOverviewResponse {
  analytics: AnalyticsSummary;
  products: Product[];
  orders: Order[];
  payments: Payment[];
  downloads: DownloadLog[];
  supportMessages: SupportMessage[];
  settings: AdminSettings;
}

const DEFAULT_FALLBACK_SETTINGS: AdminSettings = {
  id: 'storefront',
  upiId: 'allffpanel@upi',
  upiPayeeName: 'ALL FF PANEL APP',
  qrImageUrl: '',
  supportEmail: 'support@allffpanelapp.com',
  supportHandle: '@AllFFPanelSupport',
  supportHours: 'Daily 10:00 AM – 10:00 PM IST',
  updatedBy: 'system',
  updatedAt: new Date().toISOString(),
};

const DEFAULT_FALLBACK_PRODUCTS: Product[] = [
  {
    id: 'prod_ff_panel_pro',
    name: 'FF Panel Pro',
    category: 'Premium Panel',
    description:
      'Premium HUD layout preset designer, custom crosshair overlay guide, and 4-finger claw configuration templates for competitive mobile setups.',
    price: 199,
    oldPrice: 499,
    version: 'v3.2.0',
    icon: 'crown',
    color: 'pink',
    tag: 'POPULAR',
    thumbnailUrl: '',
    screenshots: [],
    fileName: 'ff-panel-pro-v3.2.0.zip',
    fileSize: 0,
    fileMime: 'application/zip',
    status: 'published',
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_ff_tools_pack',
    name: 'FF Tools Pack',
    category: 'Tools',
    description:
      'Collection of lawful gaming utility tools: sensitivity converter, touch response checklist, tournament match tracker, and team scrim sheets.',
    price: 129,
    oldPrice: 299,
    version: 'v2.1.4',
    icon: 'tools',
    color: 'purple',
    tag: 'NEW',
    thumbnailUrl: '',
    screenshots: [],
    fileName: 'ff-tools-pack-v2.1.4.zip',
    fileSize: 0,
    fileMime: 'application/zip',
    status: 'published',
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_gaming_utility',
    name: 'Gaming Utility',
    category: 'Performance',
    description:
      'Device performance & thermal optimization workbook with Android game-mode profiles, battery calibration guides, and frame-pacing diagnostics.',
    price: 149,
    oldPrice: 399,
    version: 'v1.8.0',
    icon: 'zap',
    color: 'blue',
    tag: 'FEATURED',
    thumbnailUrl: '',
    screenshots: [],
    fileName: 'gaming-utility-v1.8.0.zip',
    fileSize: 0,
    fileMime: 'application/zip',
    status: 'published',
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_custom_panel',
    name: 'Custom Panel',
    category: 'Overlays',
    description:
      'Animated dark-neon OBS & mobile stream overlay pack with customizable facecam frames, alert banners, scoreboard widgets, and source assets.',
    price: 249,
    oldPrice: 599,
    version: 'v4.0.1',
    icon: 'target',
    color: 'red',
    tag: 'PREMIUM',
    thumbnailUrl: '',
    screenshots: [],
    fileName: 'custom-panel-v4.0.1.zip',
    fileSize: 0,
    fileMime: 'application/zip',
    status: 'published',
    createdBy: 'system',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

async function resolveBearerToken(overrideToken?: string | null): Promise<string | null> {
  if (overrideToken) return overrideToken;
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }
  return null;
}

class BackendUnavailableError extends Error {
  constructor(message = 'Express API backend is not available on static hosting.') {
    super(message);
    this.name = 'BackendUnavailableError';
  }
}

async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const bearer = await resolveBearerToken(token);
  const headers = new Headers(options.headers || {});
  if (bearer) {
    headers.set('Authorization', `Bearer ${bearer}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(url, { ...options, headers });
  } catch {
    throw new BackendUnavailableError();
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    // Static hosts like Firebase Hosting return HTML/404 for /api/* routes
    throw new BackendUnavailableError(`Non-JSON response (${res.status}) from ${url}`);
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchBootstrap(token?: string | null): Promise<BootstrapResponse> {
  const [serverData, cloudProducts] = await Promise.all([
    apiFetch<BootstrapResponse>('/api/bootstrap', {}, token).catch(() => null),
    fetchPublishedProductsFromFirestore(),
  ]);

  const baseSettings = serverData?.settings || DEFAULT_FALLBACK_SETTINGS;
  const cloudSettings = await fetchAdminSettingsFromFirestore(baseSettings);

  const baseProducts = serverData?.products || (cloudProducts.length > 0 ? [] : DEFAULT_FALLBACK_PRODUCTS);
  const mergedProducts = mergeById(cloudProducts, baseProducts).filter(
    (p) => p.status === 'published'
  );

  return {
    products: mergedProducts,
    settings: cloudSettings,
    adminSetupRequired: serverData?.adminSetupRequired ?? false,
    envAdminConfigured: serverData?.envAdminConfigured ?? false,
  };
}

type AdminAuthResponse = {
  token: string;
  admin: { id: string; email: string; name: string; role: 'admin' };
};

export function claimAdminAccount(payload: {
  email: string;
  password: string;
  displayName: string;
}): Promise<AdminAuthResponse> {
  return apiFetch<AdminAuthResponse>('/api/admin/auth/claim', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).catch((err) => {
    if (err instanceof BackendUnavailableError) {
      throw new Error(
        'Username/password admin login requires the Node.js server. On static Firebase Hosting, please click "Continue with Authorized Google Admin" below.'
      );
    }
    throw err;
  });
}

export function loginAdminAccount(payload: {
  email: string;
  password: string;
}): Promise<AdminAuthResponse> {
  return apiFetch<AdminAuthResponse>('/api/admin/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).catch((err) => {
    if (err instanceof BackendUnavailableError) {
      throw new Error(
        'Username/password admin login requires the Node.js server. On static Firebase Hosting, please click "Continue with Authorized Google Admin" below.'
      );
    }
    throw err;
  });
}

export async function fetchAdminOverview(token?: string | null): Promise<AdminOverviewResponse> {
  const [serverData, cloud] = await Promise.all([
    apiFetch<AdminOverviewResponse>('/api/admin/overview', {}, token).catch(() => null),
    fetchAdminCloudSnapshot(DEFAULT_FALLBACK_SETTINGS),
  ]);

  if (!serverData && !cloud) {
    throw new Error('Unable to load admin overview. Please sign in with your Authorized Google Admin account.');
  }

  const products = mergeById(cloud?.products || [], serverData?.products || []);
  const orders = mergeById(cloud?.orders || [], serverData?.orders || []);
  const payments = mergeById(cloud?.payments || [], serverData?.payments || []);
  const downloads = mergeById(cloud?.downloads || [], serverData?.downloads || []);
  const supportMessages = mergeById(cloud?.supportMessages || [], serverData?.supportMessages || []);
  const baseAnalytics = computeDashboardAnalytics(products, orders, downloads);

  return {
    analytics: {
      ...baseAnalytics,
      totalCustomers: Math.max(baseAnalytics.totalCustomers, cloud?.userCount || 0),
    },
    products,
    orders,
    payments,
    downloads,
    supportMessages,
    settings: cloud?.settings || serverData?.settings || DEFAULT_FALLBACK_SETTINGS,
  };
}

function buildProductFromFormData(id: string, formData: FormData, createdBy: string): Product {
  const now = new Date().toISOString();
  const catRaw = String(formData.get('category') || 'Other') as ProductCategory;
  const colorRaw = String(formData.get('color') || 'purple') as ProductColor;
  const iconRaw = String(formData.get('icon') || 'tools') as ProductIcon;
  const statusRaw = String(formData.get('status') || 'published') as ProductStatus;
  const price = Math.max(1, Number(formData.get('price') || 1));
  const oldPriceNum = Number(formData.get('oldPrice') || 0);
  const productFile = formData.get('productFile');
  const fileName = productFile instanceof File ? productFile.name : '';
  const fileSize = productFile instanceof File ? productFile.size : 0;

  return {
    id,
    name: String(formData.get('name') || '').trim(),
    description: String(formData.get('description') || '').trim(),
    category: ALLOWED_CATEGORIES.includes(catRaw) ? catRaw : 'Other',
    price,
    oldPrice: oldPriceNum > price ? oldPriceNum : null,
    version: String(formData.get('version') || 'v1.0.0').trim(),
    tag: String(formData.get('tag') || 'NEW').trim(),
    color: ALLOWED_COLORS.includes(colorRaw) ? colorRaw : 'purple',
    icon: ALLOWED_ICONS.includes(iconRaw) ? iconRaw : 'tools',
    thumbnailUrl: '',
    screenshots: [],
    fileName,
    fileSize,
    fileMime: 'application/zip',
    status: statusRaw === 'draft' ? 'draft' : 'published',
    createdBy,
    createdAt: now,
    updatedAt: now,
  };
}

export async function createProductAdmin(
  formData: FormData,
  token?: string | null
): Promise<{ product: Product }> {
  let result: { product: Product } | null = null;
  try {
    result = await apiFetch<{ product: Product }>(
      '/api/admin/products',
      { method: 'POST', body: formData },
      token
    );
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
  }

  if (auth.currentUser?.emailVerified) {
    const product =
      result?.product ||
      buildProductFromFormData(
        `prod_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        formData,
        auth.currentUser.uid
      );
    const payload = buildFirestoreProductPayload(product, auth.currentUser.uid, serverTimestamp());
    await setDoc(doc(db, 'products', product.id), payload);
    return { product };
  }

  if (result) return result;
  throw new Error('Please sign in with your Authorized Google Admin account to save products to Cloud Firestore.');
}

export async function updateProductAdmin(
  id: string,
  formData: FormData,
  token?: string | null
): Promise<{ product: Product }> {
  let result: { product: Product } | null = null;
  try {
    result = await apiFetch<{ product: Product }>(
      `/api/admin/products/${encodeURIComponent(id)}`,
      { method: 'PUT', body: formData },
      token
    );
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
  }

  if (auth.currentUser?.emailVerified) {
    const p =
      result?.product || buildProductFromFormData(id, formData, auth.currentUser.uid);
    try {
      await updateDoc(doc(db, 'products', p.id), {
        name: p.name.trim().slice(0, 120),
        description: p.description.trim().slice(0, 2000),
        category: p.category,
        price: p.price,
        ...(p.oldPrice ? { oldPrice: p.oldPrice } : {}),
        version: p.version.slice(0, 40),
        tag: p.tag.slice(0, 32),
        color: p.color,
        icon: p.icon,
        thumbnailUrl: (p.thumbnailUrl || '').slice(0, 500),
        screenshots: p.screenshots.slice(0, 8),
        status: p.status,
        updatedAt: serverTimestamp(),
      });
    } catch {
      const payload = buildFirestoreProductPayload(p, auth.currentUser.uid, serverTimestamp());
      await setDoc(doc(db, 'products', p.id), payload);
    }
    return { product: p };
  }

  if (result) return result;
  throw new Error('Please sign in with your Authorized Google Admin account to update products.');
}

export async function toggleProductStatusAdmin(
  id: string,
  status: 'published' | 'draft',
  token?: string | null
): Promise<{ product: Product }> {
  let result: { product: Product } | null = null;
  try {
    result = await apiFetch<{ product: Product }>(
      `/api/admin/products/${encodeURIComponent(id)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      token
    );
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
  }

  if (auth.currentUser?.emailVerified) {
    await updateDoc(doc(db, 'products', id), { status, updatedAt: serverTimestamp() });
    if (result) return result;
    return {
      product: {
        ...DEFAULT_FALLBACK_PRODUCTS[0],
        id,
        status,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  if (result) return result;
  throw new Error('Please sign in with your Authorized Google Admin account.');
}

export async function deleteProductAdmin(
  id: string,
  token?: string | null
): Promise<{ deleted: boolean; id: string }> {
  let result: { deleted: boolean; id: string } | null = null;
  try {
    result = await apiFetch<{ deleted: boolean; id: string }>(
      `/api/admin/products/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    );
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
  }

  if (auth.currentUser?.emailVerified) {
    try {
      await deleteDoc(doc(db, 'products', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `products/${id}`);
    }
    return { deleted: true, id };
  }

  if (result) return result;
  throw new Error('Please sign in with your Authorized Google Admin account.');
}

export async function updateAdminSettings(
  formData: FormData,
  token?: string | null
): Promise<{ settings: AdminSettings }> {
  let result: { settings: AdminSettings } | null = null;
  try {
    result = await apiFetch<{ settings: AdminSettings }>(
      '/api/admin/settings',
      { method: 'PUT', body: formData },
      token
    );
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
  }

  if (auth.currentUser?.emailVerified) {
    const nextSettings: AdminSettings = result?.settings || {
      id: 'storefront',
      upiId: String(formData.get('upiId') || '').trim().slice(0, 120),
      upiPayeeName:
        String(formData.get('upiPayeeName') || 'ALL FF PANEL APP').trim().slice(0, 120) ||
        'ALL FF PANEL APP',
      qrImageUrl: '',
      supportEmail: String(formData.get('supportEmail') || '').trim().slice(0, 200),
      supportHandle: String(formData.get('supportHandle') || '').trim().slice(0, 120),
      supportHours: String(formData.get('supportHours') || '').trim().slice(0, 120),
      updatedBy: auth.currentUser.uid,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'admin_settings', 'storefront'), {
      id: 'storefront',
      upiId: (nextSettings.upiId || '').slice(0, 120),
      upiPayeeName: (nextSettings.upiPayeeName || 'ALL FF PANEL APP').slice(0, 120),
      qrImageUrl: (nextSettings.qrImageUrl || '').slice(0, 500),
      supportEmail: (nextSettings.supportEmail || '').slice(0, 200),
      supportHandle: (nextSettings.supportHandle || '').slice(0, 120),
      supportHours: (nextSettings.supportHours || '').slice(0, 120),
      updatedBy: auth.currentUser.uid,
      updatedAt: serverTimestamp(),
    });
    return { settings: nextSettings };
  }

  if (result) return result;
  throw new Error('Please sign in with your Authorized Google Admin account.');
}

export async function submitCustomerOrder(
  formData: FormData,
  token?: string | null,
  selectedProduct?: Product
): Promise<{
  order: Order;
  payment: Payment;
  customerToken: string;
  message: string;
}> {
  try {
    const result = await apiFetch<{
      order: Order;
      payment: Payment;
      customerToken: string;
      message: string;
    }>('/api/orders', { method: 'POST', body: formData }, token);

    await persistOrderAndPaymentToFirestore(result.order, result.payment);
    return result;
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
    if (!auth.currentUser?.emailVerified || !selectedProduct) {
      throw new Error(
        'Please sign in with Google first to submit your order directly to Cloud Firestore.'
      );
    }
    const now = new Date().toISOString();
    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const paymentId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const customerName = String(formData.get('customerName') || auth.currentUser.displayName || 'Customer').trim();
    const customerEmail = String(formData.get('customerEmail') || auth.currentUser.email || '').trim();
    const utr = String(formData.get('utr') || '').trim();

    const order: Order = {
      id: orderId,
      userId: auth.currentUser.uid,
      customerName,
      customerEmail,
      productId: selectedProduct.id,
      productName: selectedProduct.name,
      amount: selectedProduct.price,
      status: 'PENDING_VERIFICATION',
      downloadRevoked: false,
      paymentId,
      utr,
      screenshotUrl: '',
      createdAt: now,
      updatedAt: now,
    };
    const payment: Payment = {
      id: paymentId,
      orderId,
      userId: auth.currentUser.uid,
      productId: selectedProduct.id,
      amount: selectedProduct.price,
      utr,
      screenshotUrl: '',
      status: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await persistOrderAndPaymentToFirestore(order, payment);
    if (!ok) {
      throw new Error('Could not save order to Cloud Firestore. Ensure the product is published in Firestore.');
    }
    return {
      order,
      payment,
      customerToken: '',
      message: 'Payment submitted to Cloud Firestore for manual admin verification.',
    };
  }
}

export async function fetchMyOrders(token?: string | null): Promise<{
  orders: Order[];
  downloads: DownloadLog[];
}> {
  const uid = auth.currentUser?.uid;
  const [serverRes, cloudRes] = await Promise.all([
    apiFetch<{ orders: Order[]; downloads: DownloadLog[] }>('/api/orders/mine', {}, token).catch(
      () => ({ orders: [] as Order[], downloads: [] as DownloadLog[] })
    ),
    uid
      ? fetchMyCloudOrdersAndDownloads(uid)
      : Promise.resolve({ orders: [] as Order[], downloads: [] as DownloadLog[] }),
  ]);

  return {
    orders: mergeById(cloudRes.orders, serverRes.orders),
    downloads: mergeById(cloudRes.downloads, serverRes.downloads),
  };
}

export async function verifyOrderAdmin(
  orderId: string,
  action: 'APPROVE' | 'REJECT',
  reason: string,
  token?: string | null,
  orderRef?: Order
): Promise<{ order: Order; payment?: Payment }> {
  let res: { order: Order; payment?: Payment } | null = null;
  try {
    res = await apiFetch<{ order: Order; payment?: Payment }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/verify`,
      { method: 'POST', body: JSON.stringify({ action, reason }) },
      token
    );
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
  }

  const orderToSync =
    res?.order ||
    orderRef ||
    ({
      id: orderId,
      paymentId: '',
    } as Order);

  await updateOrderVerificationInFirestore(orderToSync, res?.payment, action, reason);
  if (res) return res;

  return {
    order: {
      ...orderToSync,
      status: action === 'APPROVE' ? 'PAID' : 'REJECTED',
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function revokeOrderDownloadAdmin(
  orderId: string,
  revoked: boolean,
  reason: string,
  token?: string | null
): Promise<{ order: Order }> {
  let res: { order: Order } | null = null;
  try {
    res = await apiFetch<{ order: Order }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/revoke`,
      { method: 'POST', body: JSON.stringify({ revoked, reason }) },
      token
    );
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
  }

  await updateOrderRevocationInFirestore(orderId, revoked, reason);
  if (res) return res;
  return {
    order: {
      id: orderId,
      downloadRevoked: revoked,
      revokedReason: reason,
    } as Order,
  };
}

export async function requestSecureDownload(
  orderId: string,
  token?: string | null,
  orderContext?: Order
): Promise<{
  downloadUrl: string;
  expiresAt: string;
  ttlSeconds: number;
  fileName: string;
}> {
  const res = await apiFetch<{
    downloadUrl: string;
    expiresAt: string;
    ttlSeconds: number;
    fileName: string;
  }>(
    '/api/downloads/request',
    { method: 'POST', body: JSON.stringify({ orderId }) },
    token
  );

  if (orderContext && auth.currentUser?.emailVerified) {
    const logId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await persistDownloadLogToFirestore({
      id: logId,
      orderId: orderContext.id,
      productId: orderContext.productId,
      productName: orderContext.productName,
      userId: auth.currentUser.uid,
      customerEmail: auth.currentUser.email || orderContext.customerEmail,
      fileName: res.fileName,
      downloadedAt: new Date().toISOString(),
    });
  }
  return res;
}

export async function submitSupportMessage(
  payload: { name: string; email: string; subject: string; message: string },
  token?: string | null
): Promise<{ message: SupportMessage }> {
  try {
    const res = await apiFetch<{ message: SupportMessage }>(
      '/api/support',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    );
    await persistSupportMessageToFirestore(res.message);
    return res;
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Please sign in with Google to submit a support message.');
    }
    const msg: SupportMessage = {
      id: `sup_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      userId: auth.currentUser.uid,
      name: payload.name,
      email: payload.email,
      subject: payload.subject,
      message: payload.message,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    await persistSupportMessageToFirestore(msg);
    return { message: msg };
  }
}

export async function updateSupportStatusAdmin(
  id: string,
  status: 'open' | 'resolved',
  token?: string | null
): Promise<{ message: SupportMessage }> {
  let res: { message: SupportMessage } | null = null;
  try {
    res = await apiFetch<{ message: SupportMessage }>(
      `/api/admin/support/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      token
    );
  } catch (err) {
    if (!(err instanceof BackendUnavailableError)) throw err;
  }

  await updateSupportStatusInFirestore(id, status);
  if (res) return res;
  return { message: { id, status } as SupportMessage };
}

export async function fetchProtectedProofBlobUrl(
  proofUrl: string,
  token?: string | null
): Promise<string> {
  const bearer = await resolveBearerToken(token);
  const headers = new Headers();
  if (bearer) {
    headers.set('Authorization', `Bearer ${bearer}`);
  }
  const res = await fetch(proofUrl, { headers });
  if (!res.ok) {
    throw new Error('Unable to load payment proof screenshot.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
