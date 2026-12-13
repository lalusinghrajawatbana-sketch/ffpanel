import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Eye,
  Flame,
  Grid2X2,
  Headphones,
  Home,
  LockKeyhole,
  LogOut,
  Mail,
  Menu,
  Package,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  X,
  Zap,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import type {
  AdminSettings,
  DownloadLog,
  Order,
  Product,
  ToastItem,
} from './types/marketplace';
import {
  ALLOWED_CATEGORIES,
  filterProducts,
  formatINR,
  validateEmail,
  validateUploadFile,
  validateUtr,
} from './lib/marketplaceLogic';
import {
  auth,
  checkFirestoreAdminRole,
  signInWithGoogleAccount,
  signOut,
  syncStarterCatalogToFirestoreOnce,
  syncUserProfileToFirestore,
  testConnection,
} from './lib/firebase';
import {
  fetchBootstrap,
  fetchMyOrders,
  submitCustomerOrder,
  submitSupportMessage,
} from './lib/api';
import { ProductIconBadge } from './components/ProductIconBadge';
import { ProductDetailModal } from './components/ProductDetailModal';
import { AuthAdminModal, GoogleBadgeIcon } from './components/AuthAdminModal';
import { CustomerPortal } from './components/CustomerPortal';
import { AdminDashboard } from './components/AdminDashboard';
import { ToastContainer } from './components/ToastContainer';

