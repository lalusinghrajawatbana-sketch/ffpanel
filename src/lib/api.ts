import type {
  AdminSettings,
  AnalyticsSummary,
  DownloadLog,
  Order,
  Payment,
  Product,
  SupportMessage,
} from '../types/marketplace';
import { computeDashboardAnalytics } from './marketplaceLogic';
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

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchBootstrap(token?: string | null): Promise<BootstrapResponse> {
  const [serverData, cloudProducts] = await Promise.all([
    apiFetch<BootstrapResponse>('/api/bootstrap', {}, token),
    fetchPublishedProductsFromFirestore(),
  ]);
  const cloudSettings = await fetchAdminSettingsFromFirestore(serverData.settings);

  // Merge cloud Firestore published products with server catalog so cloud uploads persist across restarts
  const mergedProducts = mergeById(cloudProducts, serverData.products).filter(
    (p) => p.status === 'published'
  );

  return {
    ...serverData,
    products: mergedProducts,
    settings: cloudSettings,
  };
}

export function claimAdminAccount(payload: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{
  token: string;
  admin: { id: string; email: string; name: string; role: 'admin' };
}> {
  return apiFetch('/api/admin/auth/claim', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginAdminAccount(payload: {
  email: string;
  password: string;
}): Promise<{
  token: string;
  admin: { id: string; email: string; name: string; role: 'admin' };
}> {
  return apiFetch('/api/admin/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminOverview(token?: string | null): Promise<AdminOverviewResponse> {
  const serverData = await apiFetch<AdminOverviewResponse>('/api/admin/overview', {}, token);
  const cloud = await fetchAdminCloudSnapshot(serverData.settings);
  if (!cloud) {
    return serverData;
  }

  const products = mergeById(cloud.products, serverData.products);
  const orders = mergeById(cloud.orders, serverData.orders);
  const payments = mergeById(cloud.payments, serverData.payments);
  const downloads = mergeById(cloud.downloads, serverData.downloads);
  const supportMessages = mergeById(cloud.supportMessages, serverData.supportMessages);
  const baseAnalytics = computeDashboardAnalytics(products, orders, downloads);

  return {
    analytics: {
      ...baseAnalytics,
      totalCustomers: Math.max(baseAnalytics.totalCustomers, cloud.userCount),
    },
    products,
    orders,
    payments,
    downloads,
    supportMessages,
    settings: cloud.settings,
  };
}

export async function createProductAdmin(
  formData: FormData,
  token?: string | null
): Promise<{ product: Product }> {
  const result = await apiFetch<{ product: Product }>(
    '/api/admin/products',
    { method: 'POST', body: formData },
    token
  );
  if (auth.currentUser?.emailVerified) {
    try {
      const payload = buildFirestoreProductPayload(
        result.product,
        auth.currentUser.uid,
        serverTimestamp()
      );
      await setDoc(doc(db, 'products', result.product.id), payload);
    } catch (error) {
      console.warn('Firestore product mirror skipped:', error);
    }
  }
  return result;
}

export async function updateProductAdmin(
  id: string,
  formData: FormData,
  token?: string | null
): Promise<{ product: Product }> {
  const result = await apiFetch<{ product: Product }>(
    `/api/admin/products/${encodeURIComponent(id)}`,
    { method: 'PUT', body: formData },
    token
  );
  if (auth.currentUser?.emailVerified) {
    const p = result.product;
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
      try {
        const payload = buildFirestoreProductPayload(p, auth.currentUser.uid, serverTimestamp());
        await setDoc(doc(db, 'products', p.id), payload);
      } catch (err) {
        console.warn('Firestore product update mirror skipped:', err);
      }
    }
  }
  return result;
}

export async function toggleProductStatusAdmin(
  id: string,
  status: 'published' | 'draft',
  token?: string | null
): Promise<{ product: Product }> {
  const result = await apiFetch<{ product: Product }>(
    `/api/admin/products/${encodeURIComponent(id)}/status`,
    { method: 'PATCH', body: JSON.stringify({ status }) },
    token
  );
  if (auth.currentUser?.emailVerified) {
    try {
      await updateDoc(doc(db, 'products', id), { status, updatedAt: serverTimestamp() });
    } catch {
      try {
        const payload = buildFirestoreProductPayload(
          result.product,
          auth.currentUser.uid,
          serverTimestamp()
        );
        await setDoc(doc(db, 'products', id), payload);
      } catch {
        // Non-fatal mirror
      }
    }
  }
  return result;
}

export async function deleteProductAdmin(
  id: string,
  token?: string | null
): Promise<{ deleted: boolean; id: string }> {
  const result = await apiFetch<{ deleted: boolean; id: string }>(
    `/api/admin/products/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    token
  );
  if (auth.currentUser?.emailVerified) {
    try {
      await deleteDoc(doc(db, 'products', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `products/${id}`);
    }
  }
  return result;
}

export async function updateAdminSettings(
  formData: FormData,
  token?: string | null
): Promise<{ settings: AdminSettings }> {
  const result = await apiFetch<{ settings: AdminSettings }>(
    '/api/admin/settings',
    { method: 'PUT', body: formData },
    token
  );
  if (auth.currentUser?.emailVerified) {
    try {
      await setDoc(doc(db, 'admin_settings', 'storefront'), {
        id: 'storefront',
        upiId: (result.settings.upiId || '').slice(0, 120),
        upiPayeeName: (result.settings.upiPayeeName || 'ALL FF PANEL APP').slice(0, 120),
        qrImageUrl: (result.settings.qrImageUrl || '').slice(0, 500),
        supportEmail: (result.settings.supportEmail || '').slice(0, 200),
        supportHandle: (result.settings.supportHandle || '').slice(0, 120),
        supportHours: (result.settings.supportHours || '').slice(0, 120),
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal mirror
    }
  }
  return result;
}

export async function submitCustomerOrder(
  formData: FormData,
  token?: string | null
): Promise<{
  order: Order;
  payment: Payment;
  customerToken: string;
  message: string;
}> {
  const result = await apiFetch<{
    order: Order;
    payment: Payment;
    customerToken: string;
    message: string;
  }>('/api/orders', { method: 'POST', body: formData }, token);

  // Persist order & payment to Cloud Firestore so data never erases on logout/re-login
  await persistOrderAndPaymentToFirestore(result.order, result.payment);
  return result;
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
  token?: string | null
): Promise<{ order: Order; payment?: Payment }> {
  const res = await apiFetch<{ order: Order; payment?: Payment }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/verify`,
    { method: 'POST', body: JSON.stringify({ action, reason }) },
    token
  );
  await updateOrderVerificationInFirestore(res.order, res.payment, action, reason);
  return res;
}

export async function revokeOrderDownloadAdmin(
  orderId: string,
  revoked: boolean,
  reason: string,
  token?: string | null
): Promise<{ order: Order }> {
  const res = await apiFetch<{ order: Order }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/revoke`,
    { method: 'POST', body: JSON.stringify({ revoked, reason }) },
    token
  );
  await updateOrderRevocationInFirestore(orderId, revoked, reason);
  return res;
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
  const res = await apiFetch<{ message: SupportMessage }>(
    '/api/support',
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );
  await persistSupportMessageToFirestore(res.message);
  return res;
}

export async function updateSupportStatusAdmin(
  id: string,
  status: 'open' | 'resolved',
  token?: string | null
): Promise<{ message: SupportMessage }> {
  const res = await apiFetch<{ message: SupportMessage }>(
    `/api/admin/support/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify({ status }) },
    token
  );
  await updateSupportStatusInFirestore(id, status);
  return res;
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
