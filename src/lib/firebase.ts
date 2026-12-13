import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  collection,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AdminSettings,
  DownloadLog,
  Order,
  Payment,
  Product,
  SupportMessage,
} from '../types/marketplace';
import {
  buildFirestoreDownloadPayload,
  buildFirestoreOrderPayload,
  buildFirestorePaymentPayload,
  buildFirestoreProductPayload,
  buildFirestoreSupportPayload,
  isValidFirestoreId,
  parseFirestoreDownload,
  parseFirestoreOrder,
  parseFirestorePayment,
  parseFirestoreProduct,
  parseFirestoreSettings,
  parseFirestoreSupport,
} from './firestoreSyncLogic';

export const BOOTSTRAP_ADMIN_EMAIL = 'lalusinghrajawatbana@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission-denied on the probe doc confirms live Firestore connectivity.
    return true;
  }
}

export async function signInWithGoogleAccount(): Promise<FirebaseUser> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    await syncUserProfileToFirestore();
    return result.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Your browser blocked the Google Sign-In popup. Please allow popups for this site and tap Sign in with Google again.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google Sign-In was closed before completing.');
    }
    if (code === 'auth/unauthorized-domain') {
      const currentHost =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'this domain';
      throw new Error(
        `Domain "${currentHost}" is not authorized yet. Open Firebase Console (${firebaseConfig.projectId}) → Authentication → Settings → Authorized domains → Add domain → paste "${currentHost}".`
      );
    }
    throw err;
  }
}

export async function syncUserProfileToFirestore(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email || !user.emailVerified) return;
  const userPath = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const displayName = (user.displayName || user.email.split('@')[0]).slice(0, 120);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email: user.email.slice(0, 200),
        role: 'customer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (existing.displayName !== displayName) {
        await updateDoc(ref, {
          displayName,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    console.warn('User profile Firestore sync skipped:', userPath, error);
  }
}

export async function checkFirestoreAdminRole(uid: string, email?: string | null): Promise<boolean> {
  if (email && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

// --- Cloud Firestore Read & Write Persistence Helpers ---

export async function fetchPublishedProductsFromFirestore(): Promise<Product[]> {
  try {
    const q = query(
      collection(db, 'products'),
      where('status', '==', 'published'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => parseFirestoreProduct(d.data() as Record<string, unknown>));
  } catch (error) {
    console.warn('Firestore published products read skipped:', error);
    return [];
  }
}

export async function fetchAdminSettingsFromFirestore(
  fallback: AdminSettings
): Promise<AdminSettings> {
  try {
    const snap = await getDoc(doc(db, 'admin_settings', 'storefront'));
    if (!snap.exists()) return fallback;
    return parseFirestoreSettings(snap.data() as Record<string, unknown>, fallback);
  } catch (error) {
    console.warn('Firestore settings read skipped:', error);
    return fallback;
  }
}

export async function fetchMyCloudOrdersAndDownloads(uid: string): Promise<{
  orders: Order[];
  downloads: DownloadLog[];
}> {
  if (!uid || !auth.currentUser) return { orders: [], downloads: [] };
  try {
    const [ordersSnap, downloadsSnap] = await Promise.all([
      getDocs(query(collection(db, 'orders'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'downloads'), where('userId', '==', uid), limit(100))),
    ]);
    return {
      orders: ordersSnap.docs.map((d) => parseFirestoreOrder(d.data() as Record<string, unknown>)),
      downloads: downloadsSnap.docs.map((d) =>
        parseFirestoreDownload(d.data() as Record<string, unknown>)
      ),
    };
  } catch (error) {
    console.warn('Firestore customer orders read skipped:', error);
    return { orders: [], downloads: [] };
  }
}

export async function persistOrderAndPaymentToFirestore(
  order: Order,
  payment: Payment
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (!isValidFirestoreId(order.id) || !isValidFirestoreId(payment.id)) return false;

  try {
    const orderPayload = buildFirestoreOrderPayload(order, user.uid, serverTimestamp());
    const paymentPayload = buildFirestorePaymentPayload(payment, user.uid, serverTimestamp());
    await setDoc(doc(db, 'orders', order.id), orderPayload);
    await setDoc(doc(db, 'payments', payment.id), paymentPayload);
    return true;
  } catch (error) {
    console.warn('Firestore order/payment persist skipped:', error);
    return false;
  }
}

export async function persistDownloadLogToFirestore(log: DownloadLog): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (!isValidFirestoreId(log.id) || !isValidFirestoreId(log.orderId)) return false;

  try {
    const payload = buildFirestoreDownloadPayload(log, user.uid, serverTimestamp());
    await setDoc(doc(db, 'downloads', log.id), payload);
    return true;
  } catch (error) {
    console.warn('Firestore download log persist skipped:', error);
    return false;
  }
}

export async function persistSupportMessageToFirestore(msg: SupportMessage): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (!isValidFirestoreId(msg.id)) return false;

  try {
    const payload = buildFirestoreSupportPayload(msg, user.uid, serverTimestamp());
    await setDoc(doc(db, 'support_messages', msg.id), payload);
    return true;
  } catch (error) {
    console.warn('Firestore support message persist skipped:', error);
    return false;
  }
}

export async function fetchAdminCloudSnapshot(fallbackSettings: AdminSettings): Promise<{
  products: Product[];
  orders: Order[];
  payments: Payment[];
  downloads: DownloadLog[];
  supportMessages: SupportMessage[];
  settings: AdminSettings;
  userCount: number;
} | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const isAdmin = await checkFirestoreAdminRole(user.uid, user.email);
  if (!isAdmin) return null;

  try {
    const [
      productsSnap,
      ordersSnap,
      paymentsSnap,
      downloadsSnap,
      supportSnap,
      usersSnap,
      settingsSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'products'), limit(200))),
      getDocs(query(collection(db, 'orders'), limit(200))),
      getDocs(query(collection(db, 'payments'), limit(200))),
      getDocs(query(collection(db, 'downloads'), limit(200))),
      getDocs(query(collection(db, 'support_messages'), limit(200))),
      getDocs(query(collection(db, 'users'), limit(200))),
      getDoc(doc(db, 'admin_settings', 'storefront')),
    ]);

    return {
      products: productsSnap.docs.map((d) => parseFirestoreProduct(d.data() as Record<string, unknown>)),
      orders: ordersSnap.docs.map((d) => parseFirestoreOrder(d.data() as Record<string, unknown>)),
      payments: paymentsSnap.docs.map((d) => parseFirestorePayment(d.data() as Record<string, unknown>)),
      downloads: downloadsSnap.docs.map((d) => parseFirestoreDownload(d.data() as Record<string, unknown>)),
      supportMessages: supportSnap.docs.map((d) =>
        parseFirestoreSupport(d.data() as Record<string, unknown>)
      ),
      settings: settingsSnap.exists()
        ? parseFirestoreSettings(settingsSnap.data() as Record<string, unknown>, fallbackSettings)
        : fallbackSettings,
      userCount: usersSnap.size,
    };
  } catch (error) {
    console.warn('Admin Firestore snapshot skipped:', error);
    return null;
  }
}