export default function App() {
  // Storefront data
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loadingStore, setLoadingStore] = useState(true);
  const [storeError, setStoreError] = useState('');
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);

  // Navigation & filters
  const [activeNav, setActiveNav] = useState<'home' | 'apps' | 'orders' | 'contact'>('home');
  const [mobileNav, setMobileNav] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc' | 'newest'>(
    'featured'
  );

  // Selection & modals
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'admin' | 'customer'>('admin');
  const [viewMode, setViewMode] = useState<'storefront' | 'admin'>('storefront');

  // Authentication state (tokens kept strictly in memory, never localStorage)
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isFirebaseAdmin, setIsFirebaseAdmin] = useState(false);
  const [serverAdminSession, setServerAdminSession] = useState<{
    token: string;
    email: string;
    name: string;
  } | null>(null);
  const [customerSessionToken, setCustomerSessionToken] = useState<string | null>(null);
  const [customerSessionEmail, setCustomerSessionEmail] = useState<string | null>(null);
  const [googleAuthBusy, setGoogleAuthBusy] = useState(false);

  // Checkout state
  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [utr, setUtr] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const proofInputRef = useRef<HTMLInputElement | null>(null);

  // Customer orders & downloads
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myDownloads, setMyDownloads] = useState<DownloadLog[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  // Support form
  const [supportName, setSupportName] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [submittingSupport, setSubmittingSupport] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback(
    (type: 'success' | 'error' | 'info', title: string, message?: string) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-1), { id, type, title, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const isAdminAuthenticated = Boolean(serverAdminSession || isFirebaseAdmin);
  const activeAdminToken = serverAdminSession?.token ?? null;
  const activeAdminEmail = serverAdminSession?.email || firebaseUser?.email || '';
  const activeCustomerToken = customerSessionToken;
  const isCustomerAuthenticated = Boolean(firebaseUser || customerSessionToken);

  // Load initial storefront catalog & settings
  const loadStorefront = useCallback(async () => {
    setLoadingStore(true);
    setStoreError('');
    try {
      const data = await fetchBootstrap();
      setProducts(data.products);
      setSettings(data.settings);
      setAdminSetupRequired(data.adminSetupRequired);
      setSelectedProduct((prev) => {
        if (prev && data.products.some((p) => p.id === prev.id)) {
          return data.products.find((p) => p.id === prev.id) || data.products[0] || null;
        }
        return data.products[0] || null;
      });
    } catch (err) {
      setStoreError(err instanceof Error ? err.message : 'Unable to load products.');
    } finally {
      setLoadingStore(false);
    }
  }, []);

  // Load customer orders & downloads
  const loadCustomerOrders = useCallback(
    async (overrideToken?: string | null) => {
      const tokenToUse = overrideToken !== undefined ? overrideToken : activeCustomerToken;
      if (!firebaseUser && !tokenToUse) return;
      setLoadingOrders(true);
      try {
        const res = await fetchMyOrders(tokenToUse);
        setMyOrders(res.orders);
        setMyDownloads(res.downloads);
      } catch {
        // Silent if unauthenticated
      } finally {
        setLoadingOrders(false);
      }
    },
    [firebaseUser, activeCustomerToken]
  );

  // Boot Firestore connection check & auth listener
  useEffect(() => {
    testConnection();
    loadStorefront();

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        if (user.displayName) {
          setBuyerName((prev) => prev || user.displayName || '');
          setSupportName((prev) => prev || user.displayName || '');
        }
        if (user.email) {
          setBuyerEmail((prev) => prev || user.email || '');
          setSupportEmail((prev) => prev || user.email || '');
        }
        await syncUserProfileToFirestore();
        const admin = await checkFirestoreAdminRole(user.uid, user.email);
        setIsFirebaseAdmin(admin);
      } else {
        setIsFirebaseAdmin(false);
        setMyOrders([]);
        setMyDownloads([]);
      }
    });
    return () => unsub();
  }, [loadStorefront]);

  // Once a verified Firebase Admin signs in, ensure starter catalog & settings exist in Cloud Firestore
  useEffect(() => {
    if (isFirebaseAdmin && products.length > 0) {
      syncStarterCatalogToFirestoreOnce(products, settings);
    }
  }, [isFirebaseAdmin, products, settings]);

  useEffect(() => {
    if (firebaseUser || customerSessionToken) {
      loadCustomerOrders();
    }
  }, [firebaseUser, customerSessionToken, loadCustomerOrders]);

  useEffect(() => {
    return () => {
      if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
    };
  }, [proofPreviewUrl]);

  const filteredProducts = useMemo(
    () => filterProducts(products, query, categoryFilter, sortBy),
    [products, query, categoryFilter, sortBy]
  );

  const handleSelectBuy = (product: Product) => {
    setSelectedProduct(product);
    setCheckoutError('');
    document.getElementById('payment')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleCopyUpi = async () => {
    if (!settings?.upiId) return;
    try {
      await navigator.clipboard.writeText(settings.upiId);
      setCopiedUpi(true);
      notify('success', 'UPI ID copied', settings.upiId);
      window.setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      notify('info', 'UPI ID', settings.upiId);
    }
  };

  const handleProofFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setCheckoutError('');
    if (!file) {
      setProofFile(null);
      setProofPreviewUrl('');
      return;
    }
    const check = validateUploadFile(file.name, file.size, 'image');
    if (!check.valid) {
      setCheckoutError(check.error || 'Invalid image file.');
      setProofFile(null);
      setProofPreviewUrl('');
      return;
    }
    setProofFile(file);
    setProofPreviewUrl(URL.createObjectURL(file));
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError('');
    if (!selectedProduct) {
      setCheckoutError('Please select a product to purchase.');
      return;
    }
    const trimmedName = buyerName.trim();
    const trimmedEmail = buyerEmail.trim();
    const trimmedUtr = utr.trim();

    if (trimmedName.length < 2) {
      setCheckoutError('Please enter your full name.');
      return;
    }
    if (!validateEmail(trimmedEmail)) {
      setCheckoutError('Please enter a valid email address for order tracking.');
      return;
    }
    const utrCheck = validateUtr(trimmedUtr);
    if (!utrCheck.valid) {
      setCheckoutError(utrCheck.error || 'Please enter a valid Transaction ID / UTR.');
      return;
    }
    if (!proofFile) {
      setCheckoutError('Please upload your UPI payment screenshot as verification proof.');
      return;
    }

    setSubmittingOrder(true);
    try {
      const fd = new FormData();
      fd.append('productId', selectedProduct.id);
      fd.append('customerName', trimmedName);
      fd.append('customerEmail', trimmedEmail);
      fd.append('utr', trimmedUtr);
      fd.append('screenshot', proofFile);

      const res = await submitCustomerOrder(fd, activeCustomerToken, selectedProduct);
      if (res.customerToken) {
        setCustomerSessionToken(res.customerToken);
      }
      setCustomerSessionEmail(trimmedEmail);
      setUtr('');
      setProofFile(null);
      setProofPreviewUrl('');
      if (proofInputRef.current) proofInputRef.current.value = '';

      notify(
        'success',
        'Payment submitted for verification',
        `Order ${res.order.id} is pending manual admin approval.`
      );
      await loadCustomerOrders(res.customerToken);
      document.getElementById('orders')?.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to submit payment request.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingSupport(true);
    try {
      await submitSupportMessage(
        {
          name: supportName.trim(),
          email: supportEmail.trim(),
          subject: supportSubject.trim(),
          message: supportMessage.trim(),
        },
        activeCustomerToken
      );
      setSupportSubject('');
      setSupportMessage('');
      notify('success', 'Support ticket sent', 'Our team will review your inquiry shortly.');
    } catch (err) {
      notify(
        'error',
        'Could not send message',
        err instanceof Error ? err.message : 'Please check all fields.'
      );
    } finally {
      setSubmittingSupport(false);
    }
  };

  const handleDirectGoogleSignIn = async () => {
    setGoogleAuthBusy(true);
    try {
      const user = await signInWithGoogleAccount();
      setMobileNav(false);
      notify(
        'success',
        'Signed in with Google',
        `Welcome ${user.displayName || user.email || ''}. Your cloud data is synced.`
      );
    } catch (err) {
      notify(
        'error',
        'Google Sign-In failed',
        err instanceof Error ? err.message : 'Unable to sign in with Google.'
      );
    } finally {
      setGoogleAuthBusy(false);
    }
  };

  const handleCustomerSignOut = async () => {
    try {
      await signOut(auth);
      setCustomerSessionToken(null);
      setCustomerSessionEmail(null);
      setMyOrders([]);
      setMyDownloads([]);
      setMobileNav(false);
      notify(
        'info',
        'Signed out safely',
        'Your orders and history remain saved in Cloud Firestore. Sign back in with Google anytime.'
      );
    } catch (err) {
      notify(
        'error',
        'Sign out failed',
        err instanceof Error ? err.message : 'Please try again.'
      );
    }
  };

  const handleAdminLogout = async () => {
    setServerAdminSession(null);
    if (firebaseUser) {
      await signOut(auth);
    }
    setViewMode('storefront');
    notify('info', 'Signed out', 'You have exited the admin panel.');
  };

  // Dedicated Admin Workspace View
  if (viewMode === 'admin' && isAdminAuthenticated) {
    return (
      <>
        <AdminDashboard
          adminEmail={activeAdminEmail}
          adminToken={activeAdminToken}
          onExitToStore={() => {
            setViewMode('storefront');
            loadStorefront();
            loadCustomerOrders();
          }}
          onLogout={handleAdminLogout}
          onStorefrontDataChanged={() => {
            loadStorefront();
            loadCustomerOrders();
          }}
          onNotify={notify}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="app-shell">
      {/* Top Navigation Bar — Preserving ALL FF PANEL APP dark neon topbar */}
      <header className="ff-topbar sticky top-0 z-30 h-[72px] sm:h-[76px] px-3.5 sm:px-8 lg:px-14 flex items-center justify-between gap-2 sm:gap-6">
        <a
          href="#top"
          onClick={() => setActiveNav('home')}
          className="flex items-center gap-2 sm:gap-3 text-white no-underline min-w-0 shrink whitespace-nowrap"
        >
          <span className="ff-brand-mark shrink-0">
            <Flame size={28} className="sm:w-8 sm:h-8" />
          </span>
          <span className="font-display text-base sm:text-xl font-extrabold tracking-tight truncate">
            ALL <em className="not-italic text-[#ff315c]">FF</em> PANEL APP
          </span>
        </a>

        {/* Primary Desktop Navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-2"
        >
          {[
            { id: 'home', href: '#top', label: 'Home', icon: Home },
            { id: 'apps', href: '#apps', label: 'Apps', icon: Grid2X2 },
            { id: 'orders', href: '#orders', label: 'Orders', icon: Package },
            { id: 'contact', href: '#contact', label: 'Support', icon: Mail },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <a
                key={item.id}
                href={item.href}
                onClick={() => setActiveNav(item.id as typeof activeNav)}
                className={`px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'ff-nav-active'
                    : 'text-[#eee7fa] hover:bg-[#1a102b]'
                }`}
              >
                <Icon size={16} />
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Primary Actions: Google Account + Admin Login + Mobile Toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {firebaseUser ? (
            <div className="flex items-center gap-1.5">
              <a
                href="#orders"
                onClick={() => setActiveNav('orders')}
                title={firebaseUser.email || 'Google Account'}
                className="flex items-center gap-1.5 px-2.5 py-1.5 sm:py-2 rounded-xl border border-[#4b3268] bg-[#140d21] hover:border-[#b73cf2] text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                {firebaseUser.photoURL ? (
                  <img
                    src={firebaseUser.photoURL}
                    alt={firebaseUser.displayName || 'User'}
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-[#8a16e8] text-[10px] font-bold grid place-items-center">
                    {(firebaseUser.displayName || firebaseUser.email || 'U')[0].toUpperCase()}
                  </span>
                )}
                <span className="hidden lg:inline max-w-[100px] truncate">
                  {firebaseUser.displayName?.split(' ')[0] || 'Account'}
                </span>
              </a>
              <button
                type="button"
                onClick={handleCustomerSignOut}
                aria-label="Sign out of Google account"
                title="Sign out"
                className="hidden sm:grid w-9 h-9 rounded-xl border border-[#3e2b50] bg-[#110c1b] hover:border-[#ff496f] text-[#d6c9e6] hover:text-white place-items-center cursor-pointer shrink-0"
              >
                <LogOut size={15} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={googleAuthBusy}
              onClick={handleDirectGoogleSignIn}
              className="px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#4b3268] bg-[#140d21] hover:border-[#c12cff] text-[#f4ecff] text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <GoogleBadgeIcon />
              <span>{googleAuthBusy ? '...' : 'Sign In'}</span>
            </button>
          )}

          {isAdminAuthenticated ? (
            <button
              type="button"
              onClick={() => setViewMode('admin')}
              className="ff-primary-btn px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LockKeyhole size={15} />
              <span className="hidden sm:inline">Admin</span>
              <span className="hidden lg:inline">Dashboard</span>
            </button>
          ) : (
            <button
              type="button"
              aria-label="Admin Login"
              onClick={() => {
                setAuthModalMode('admin');
                setAuthModalOpen(true);
              }}
              className="px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl border border-[#c12cff] bg-[#130b20] hover:bg-[#1e1133] text-[#eee7fa] text-xs sm:text-sm font-semibold flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <LockKeyhole size={15} />
              <span className="hidden sm:inline">Admin</span>
              <span className="hidden lg:inline">Login</span>
            </button>
          )}

          <button
            type="button"
            aria-label={mobileNav ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileNav}
            onClick={() => setMobileNav((v) => !v)}
            className="md:hidden w-9 h-9 rounded-xl border border-[#3e2b50] bg-[#110c1b] text-white grid place-items-center cursor-pointer shrink-0"
          >
            {mobileNav ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileNav && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden sticky top-[72px] z-20 bg-[#100b18]/98 border-b border-[#46305d] px-4 py-3 flex flex-col gap-1.5 backdrop-blur-md"
        >
          {[
            { id: 'home', href: '#top', label: 'Home', icon: Home },
            { id: 'apps', href: '#apps', label: 'Apps & Products', icon: Grid2X2 },
            { id: 'orders', href: '#orders', label: 'My Orders & Downloads', icon: Package },
            { id: 'contact', href: '#contact', label: 'Contact & Support', icon: Mail },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.id}
                href={item.href}
                onClick={() => {
                  setActiveNav(item.id as typeof activeNav);
                  setMobileNav(false);
                }}
                className="px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#eee7fa] hover:bg-[#1c1230] flex items-center gap-2.5"
              >
                <Icon size={16} className="text-[#c45cff]" />
                {item.label}
              </a>
            );
          })}

          <div className="mt-2 pt-2.5 border-t border-[#34214b]">
            {firebaseUser ? (
              <div className="flex items-center justify-between gap-2 px-2 py-1">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">
                    {firebaseUser.displayName || 'Google User'}
                  </p>
                  <p className="text-[11px] text-[#a99db8] truncate">{firebaseUser.email}</p>
                </div>
                <button
                  type="button"
                  onClick={handleCustomerSignOut}
                  className="px-3 py-2 rounded-lg border border-[#4b3268] bg-[#171020] text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <LogOut size={14} />
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={googleAuthBusy}
                onClick={handleDirectGoogleSignIn}
                className="ff-primary-btn w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <GoogleBadgeIcon />
                {googleAuthBusy ? 'Connecting to Google...' : 'Sign Up / Sign In with Google'}
              </button>
            )}
          </div>
        </nav>
      )}

      <main id="top">
        {/* Hero Section — Faithful preservation of PDF dark neon split hero */}
        <section className="max-w-[1400px] mx-auto px-5 sm:px-10 lg:px-16 pt-12 pb-10 grid grid-cols-1 md:grid-cols-[1.15fr_.85fr] items-center gap-8 overflow-hidden">
          <div>
            <span className="inline-flex items-center gap-2 bg-[#32112c] border border-[#a71d72] text-[#ffb7e7] rounded-full px-3.5 py-1.5 text-[11px] font-extrabold tracking-[1px]">
              <Flame size={14} /> PREMIUM COLLECTION
            </span>
            <h1 className="font-display text-[clamp(2.4rem,5.2vw,4.6rem)] font-extrabold leading-[0.98] tracking-[-2px] mt-5 mb-3 text-white text-balance">
              ALL <em className="not-italic text-[#ff315c]">FF</em> PANEL APP
            </h1>
            <p className="text-base sm:text-xl text-[#c8bdd5] max-w-[560px] leading-relaxed">
              Discover authorized digital products, gaming utilities, HUD layout presets, and premium creator tools in one place.
            </p>
            <div className="flex flex-wrap gap-5 my-6 text-[#ddd3eb] text-xs sm:text-sm font-medium">
              <span className="flex items-center gap-2">
                <ShieldCheck size={18} className="text-[#ce57ff]" /> Verified UPI checkout
              </span>
              <span className="flex items-center gap-2">
                <Zap size={18} className="text-[#ce57ff]" /> Protected downloads
              </span>
              <span className="flex items-center gap-2">
                <Headphones size={18} className="text-[#ce57ff]" /> Dedicated support
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3.5 mt-7">
              <a
                href="#apps"
                className="ff-primary-btn px-6 py-3.5 rounded-xl font-extrabold text-sm inline-flex items-center gap-3 whitespace-nowrap"
              >
                Explore Products <span aria-hidden="true">→</span>
              </a>
              <a
                href="#how-to-buy"
                className="ff-secondary-btn px-5 py-3.5 rounded-xl font-bold text-sm inline-flex items-center whitespace-nowrap"
              >
                How to Buy
              </a>
            </div>
          </div>

          <div className="relative h-[250px] sm:h-[300px] grid place-items-center" aria-hidden="true">
            <div className="ff-hero-orb absolute w-[230px] h-[230px] sm:w-[280px] sm:h-[280px] rounded-full" />
            <div className="ff-hero-emblem relative w-[170px] h-[200px] sm:w-[210px] sm:h-[245px] rounded-[30px] flex flex-col items-center justify-center text-[#ff315c]">
              <Flame size={84} />
              <b className="font-display text-4xl sm:text-[52px] tracking-[5px] text-white leading-none mt-1">
                FF
              </b>
              <small className="text-[#cda6ff] tracking-[3px] text-[10px] font-bold mt-1.5">
                GAMING STORE
              </small>
            </div>
            <div className="absolute right-[8%] bottom-5 bg-[#1c1028] border border-[#a737ed] px-4 py-2.5 rounded-full text-[#e8b8ff] text-xs font-extrabold shadow-lg">
              ✦ PREMIUM
            </div>
          </div>
        </section>

        {/* Search & Category Filter Controls */}
        <section aria-label="Search and filter products" className="max-w-[1300px] mx-auto px-5 mb-8 space-y-3.5">
          <div className="rounded-[13px] border border-[#4b3268] bg-[#110d1b] px-4 py-3 flex items-center gap-3 text-[#bfa9d9]">
            <Search size={18} className="shrink-0" />
            <input
              type="search"
              aria-label="Search panels, tools or apps"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search panels, HUD presets, overlays, or utilities..."
              className="bg-transparent border-0 outline-none text-white text-sm flex-1 min-w-0 placeholder:text-[#88799c]"
            />
            <span className="hidden sm:inline font-mono-tabular text-[11px] tracking-widest text-[#b89fd6] shrink-0">
              {filteredProducts.length} ITEMS
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Filter by category"
              className="flex items-center gap-1.5 flex-wrap"
            >
              {['All', ...ALLOWED_CATEGORIES].map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'ff-nav-active shadow-md'
                        : 'bg-[#120d1d] border border-[#34214b] text-[#c8bdd5] hover:border-[#8742b1] hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="sort-products" className="text-xs text-[#9f93ad]">
                Sort
              </label>
              <select
                id="sort-products"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="ff-input rounded-xl px-3 py-2 text-xs font-semibold"
              >
                <option value="featured">Featured</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="newest">Newest Releases</option>
              </select>
            </div>
          </div>
        </section>

        {/* Featured Products Grid */}
        <section id="apps" aria-labelledby="featured-heading" className="max-w-[1300px] mx-auto px-5 pb-14">
          <div className="flex items-end justify-between gap-4 mb-5">
            <div>
              <span className="text-[11px] font-extrabold tracking-[2px] text-[#c45cff]">
                OUR COLLECTION
              </span>
              <h2
                id="featured-heading"
                className="font-display text-2xl sm:text-3xl font-bold mt-1.5 flex items-center gap-2.5 text-white"
              >
                <Flame className="text-[#ff496f]" size={24} />
                Featured Products
              </h2>
            </div>
            <span className="text-xs text-[#9f93ad] font-mono-tabular">
              {products.length} published
            </span>
          </div>

          {storeError && (
            <div role="alert" className="ff-panel rounded-2xl p-6 text-center text-sm text-[#ff6b86] mb-5">
              {storeError}
            </div>
          )}

          {loadingStore ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="ff-card rounded-[18px] p-5 min-h-[290px] animate-pulse space-y-4"
                >
                  <div className="w-[68px] h-[68px] rounded-[18px] bg-[#251838]" />
                  <div className="h-5 w-2/3 bg-[#251838] rounded" />
                  <div className="h-3 w-full bg-[#1e1430] rounded" />
                  <div className="h-3 w-4/5 bg-[#1e1430] rounded" />
                  <div className="h-10 w-full bg-[#251838] rounded-xl mt-6" />
                </div>
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="ff-panel rounded-2xl p-10 text-center space-y-3">
              <p className="text-base font-semibold text-white">No matching products found</p>
              <p className="text-xs text-[#9f93ad]">
                Try clearing your search query or selecting another category filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategoryFilter('All');
                }}
                className="ff-secondary-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div
              data-testid="product-grid"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            >
              {filteredProducts.map((p) => (
                <article
                  key={p.id}
                  data-testid={`product-card-${p.id}`}
                  className="ff-card ff-card-hover rounded-[18px] p-5 flex flex-col justify-between min-h-[300px]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-4">
                      <ProductIconBadge
                        name={p.name}
                        thumbnailUrl={p.thumbnailUrl}
                        icon={p.icon}
                        color={p.color}
                      />
                      <span className="text-[11px] font-bold text-[#ffb7e7] tracking-wider uppercase">
                        {p.tag}
                      </span>
                    </div>

                    <h3 className="font-display text-lg font-bold text-white leading-snug">
                      {p.name}
                    </h3>
                    <p className="text-xs text-[#d39aff] mt-1">
                      {p.category} · <span className="font-mono-tabular">{p.version}</span>
                    </p>
                    <p className="text-xs text-[#a99db8] mt-2.5 leading-relaxed line-clamp-2 min-h-[36px]">
                      {p.description}
                    </p>
                  </div>

                  <div className="mt-5 pt-3 border-t border-[#291b3b]">
                    <div className="flex items-baseline gap-2.5 mb-3.5">
                      <b className="font-mono-tabular text-2xl font-bold text-[#e68aff]">
                        {formatINR(p.price)}
                      </b>
                      {p.oldPrice && p.oldPrice > p.price && (
                        <del className="font-mono-tabular text-xs text-[#756b7d]">
                          {formatINR(p.oldPrice)}
                        </del>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectBuy(p)}
                        className="ff-buy-btn flex-1 py-2.5 px-3 rounded-[10px] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ShoppingCart size={15} />
                        Buy Now
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailProduct(p)}
                        aria-label={`View details for ${p.name}`}
                        className="ff-secondary-btn px-3 py-2.5 rounded-[10px] text-xs font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Eye size={14} />
                        Details
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* UPI Checkout & How to Buy Section — Preserving PDF 2-column layout */}
        <section
          id="payment"
          aria-labelledby="checkout-heading"
          className="max-w-[1300px] mx-auto px-5 pb-14 grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-6 items-start"
        >
          {/* Left: How to Buy */}
          <div id="how-to-buy" className="ff-panel rounded-[18px] p-6 sm:p-7">
            <span className="text-[11px] font-extrabold tracking-[2px] text-[#c45cff]">
              SIMPLE CHECKOUT
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold mt-1.5 mb-6 text-white">
              How to Buy
            </h2>
            <div className="grid gap-5">
              {[
                {
                  num: '01',
                  title: 'Select a product',
                  desc: 'Browse the collection, inspect product screenshots and version details, and click Buy Now.',
                },
                {
                  num: '02',
                  title: 'Pay securely via UPI QR',
                  desc: 'Scan the official store UPI QR code displayed in checkout using PhonePe, Google Pay, or Paytm.',
                },
                {
                  num: '03',
                  title: 'Submit UTR & screenshot evidence',
                  desc: 'Enter your 12-digit Transaction ID / UTR and upload your payment confirmation screenshot.',
                },
                {
                  num: '04',
                  title: 'Manual verification & secure download',
                  desc: 'An administrator verifies your payment against bank records. Once marked PAID, your time-limited download link unlocks.',
                },
              ].map((step) => (
                <div key={step.num} className="flex items-start gap-4">
                  <b className="font-mono-tabular text-sm text-[#e77bff] border border-[#74339a] rounded-[10px] px-3 py-2.5 shrink-0">
                    {step.num}
                  </b>
                  <div>
                    <strong className="block text-sm font-bold text-white">{step.title}</strong>
                    <small className="block text-xs text-[#a99db8] mt-1 leading-relaxed">
                      {step.desc}
                    </small>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-7 pt-5 border-t border-[#34214b] text-xs text-[#a99db8] leading-relaxed">
              <strong className="text-white block mb-1">Verification & Security Policy</strong>
              Payments are never auto-approved from screenshots alone. Every submission stays in{' '}
              <span className="text-amber-300 font-semibold">Pending Verification</span> until reviewed by an administrator. Private product files are served exclusively through short-lived signed download links.
            </div>
          </div>

          {/* Right: UPI QR Payment Card */}
          <aside className="ff-panel rounded-[18px] p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <ShoppingCart className="text-[#e35aff] shrink-0" size={26} />
              <div>
                <span className="text-[10px] font-extrabold tracking-[2px] text-[#c45cff]">
                  CHECKOUT
                </span>
                <h2 id="checkout-heading" className="font-display text-xl font-bold text-white">
                  Buy This Product
                </h2>
              </div>
            </div>

            {selectedProduct ? (
              <div className="flex items-center gap-3 py-4 my-4 border-y border-[#3d2c4d]">
                <ProductIconBadge
                  name={selectedProduct.name}
                  thumbnailUrl={selectedProduct.thumbnailUrl}
                  icon={selectedProduct.icon}
                  color={selectedProduct.color}
                  size="sm"
                />
                <div className="flex-1 min-w-0">
                  <b className="block text-sm text-white truncate">{selectedProduct.name}</b>
                  <small className="block text-[11px] text-[#a99db8]">
                    {selectedProduct.category} · {selectedProduct.version}
                  </small>
                </div>
                <strong className="font-mono-tabular text-xl font-bold text-[#e68aff] shrink-0">
                  {formatINR(selectedProduct.price)}
                </strong>
              </div>
            ) : (
              <div className="py-4 my-4 border-y border-[#3d2c4d] text-xs text-[#a99db8]">
                Select any product from the catalog above to start checkout.
              </div>
            )}

            <div className="flex items-center gap-2 text-xs font-extrabold text-[#e8d9f5] mb-3">
              <ShieldCheck size={16} className="text-[#d34dff]" />
              PAYMENT FOR BUY
            </div>

            {/* Seller UPI QR Display */}
            <div className="flex items-center gap-3.5 p-3.5 rounded-[13px] bg-[#100c18] border border-[#3e2b50] mb-4">
              <div className="w-[112px] h-[112px] shrink-0 rounded-[10px] bg-white p-1.5 flex flex-col items-center justify-center overflow-hidden text-[#5d2876]">
                {settings?.qrImageUrl ? (
                  <img
                    src={settings.qrImageUrl}
                    alt={`UPI QR code for ${settings.upiPayeeName}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <>
                    <QrCode size={58} />
                    <small className="text-[9px] font-black mt-1">SELLER UPI QR</small>
                  </>
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <b className="block text-sm text-white">Scan & Pay</b>
                <p className="text-[11px] text-[#a99db8] leading-snug">
                  Pay exact amount{' '}
                  <strong className="text-[#e68aff] font-mono-tabular">
                    {selectedProduct ? formatINR(selectedProduct.price) : '₹0'}
                  </strong>{' '}
                  to <strong className="text-white">{settings?.upiPayeeName || 'ALL FF PANEL APP'}</strong>.
                </p>
                {settings?.upiId && (
                  <button
                    type="button"
                    onClick={handleCopyUpi}
                    className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-mono-tabular text-[#d9a4ff] hover:text-white cursor-pointer"
                  >
                    {copiedUpi ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                    {settings.upiId}
                  </button>
                )}
              </div>
            </div>

            {!firebaseUser && (
              <div className="mb-4 rounded-xl bg-[#160f24] border border-[#5b3486] p-3 flex items-center justify-between gap-3">
                <p className="text-[11px] text-[#d6c9e6] leading-snug">
                  <strong className="text-white">Save orders in cloud:</strong> Sign in with Google so purchases stay saved after logout.
                </p>
                <button
                  type="button"
                  disabled={googleAuthBusy}
                  onClick={handleDirectGoogleSignIn}
                  className="px-3 py-1.5 rounded-lg bg-[#22143a] border border-[#8742b1] hover:border-[#d34dff] text-[11px] font-bold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <GoogleBadgeIcon />
                  Google
                </button>
              </div>
            )}

            <form onSubmit={handleCheckoutSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="checkout-name" className="block text-[11px] text-[#c9b7d7] mb-1">
                    Your Name *
                  </label>
                  <input
                    id="checkout-name"
                    required
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="Full name"
                    className="ff-input w-full rounded-[9px] px-3 py-2.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="checkout-email" className="block text-[11px] text-[#c9b7d7] mb-1">
                    Email Address *
                  </label>
                  <input
                    id="checkout-email"
                    type="email"
                    required
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="ff-input w-full rounded-[9px] px-3 py-2.5 text-xs"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="checkout-utr" className="block text-[11px] text-[#c9b7d7] mb-1">
                  Transaction ID / UTR *
                </label>
                <input
                  id="checkout-utr"
                  required
                  value={utr}
                  onChange={(e) => setUtr(e.target.value)}
                  placeholder="Enter 12-digit UPI UTR / reference number"
                  className="ff-input w-full rounded-[9px] px-3 py-2.5 text-xs font-mono-tabular"
                />
              </div>

              <div>
                <label htmlFor="checkout-proof" className="block text-[11px] text-[#c9b7d7] mb-1">
                  Payment Screenshot * (PNG, JPG, WEBP — max 5 MB)
                </label>
                <input
                  ref={proofInputRef}
                  id="checkout-proof"
                  type="file"
                  accept="image/*"
                  required
                  onChange={handleProofFileChange}
                  className="ff-input w-full rounded-[9px] px-3 py-2 text-[11px]"
                />
                {proofPreviewUrl && (
                  <div className="mt-2 flex items-center gap-2.5 p-2 rounded-lg bg-[#100c18] border border-[#3e2b50]">
                    <img
                      src={proofPreviewUrl}
                      alt="Uploaded payment proof preview"
                      className="w-11 h-11 rounded object-cover border border-[#58416e]"
                    />
                    <span className="text-[11px] text-emerald-300 truncate">
                      Screenshot ready: {proofFile?.name}
                    </span>
                  </div>
                )}
              </div>

              {checkoutError && (
                <p
                  role="alert"
                  className="text-xs text-[#ff6b86] bg-[#3a111c]/80 border border-[#ff496f]/40 rounded-lg px-3 py-2"
                >
                  {checkoutError}
                </p>
              )}

              <button
                type="submit"
                disabled={submittingOrder || !selectedProduct}
                className="ff-primary-btn w-full py-3.5 px-4 rounded-xl font-extrabold text-sm cursor-pointer"
              >
                {submittingOrder ? 'Submitting Payment Proof...' : 'Submit for Verification ✓'}
              </button>

              <small className="block text-[10px] text-[#82758f] leading-relaxed">
                Do not upload sensitive banking PINs or card details. Orders remain Pending until manually verified by the store administrator.
              </small>
            </form>
          </aside>
        </section>

        {/* Customer Orders & Download History Portal */}
        <CustomerPortal
          isAuthenticated={isCustomerAuthenticated}
          isGoogleSignedIn={Boolean(firebaseUser)}
          customerEmail={firebaseUser?.email || customerSessionEmail}
          authToken={activeCustomerToken}
          orders={myOrders}
          downloads={myDownloads}
          loading={loadingOrders}
          googleBusy={googleAuthBusy}
          onRefresh={() => loadCustomerOrders()}
          onGoogleSignIn={handleDirectGoogleSignIn}
          onSignOut={handleCustomerSignOut}
          onNotify={notify}
        />

        {/* Benefits Strip — Preserved from PDF */}
        <section
          aria-label="Storefront guarantees"
          className="max-w-[1300px] mx-auto px-5 pb-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          {[
            {
              icon: ShieldCheck,
              title: 'Secure Process',
              sub: 'Manual UTR & proof verification',
            },
            {
              icon: Zap,
              title: 'Protected Access',
              sub: 'Short-lived signed download links',
            },
            {
              icon: Crown,
              title: 'Authorized Products',
              sub: 'Curated lawful gaming utilities',
            },
            {
              icon: Headphones,
              title: 'Customer Support',
              sub: settings?.supportHours || 'Daily 10 AM – 10 PM IST',
            },
          ].map((b) => {
            const Icon = b.icon;
            return (
              <div
                key={b.title}
                className="rounded-[13px] border border-[#3e2d50] bg-[#130e1c] p-4 flex items-center gap-3.5"
              >
                <Icon size={24} className="text-[#d45cff] shrink-0" />
                <div>
                  <b className="block text-sm text-white">{b.title}</b>
                  <small className="block text-xs text-[#9f93ad] mt-0.5">{b.sub}</small>
                </div>
              </div>
            );
          })}
        </section>

        {/* Contact & Support Section */}
        <section
          id="contact"
          aria-labelledby="support-heading"
          className="max-w-[1300px] mx-auto px-5 pb-16"
        >
          <div className="ff-panel rounded-2xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5 space-y-4">
              <span className="text-[11px] font-extrabold tracking-[2px] text-[#c45cff]">
                CUSTOMER CARE
              </span>
              <h2 id="support-heading" className="font-display text-2xl sm:text-3xl font-bold text-white">
                Contact & Support
              </h2>
              <p className="text-sm text-[#b7abc7] leading-relaxed">
                Need help with a pending UPI verification, order receipt, or product installation guide? Send us a support message with your Order ID or UTR.
              </p>
              <div className="space-y-2.5 pt-2 text-xs text-[#d6c9e6]">
                <p>
                  <span className="text-[#9f93ad]">Email:</span>{' '}
                  <strong className="text-white">
                    {settings?.supportEmail || 'support@allffpanelapp.com'}
                  </strong>
                </p>
                <p>
                  <span className="text-[#9f93ad]">Support Handle:</span>{' '}
                  <strong className="text-white">
                    {settings?.supportHandle || '@AllFFPanelSupport'}
                  </strong>
                </p>
                <p>
                  <span className="text-[#9f93ad]">Hours:</span>{' '}
                  <strong className="text-white">
                    {settings?.supportHours || 'Daily 10:00 AM – 10:00 PM IST'}
                  </strong>
                </p>
              </div>
            </div>

            <form onSubmit={handleSupportSubmit} className="lg:col-span-7 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="support-name" className="block text-xs text-[#c9b7d7] mb-1">
                    Your Name
                  </label>
                  <input
                    id="support-name"
                    required
                    value={supportName}
                    onChange={(e) => setSupportName(e.target.value)}
                    placeholder="Your name"
                    className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="support-email" className="block text-xs text-[#c9b7d7] mb-1">
                    Email Address
                  </label>
                  <input
                    id="support-email"
                    type="email"
                    required
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="support-subject" className="block text-xs text-[#c9b7d7] mb-1">
                  Subject / Order ID
                </label>
                <input
                  id="support-subject"
                  required
                  value={supportSubject}
                  onChange={(e) => setSupportSubject(e.target.value)}
                  placeholder="e.g. Verification inquiry for Order #..."
                  className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor="support-msg" className="block text-xs text-[#c9b7d7] mb-1">
                  Message
                </label>
                <textarea
                  id="support-msg"
                  required
                  rows={3}
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  placeholder="Tell us how we can help..."
                  className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm resize-y"
                />
              </div>
              <button
                type="submit"
                disabled={submittingSupport}
                className="ff-primary-btn px-6 py-3 rounded-xl text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Send size={15} />
                {submittingSupport ? 'Sending...' : 'Send Support Message'}
              </button>
            </form>
          </div>
        </section>
      </main>

      {/* Footer — Preserving PDF disclaimer */}
      <footer className="border-t border-[#30223e] px-5 sm:px-10 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#9f93ad]">
        <b className="font-display text-[#f4eaff] tracking-wider">ALL FF PANEL APP</b>
        <span className="text-center">
          Independent digital products storefront for authorized tools and utilities. Not affiliated with Garena or Free Fire.
        </span>
        <small>© {new Date().getFullYear()} ALL FF PANEL APP</small>
      </footer>

      {/* Modals & Toasts */}
      <ProductDetailModal
        product={detailProduct}
        onClose={() => setDetailProduct(null)}
        onBuyNow={handleSelectBuy}
      />

      <AuthAdminModal
        open={authModalOpen}
        initialMode={authModalMode}
        adminSetupRequired={adminSetupRequired}
        onClose={() => setAuthModalOpen(false)}
        onAdminSessionReady={(session) => {
          setServerAdminSession(session);
          setAdminSetupRequired(false);
          setViewMode('admin');
        }}
        onNotify={notify}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