let catalogSeedAttempted = false;

/**
 * Ensures initial starter products & storefront settings exist in Cloud Firestore
 * once when a verified Firebase Admin signs in, so customer orders pass
 * Firestore security rules (`exists(.../products/productId)`).
 */
export async function syncStarterCatalogToFirestoreOnce(
  products: Product[],
  settings: AdminSettings | null
): Promise<void> {
  if (catalogSeedAttempted) return;
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const isAdmin = await checkFirestoreAdminRole(user.uid, user.email);
  if (!isAdmin) return;
  catalogSeedAttempted = true;

  try {
    const existingProducts = await getDocs(query(collection(db, 'products'), limit(1)));
    if (existingProducts.empty && products.length > 0) {
      for (const product of products.slice(0, 10)) {
        if (!isValidFirestoreId(product.id)) continue;
        const payload = buildFirestoreProductPayload(product, user.uid, serverTimestamp());
        await setDoc(doc(db, 'products', product.id), payload);
      }
    }

    if (settings) {
      const settingsRef = doc(db, 'admin_settings', 'storefront');
      const settingsSnap = await getDoc(settingsRef);
      if (!settingsSnap.exists()) {
        await setDoc(settingsRef, {
          id: 'storefront',
          upiId: (settings.upiId || '').slice(0, 120),
          upiPayeeName: (settings.upiPayeeName || 'ALL FF PANEL APP').slice(0, 120),
          qrImageUrl: (settings.qrImageUrl || '').slice(0, 500),
          supportEmail: (settings.supportEmail || '').slice(0, 200),
          supportHandle: (settings.supportHandle || '').slice(0, 120),
          supportHours: (settings.supportHours || '').slice(0, 120),
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    console.warn('Initial Cloud Firestore catalog sync skipped:', error);
  }
}

export async function updateOrderVerificationInFirestore(
  order: Order,
  payment: Payment | undefined,
  action: 'APPROVE' | 'REJECT',
  reason: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const isAdmin = await checkFirestoreAdminRole(user.uid, user.email);
  if (!isAdmin) return;

  try {
    const orderRef = doc(db, 'orders', order.id);
    const orderSnap = await getDoc(orderRef);
    if (orderSnap.exists()) {
      await updateDoc(orderRef, {
        status: action === 'APPROVE' ? 'PAID' : 'REJECTED',
        updatedAt: serverTimestamp(),
      });
    }
    if (payment) {
      const payRef = doc(db, 'payments', payment.id);
      const paySnap = await getDoc(payRef);
      if (paySnap.exists()) {
        await updateDoc(payRef, {
          status: action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          verifiedBy: (user.email || user.uid).slice(0, 128),
          rejectionReason: (action === 'REJECT' ? reason || 'Payment could not be verified.' : '').slice(0, 300),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    console.warn('Firestore order verification update skipped:', error);
  }
}

export async function updateOrderRevocationInFirestore(
  orderId: string,
  revoked: boolean,
  reason: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const isAdmin = await checkFirestoreAdminRole(user.uid, user.email);
  if (!isAdmin) return;

  try {
    const orderRef = doc(db, 'orders', orderId);
    const orderSnap = await getDoc(orderRef);
    if (orderSnap.exists()) {
      await updateDoc(orderRef, {
        downloadRevoked: revoked,
        revokedReason: (revoked ? reason || 'Access revoked by administrator.' : '').slice(0, 300),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    console.warn('Firestore order revocation update skipped:', error);
  }
}

export async function updateSupportStatusInFirestore(
  id: string,
  status: 'open' | 'resolved'
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const isAdmin = await checkFirestoreAdminRole(user.uid, user.email);
  if (!isAdmin) return;

  try {
    const ref = doc(db, 'support_messages', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, { status });
    }
  } catch (error) {
    console.warn('Firestore support status update skipped:', error);
  }
}

export {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
  signInWithPopup,
  signOut,
  type FirebaseUser,
};
