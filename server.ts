import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import type {
  AdminSettings,
  DownloadLog,
  Order,
  Payment,
  Product,
  ProductCategory,
  ProductColor,
  ProductIcon,
  SupportMessage,
} from './src/types/marketplace';
import {
  canDownloadOrder,
  canTransitionOrderStatus,
  computeDashboardAnalytics,
  sanitizeStatus,
  validateAdminUsername,
  validateEmail,
  validateProductInput,
  validateUploadFile,
  validateUtr,
} from './src/lib/marketplaceLogic';
import {
  hashPassword,
  resolveConfinedPath,
  signDownloadToken,
  signSessionToken,
  timingSafeSecretMatch,
  verifyDownloadToken,
  verifyFirebaseIdToken,
  verifyPassword,
  verifySessionToken,
} from './src/server/security';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const UPLOAD_PUBLIC_DIR = path.join(DATA_DIR, 'uploads', 'public');
const UPLOAD_PRIVATE_DIR = path.join(DATA_DIR, 'uploads', 'private');
const UPLOAD_PROOFS_DIR = path.join(DATA_DIR, 'uploads', 'proofs');

for (const dir of [DATA_DIR, UPLOAD_PUBLIC_DIR, UPLOAD_PRIVATE_DIR, UPLOAD_PROOFS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

// Read Firebase projectId from firebase-applet-config.json if available
let FIREBASE_PROJECT_ID = 'gen-lang-client-0401127860';
try {
  const cfgPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    if (cfg.projectId) FIREBASE_PROJECT_ID = cfg.projectId;
  }
} catch {
  // Fallback to default provisioned project ID
}

const BOOTSTRAP_ADMIN_EMAIL = 'lalusinghrajawatbana@gmail.com';
const DEFAULT_ADMIN_USERNAME = '@ffpanel_store';
const DOWNLOAD_SECRET =
  process.env.DOWNLOAD_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_SECRET =
  process.env.SESSION_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface AdminAccount {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  createdAt: string;
}

interface ServerStore {
  adminAccount: AdminAccount | null;
  settings: AdminSettings;
  products: Product[];
  orders: Order[];
  payments: Payment[];
  downloads: DownloadLog[];
  supportMessages: SupportMessage[];
}

function createSampleZipBuffer(title: string, version: string, notes: string): Buffer {
  // Minimal valid ZIP (store method, single README.txt file) so real downloads open cleanly.
  const filename = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-readme.txt`;
  const content = Buffer.from(
    [
      `ALL FF PANEL APP — Official Licensed Digital Deliverable`,
      `Product: ${title}`,
      `Version: ${version}`,
      `License: Single-user personal digital utility license`,
      ``,
      notes,
      ``,
      `Notice: Independent digital product. Not affiliated with Garena or Free Fire.`,
    ].join('\n'),
    'utf8'
  );
  const nameBuf = Buffer.from(filename, 'utf8');

  // CRC-32 calculation
  let crc = 0xffffffff;
  for (let i = 0; i < content.length; i++) {
    crc ^= content[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  crc = (crc ^ 0xffffffff) >>> 0;

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0); // signature
  localHeader.writeUInt16LE(20, 4); // version
  localHeader.writeUInt16LE(0, 6); // flags
  localHeader.writeUInt16LE(0, 8); // compression (store)
  localHeader.writeUInt16LE(0, 10); // mod time
  localHeader.writeUInt16LE(0, 12); // mod date
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(content.length, 18);
  localHeader.writeUInt32LE(content.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0, 8);
  centralHeader.writeUInt16LE(0, 10);
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0, 14);
  centralHeader.writeUInt32LE(crc, 16);
  centralHeader.writeUInt32LE(content.length, 20);
  centralHeader.writeUInt32LE(content.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const centralOffset = localHeader.length + content.length;
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(1, 8);
  endRecord.writeUInt16LE(1, 10);
  endRecord.writeUInt32LE(centralHeader.length, 12);
  endRecord.writeUInt32LE(centralOffset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([localHeader, content, centralHeader, endRecord]);
}

function createSamplePreviewSvg(
  title: string,
  subtitle: string,
  accentA: string,
  accentB: string,
  badge: string
): string {
  const safeTitle = title.replace(/[<>&"]/g, '');
  const safeSub = subtitle.replace(/[<>&"]/g, '');
  const safeBadge = badge.replace(/[<>&"]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#171020"/>
      <stop offset="100%" stop-color="#07060d"/>
    </linearGradient>
    <linearGradient id="acc" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${accentA}"/>
      <stop offset="100%" stop-color="${accentB}"/>
    </linearGradient>
    <radialGradient id="glow" cx="78%" cy="22%" r="48%">
      <stop offset="0%" stop-color="${accentA}" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="${accentA}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="960" height="540" fill="url(#bg)"/>
  <rect width="960" height="540" fill="url(#glow)"/>
  <rect x="36" y="36" width="888" height="468" rx="22" fill="#100c18" stroke="#3b2a50" stroke-width="2"/>
  <rect x="64" y="64" width="160" height="32" rx="16" fill="#28113e" stroke="${accentA}" stroke-opacity="0.6"/>
  <text x="144" y="85" fill="#f7f4ff" font-family="sans-serif" font-size="13" font-weight="700" text-anchor="middle">${safeBadge}</text>
  <text x="64" y="156" fill="#f7f4ff" font-family="sans-serif" font-size="42" font-weight="800">${safeTitle}</text>
  <text x="64" y="198" fill="#a99db8" font-family="sans-serif" font-size="20">${safeSub}</text>
  <rect x="64" y="246" width="260" height="200" rx="16" fill="#171020" stroke="#46305d"/>
  <rect x="350" y="246" width="260" height="200" rx="16" fill="#171020" stroke="#46305d"/>
  <rect x="636" y="246" width="260" height="200" rx="16" fill="#171020" stroke="#46305d"/>
  <rect x="88" y="274" width="110" height="14" rx="7" fill="url(#acc)"/>
  <rect x="88" y="304" width="210" height="10" rx="5" fill="#34214b"/>
  <rect x="88" y="328" width="175" height="10" rx="5" fill="#34214b"/>
  <rect x="88" y="378" width="210" height="42" rx="10" fill="url(#acc)" fill-opacity="0.22" stroke="${accentA}"/>
  <rect x="374" y="274" width="140" height="14" rx="7" fill="url(#acc)"/>
  <rect x="374" y="304" width="210" height="116" rx="12" fill="#0d0b14" stroke="#3b2a50"/>
  <polyline points="392,396 436,368 474,380 518,334 566,348" fill="none" stroke="${accentA}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="660" y="274" width="120" height="14" rx="7" fill="url(#acc)"/>
  <circle cx="766" cy="362" r="50" fill="none" stroke="#34214b" stroke-width="10"/>
  <circle cx="766" cy="362" r="50" fill="none" stroke="url(#acc)" stroke-width="10" stroke-dasharray="235 80" stroke-linecap="round"/>
</svg>`;
}

function seedInitialStore(): ServerStore {
  const now = new Date().toISOString();
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString();

  const seedItems: Array<{
    id: string;
    name: string;
    category: ProductCategory;
    description: string;
    price: number;
    oldPrice: number;
    version: string;
    icon: ProductIcon;
    color: ProductColor;
    tag: string;
    accentA: string;
    accentB: string;
    fileName: string;
    notes: string;
  }> = [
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
      accentA: '#ff4eab',
      accentB: '#a81ce7',
      fileName: 'ff-panel-pro-v3.2.0.zip',
      notes: 'Includes 12 ergonomic HUD presets, DPI worksheet, and layout guide PDF.',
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
      accentA: '#c16aff',
      accentB: '#5426d8',
      fileName: 'ff-tools-pack-v2.1.4.zip',
      notes: 'Includes sensitivity converter presets, scrim scorecards, and setup docs.',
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
      accentA: '#58a7ff',
      accentB: '#6424ed',
      fileName: 'gaming-utility-v1.8.0.zip',
      notes: 'Includes Android performance checklists, thermal profile presets, and benchmark sheets.',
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
      accentA: '#ff315c',
      accentB: '#d11be9',
      fileName: 'custom-panel-overlays-v4.0.1.zip',
      notes: 'Includes 1080p/4K stream overlays, facecam borders, and OBS scene JSON.',
    },
  ];

  const products: Product[] = seedItems.map((item) => {
    const privateFileId = `${item.id}_${item.fileName}`;
    const privatePath = path.join(UPLOAD_PRIVATE_DIR, privateFileId);
    const zipBuf = createSampleZipBuffer(item.name, item.version, item.notes);
    if (!fs.existsSync(privatePath)) {
      fs.writeFileSync(privatePath, zipBuf);
    }

    const shot1Name = `${item.id}_preview_1.svg`;
    const shot2Name = `${item.id}_preview_2.svg`;
    const shot1Path = path.join(UPLOAD_PUBLIC_DIR, shot1Name);
    const shot2Path = path.join(UPLOAD_PUBLIC_DIR, shot2Name);
    if (!fs.existsSync(shot1Path)) {
      fs.writeFileSync(
        shot1Path,
        createSamplePreviewSvg(
          item.name,
          `${item.category} · ${item.version}`,
          item.accentA,
          item.accentB,
          item.tag
        ),
        'utf8'
      );
    }
    if (!fs.existsSync(shot2Path)) {
      fs.writeFileSync(
        shot2Path,
        createSamplePreviewSvg(
          `${item.name} Workspace`,
          'Preset Inspector & Quick Export Layout',
          item.accentB,
          item.accentA,
          'PREVIEW'
        ),
        'utf8'
      );
    }

    return {
      id: item.id,
      name: item.name,
      description: item.description,
      category: item.category,
      price: item.price,
      oldPrice: item.oldPrice,
      version: item.version,
      tag: item.tag,
      color: item.color,
      icon: item.icon,
      thumbnailUrl: '',
      screenshots: [`/uploads/public/${shot1Name}`, `/uploads/public/${shot2Name}`],
      fileName: item.fileName,
      fileSize: zipBuf.length,
      fileMime: 'application/zip',
      privateFileId,
      status: 'published',
      createdBy: 'system-seed',
      createdAt: twoDaysAgo,
      updatedAt: now,
    };
  });

  // Seed 2 realistic historical orders so admin analytics charts look populated immediately
  const orders: Order[] = [
    {
      id: 'ord_demo_1001',
      userId: 'cust_demo_aarav',
      customerName: 'Aarav Sharma',
      customerEmail: 'aarav.gaming@example.com',
      productId: 'prod_ff_panel_pro',
      productName: 'FF Panel Pro',
      amount: 199,
      status: 'PAID',
      downloadRevoked: false,
      paymentId: 'pay_demo_1001',
      utr: '429183746512',
      verifiedBy: BOOTSTRAP_ADMIN_EMAIL,
      createdAt: twoDaysAgo,
      updatedAt: yesterday,
    },
    {
      id: 'ord_demo_1002',
      userId: 'cust_demo_rohan',
      customerName: 'Rohan Verma',
      customerEmail: 'rohan.esports@example.com',
      productId: 'prod_custom_panel',
      productName: 'Custom Panel',
      amount: 249,
      status: 'PAID',
      downloadRevoked: false,
      paymentId: 'pay_demo_1002',
      utr: '429199881122',
      verifiedBy: BOOTSTRAP_ADMIN_EMAIL,
      createdAt: yesterday,
      updatedAt: yesterday,
    },
  ];

  const payments: Payment[] = [
    {
      id: 'pay_demo_1001',
      orderId: 'ord_demo_1001',
      userId: 'cust_demo_aarav',
      productId: 'prod_ff_panel_pro',
      amount: 199,
      utr: '429183746512',
      status: 'APPROVED',
      verifiedBy: BOOTSTRAP_ADMIN_EMAIL,
      createdAt: twoDaysAgo,
      updatedAt: yesterday,
    },
    {
      id: 'pay_demo_1002',
      orderId: 'ord_demo_1002',
      userId: 'cust_demo_rohan',
      productId: 'prod_custom_panel',
      amount: 249,
      utr: '429199881122',
      status: 'APPROVED',
      verifiedBy: BOOTSTRAP_ADMIN_EMAIL,
      createdAt: yesterday,
      updatedAt: yesterday,
    },
  ];

  const downloads: DownloadLog[] = [
    {
      id: 'dl_demo_1001',
      orderId: 'ord_demo_1001',
      productId: 'prod_ff_panel_pro',
      productName: 'FF Panel Pro',
      userId: 'cust_demo_aarav',
      customerEmail: 'aarav.gaming@example.com',
      fileName: 'ff-panel-pro-v3.2.0.zip',
      downloadedAt: yesterday,
    },
  ];

  return {
    adminAccount: null,
    settings: {
      id: 'storefront',
      upiId: 'allffpanel@upi',
      upiPayeeName: 'ALL FF PANEL APP',
      qrImageUrl: '',
      supportEmail: 'support@allffpanelapp.com',
      supportHandle: '@AllFFPanelSupport',
      supportHours: 'Daily 10:00 AM – 10:00 PM IST',
      updatedAt: now,
    },
    products,
    orders,
    payments,
    downloads,
    supportMessages: [],
  };
}

function loadStore(): ServerStore {
  if (fs.existsSync(STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as ServerStore;
      if (parsed && Array.isArray(parsed.products) && parsed.settings) {
        return parsed;
      }
    } catch {
      // Recreate store if corrupted
    }
  }
  const initial = seedInitialStore();
  fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
  return initial;
}

let store: ServerStore = loadStore();

function saveStore(): void {
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function stripPrivateFields(product: Product): Product {
  return {
    ...product,
    privateFileId: undefined,
  };
}

// Configure Multer in-memory upload handling so we strictly validate extensions & sizes BEFORE writing to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB hard limit
    files: 12,
  },
});

function saveValidatedFile(
  file: Express.Multer.File,
  kind: 'product' | 'image',
  targetDir: string
): { storedName: string; fileName: string; fileSize: number; fileMime: string } {
  const check = validateUploadFile(file.originalname, file.size, kind);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid uploaded file');
  }
  const ext = path.extname(file.originalname).toLowerCase();
  const safeStem = path
    .basename(file.originalname, ext)
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .slice(0, 48);
  const storedName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}_${safeStem || 'file'}${ext}`;
  const fullPath = resolveConfinedPath(targetDir, storedName);
  if (!fullPath) {
    throw new Error('Invalid destination path');
  }
  fs.writeFileSync(fullPath, file.buffer);
  return {
    storedName,
    fileName: `${safeStem || 'file'}${ext}`,
    fileSize: file.size,
    fileMime: file.mimetype || 'application/octet-stream',
  };
}

interface AuthContext {
  userId: string;
  email: string;
  name: string;
  role: 'admin' | 'customer';
}

declare module 'express-serve-static-core' {
  interface Request {
    authUser?: AuthContext;
  }
}

async function extractAuthUser(req: Request): Promise<AuthContext | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return null;

  // 1. Check server-issued HMAC session token (admin or customer)
  const session = verifySessionToken(token, SESSION_SECRET);
  if (session) {
    return {
      userId: session.sub,
      email: session.email,
      name: session.name,
      role: session.role,
    };
  }

  // 2. Check Firebase ID token (Google Sign-In / Firebase Auth)
  const fbUser = await verifyFirebaseIdToken(token, FIREBASE_PROJECT_ID);
  if (fbUser) {
    const isBootstrappedAdmin =
      fbUser.emailVerified &&
      fbUser.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
    return {
      userId: fbUser.uid,
      email: fbUser.email,
      name: fbUser.name,
      role: isBootstrappedAdmin ? 'admin' : 'customer',
    };
  }

  return null;
}

async function attachOptionalAuth(req: Request, _res: Response, next: NextFunction) {
  req.authUser = (await extractAuthUser(req)) ?? undefined;
  next();
}

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = await extractAuthUser(req);
  if (!user || user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator authentication required.' });
    return;
  }
  req.authUser = user;
  next();
}

function isAdminSetupRequired(): boolean {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) return false;
  return !store.adminAccount;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Serve ONLY public visual assets (product thumbnails, screenshots, UPI QR).
  // Private downloadable products and customer payment proofs are NEVER exposed here.
  app.use(
    '/uploads/public',
    express.static(UPLOAD_PUBLIC_DIR, {
      fallthrough: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=3600');
      },
    })
  );

  // Health & Bootstrap
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/bootstrap', attachOptionalAuth, (req, res) => {
    const isAdmin = req.authUser?.role === 'admin';
    const products = (isAdmin
      ? store.products
      : store.products.filter((p) => p.status === 'published')
    ).map(stripPrivateFields);

    res.json({
      products,
      settings: store.settings,
      adminSetupRequired: isAdminSetupRequired(),
      envAdminConfigured: Boolean(process.env.ADMIN_PASSWORD?.trim()),
    });
  });

  // Public & Admin Product Listings
  app.get('/api/products', attachOptionalAuth, (req, res) => {
    const isAdmin = req.authUser?.role === 'admin';
    const list = (isAdmin
      ? store.products
      : store.products.filter((p) => p.status === 'published')
    ).map(stripPrivateFields);
    res.json({ products: list });
  });

  app.get('/api/products/:id', attachOptionalAuth, (req, res) => {
    const product = store.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (product.status !== 'published' && req.authUser?.role !== 'admin') {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ product: stripPrivateFields(product) });
  });

  // --- Admin Authentication (Server-Verified, Zero Hardcoded Credentials) ---
  app.get('/api/admin/auth/status', (_req, res) => {
    res.json({
      adminSetupRequired: isAdminSetupRequired(),
      envAdminConfigured: Boolean(process.env.ADMIN_PASSWORD?.trim()),
      configuredEmailHint:
        process.env.ADMIN_USERNAME?.trim() ||
        process.env.ADMIN_EMAIL?.trim() ||
        store.adminAccount?.email ||
        DEFAULT_ADMIN_USERNAME,
    });
  });

  app.post('/api/admin/auth/claim', (req, res) => {
    if (!isAdminSetupRequired()) {
      res.status(409).json({
        error: 'Admin credentials are already configured. Please sign in with your existing password.',
      });
      return;
    }
    const username = String(req.body?.username ?? req.body?.email ?? DEFAULT_ADMIN_USERNAME)
      .trim()
      .toLowerCase();
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? 'Store Admin').trim().slice(0, 80);

    if (!validateAdminUsername(username)) {
      res.status(400).json({ error: 'Please enter a valid admin username (e.g. @ffpanel_store) or email.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters long.' });
      return;
    }

    const account: AdminAccount = {
      id: `admin_${crypto.randomBytes(8).toString('hex')}`,
      email: username,
      displayName: displayName || 'Store Admin',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    store.adminAccount = account;
    saveStore();

    const token = signSessionToken(
      { sub: account.id, email: account.email, name: account.displayName, role: 'admin' },
      SESSION_SECRET
    );
    res.status(201).json({
      token,
      admin: { id: account.id, email: account.email, name: account.displayName, role: 'admin' },
    });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    const identifier = String(req.body?.username ?? req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Admin username and password are required.' });
      return;
    }

    const envPass = process.env.ADMIN_PASSWORD?.trim();
    const envUsername = (process.env.ADMIN_USERNAME?.trim() || DEFAULT_ADMIN_USERNAME).toLowerCase();
    const envEmail = (process.env.ADMIN_EMAIL?.trim() || BOOTSTRAP_ADMIN_EMAIL).toLowerCase();

    if (envPass) {
      const idMatches =
        identifier === envUsername || identifier === envEmail || identifier === 'admin';
      const passMatches = timingSafeSecretMatch(password, envPass);
      if (!idMatches || !passMatches) {
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }
      const token = signSessionToken(
        { sub: 'admin_env', email: envUsername, name: 'Store Admin', role: 'admin' },
        SESSION_SECRET
      );
      res.json({
        token,
        admin: { id: 'admin_env', email: envUsername, name: 'Store Admin', role: 'admin' },
      });
      return;
    }

    if (!store.adminAccount) {
      res.status(400).json({
        error: 'No admin account has been configured yet. Complete the first-run Admin Setup form.',
      });
      return;
    }

    const emailMatches =
      identifier === store.adminAccount.email.toLowerCase() ||
      identifier === store.adminAccount.displayName.toLowerCase();
    const passMatches = verifyPassword(password, store.adminAccount.passwordHash);
    if (!emailMatches || !passMatches) {
      res.status(401).json({ error: 'Invalid administrator username or password.' });
      return;
    }

    const token = signSessionToken(
      {
        sub: store.adminAccount.id,
        email: store.adminAccount.email,
        name: store.adminAccount.displayName,
        role: 'admin',
      },
      SESSION_SECRET
    );
    res.json({
      token,
      admin: {
        id: store.adminAccount.id,
        email: store.adminAccount.email,
        name: store.adminAccount.displayName,
        role: 'admin',
      },
    });
  });

  // --- Admin Overview & Analytics ---
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const analytics = computeDashboardAnalytics(
      store.products,
      store.orders,
      store.downloads
    );
    res.json({
      analytics,
      products: store.products.map(stripPrivateFields),
      orders: [...store.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      payments: [...store.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      downloads: [...store.downloads].sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt)),
      supportMessages: [...store.supportMessages].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      ),
      settings: store.settings,
    });
  });

  // --- Admin Product Upload, Edit, Publish Toggle, Delete ---
  const productUploadFields = upload.fields([
    { name: 'thumbnail', maxCount: 1 },
    { name: 'screenshots', maxCount: 6 },
    { name: 'productFile', maxCount: 1 },
  ]);

  app.post('/api/admin/products', requireAdmin, productUploadFields, (req, res) => {
    try {
      const files = (req.files as Record<string, Express.Multer.File[]>) || {};
      const price = Number(req.body?.price);
      const oldPriceRaw = req.body?.oldPrice;
      const oldPrice =
        oldPriceRaw !== undefined && oldPriceRaw !== '' && Number(oldPriceRaw) > 0
          ? Number(oldPriceRaw)
          : null;

      const validation = validateProductInput({
        name: String(req.body?.name ?? ''),
        description: String(req.body?.description ?? ''),
        category: String(req.body?.category ?? 'Premium Panel'),
        price,
        oldPrice,
        version: String(req.body?.version ?? 'v1.0.0'),
        status: String(req.body?.status ?? 'published'),
      });
      if (!validation.valid) {
        res.status(400).json({ error: validation.error });
        return;
      }

      let thumbnailUrl = '';
      if (files.thumbnail?.[0]) {
        const saved = saveValidatedFile(files.thumbnail[0], 'image', UPLOAD_PUBLIC_DIR);
        thumbnailUrl = `/uploads/public/${saved.storedName}`;
      }

      const screenshots: string[] = [];
      if (files.screenshots?.length) {
        for (const shot of files.screenshots.slice(0, 6)) {
          const saved = saveValidatedFile(shot, 'image', UPLOAD_PUBLIC_DIR);
          screenshots.push(`/uploads/public/${saved.storedName}`);
        }
      }

      const id = `prod_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      let fileName = '';
      let fileSize = 0;
      let fileMime = 'application/zip';
      let privateFileId = '';

      if (files.productFile?.[0]) {
        const saved = saveValidatedFile(files.productFile[0], 'product', UPLOAD_PRIVATE_DIR);
        fileName = saved.fileName;
        fileSize = saved.fileSize;
        fileMime = saved.fileMime;
        privateFileId = saved.storedName;
      } else {
        // Create a valid fallback deliverable archive if admin publishes metadata before uploading a binary
        const fallbackName = `${String(req.body.name)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')}-${String(req.body.version || 'v1.0').trim()}.zip`;
        const storedName = `${id}_${fallbackName}`;
        const zipBuf = createSampleZipBuffer(
          String(req.body.name).trim(),
          String(req.body.version || 'v1.0').trim(),
          String(req.body.description).trim()
        );
        const dest = resolveConfinedPath(UPLOAD_PRIVATE_DIR, storedName);
        if (dest) {
          fs.writeFileSync(dest, zipBuf);
          fileName = fallbackName;
          fileSize = zipBuf.length;
          privateFileId = storedName;
        }
      }

      const color = (['pink', 'purple', 'blue', 'red'].includes(String(req.body?.color))
        ? String(req.body.color)
        : 'purple') as ProductColor;
      const icon = (['crown', 'tools', 'zap', 'target', 'smartphone'].includes(
        String(req.body?.icon)
      )
        ? String(req.body.icon)
        : 'tools') as ProductIcon;

      const now = new Date().toISOString();
      const product: Product = {
        id,
        name: String(req.body.name).trim(),
        description: String(req.body.description).trim(),
        category: String(req.body.category || 'Premium Panel') as ProductCategory,
        price,
        oldPrice,
        version: String(req.body.version || 'v1.0.0').trim(),
        tag: String(req.body.tag || 'NEW').trim().slice(0, 32).toUpperCase(),
        color,
        icon,
        thumbnailUrl,
        screenshots,
        fileName,
        fileSize,
        fileMime,
        privateFileId,
        status: sanitizeStatus(String(req.body?.status)),
        createdBy: req.authUser!.userId,
        createdAt: now,
        updatedAt: now,
      };

      store.products.unshift(product);
      saveStore();
      res.status(201).json({ product: stripPrivateFields(product) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Product upload failed.' });
    }
  });

  app.put('/api/admin/products/:id', requireAdmin, productUploadFields, (req, res) => {
    try {
      const idx = store.products.findIndex((p) => p.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      const existing = store.products[idx];
      const files = (req.files as Record<string, Express.Multer.File[]>) || {};

      const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
      const description =
        req.body?.description !== undefined
          ? String(req.body.description).trim()
          : existing.description;
      const category = (req.body?.category ?? existing.category) as ProductCategory;
      const price = req.body?.price !== undefined ? Number(req.body.price) : existing.price;
      const oldPriceRaw = req.body?.oldPrice;
      const oldPrice =
        oldPriceRaw === undefined
          ? existing.oldPrice
          : oldPriceRaw === '' || Number(oldPriceRaw) <= 0
            ? null
            : Number(oldPriceRaw);
      const version =
        req.body?.version !== undefined ? String(req.body.version).trim() : existing.version;
      const status =
        req.body?.status !== undefined
          ? sanitizeStatus(String(req.body.status))
          : existing.status;

      const validation = validateProductInput({
        name,
        description,
        category,
        price,
        oldPrice,
        version,
        status,
      });
      if (!validation.valid) {
        res.status(400).json({ error: validation.error });
        return;
      }

      let thumbnailUrl = existing.thumbnailUrl ?? '';
      if (files.thumbnail?.[0]) {
        const saved = saveValidatedFile(files.thumbnail[0], 'image', UPLOAD_PUBLIC_DIR);
        thumbnailUrl = `/uploads/public/${saved.storedName}`;
      }

      let screenshots = [...existing.screenshots];
      if (files.screenshots?.length) {
        const uploadedShots: string[] = [];
        for (const shot of files.screenshots.slice(0, 6)) {
          const saved = saveValidatedFile(shot, 'image', UPLOAD_PUBLIC_DIR);
          uploadedShots.push(`/uploads/public/${saved.storedName}`);
        }
        screenshots = uploadedShots;
      }

      let fileName = existing.fileName;
      let fileSize = existing.fileSize;
      let fileMime = existing.fileMime;
      let privateFileId = existing.privateFileId;
      if (files.productFile?.[0]) {
        const saved = saveValidatedFile(files.productFile[0], 'product', UPLOAD_PRIVATE_DIR);
        fileName = saved.fileName;
        fileSize = saved.fileSize;
        fileMime = saved.fileMime;
        privateFileId = saved.storedName;
      }

      const color = (['pink', 'purple', 'blue', 'red'].includes(String(req.body?.color))
        ? String(req.body.color)
        : existing.color) as ProductColor;
      const icon = (['crown', 'tools', 'zap', 'target', 'smartphone'].includes(
        String(req.body?.icon)
      )
        ? String(req.body.icon)
        : existing.icon) as ProductIcon;

      const updated: Product = {
        ...existing,
        name,
        description,
        category,
        price,
        oldPrice,
        version,
        tag:
          req.body?.tag !== undefined
            ? String(req.body.tag).trim().slice(0, 32).toUpperCase() || existing.tag
            : existing.tag,
        color,
        icon,
        thumbnailUrl,
        screenshots,
        fileName,
        fileSize,
        fileMime,
        privateFileId,
        status,
        updatedAt: new Date().toISOString(),
      };

      store.products[idx] = updated;
      saveStore();
      res.json({ product: stripPrivateFields(updated) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Product update failed.' });
    }
  });

  app.patch('/api/admin/products/:id/status', requireAdmin, (req, res) => {
    const product = store.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    product.status = sanitizeStatus(String(req.body?.status));
    product.updatedAt = new Date().toISOString();
    saveStore();
    res.json({ product: stripPrivateFields(product) });
  });

  app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    store.products.splice(idx, 1);
    saveStore();
    res.json({ deleted: true, id: req.params.id });
  });

  // --- Admin Settings (UPI QR Code & Support Details) ---
  app.put('/api/admin/settings', requireAdmin, upload.single('qrImage'), (req, res) => {
    try {
      let qrImageUrl = store.settings.qrImageUrl;
      if (req.file) {
        const saved = saveValidatedFile(req.file, 'image', UPLOAD_PUBLIC_DIR);
        qrImageUrl = `/uploads/public/${saved.storedName}`;
      }
      store.settings = {
        ...store.settings,
        upiId: String(req.body?.upiId ?? store.settings.upiId).trim().slice(0, 120),
        upiPayeeName:
          String(req.body?.upiPayeeName ?? store.settings.upiPayeeName).trim().slice(0, 120) ||
          'ALL FF PANEL APP',
        qrImageUrl,
        supportEmail: String(req.body?.supportEmail ?? store.settings.supportEmail)
          .trim()
          .slice(0, 200),
        supportHandle: String(req.body?.supportHandle ?? store.settings.supportHandle)
          .trim()
          .slice(0, 120),
        supportHours: String(req.body?.supportHours ?? store.settings.supportHours)
          .trim()
          .slice(0, 120),
        updatedBy: req.authUser!.email,
        updatedAt: new Date().toISOString(),
      };
      saveStore();
      res.json({ settings: store.settings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Settings update failed.' });
    }
  });

  // --- Customer UPI Payment Submission (NEVER auto-approves!) ---
  app.post('/api/orders', attachOptionalAuth, upload.single('screenshot'), (req, res) => {
    try {
      const productId = String(req.body?.productId ?? '').trim();
      const customerName = String(req.body?.customerName ?? req.authUser?.name ?? '').trim();
      const customerEmail = String(req.body?.customerEmail ?? req.authUser?.email ?? '')
        .trim()
        .toLowerCase();
      const utr = String(req.body?.utr ?? '').trim();

      const product = store.products.find(
        (p) => p.id === productId && p.status === 'published'
      );
      if (!product) {
        res.status(404).json({ error: 'Selected product is unavailable.' });
        return;
      }
      if (customerName.length < 2 || customerName.length > 120) {
        res.status(400).json({ error: 'Please enter your full name (2–120 characters).' });
        return;
      }
      if (!validateEmail(customerEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address for order tracking.' });
        return;
      }
      const utrCheck = validateUtr(utr);
      if (!utrCheck.valid) {
        res.status(400).json({ error: utrCheck.error });
        return;
      }
      if (!req.file) {
        res.status(400).json({
          error: 'Please upload your UPI payment screenshot as verification evidence.',
        });
        return;
      }

      // Prevent duplicate UTR reuse across active orders
      const duplicateUtr = store.orders.find(
        (o) => o.utr.toLowerCase() === utr.toLowerCase() && o.status !== 'REJECTED'
      );
      if (duplicateUtr) {
        res.status(409).json({
          error: 'This Transaction ID / UTR has already been submitted for another order.',
        });
        return;
      }

      const savedProof = saveValidatedFile(req.file, 'image', UPLOAD_PROOFS_DIR);
      const screenshotUrl = `/api/proofs/${savedProof.storedName}`;

      const now = new Date().toISOString();
      const userId =
        req.authUser?.userId ||
        `cust_${crypto.createHash('sha256').update(customerEmail).digest('hex').slice(0, 16)}`;
      const orderId = `ord_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const paymentId = `pay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

      // CRITICAL: Status is ALWAYS server-forced to PENDING_VERIFICATION. Never trust client status.
      const order: Order = {
        id: orderId,
        userId,
        customerName,
        customerEmail,
        productId: product.id,
        productName: product.name,
        amount: product.price,
        status: 'PENDING_VERIFICATION',
        downloadRevoked: false,
        paymentId,
        utr,
        screenshotUrl,
        createdAt: now,
        updatedAt: now,
      };

      const payment: Payment = {
        id: paymentId,
        orderId,
        userId,
        productId: product.id,
        amount: product.price,
        utr,
        screenshotUrl,
        status: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };

      store.orders.unshift(order);
      store.payments.unshift(payment);
      saveStore();

      const customerToken = signSessionToken(
        { sub: userId, email: customerEmail, name: customerName, role: 'customer' },
        SESSION_SECRET,
        60 * 60 * 24 * 7
      );

      res.status(201).json({
        order,
        payment,
        customerToken,
        message:
          'Payment submitted for manual admin verification. Download access unlocks once verified.',
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Order submission failed.' });
    }
  });

  // --- Customer Orders & Download History ---
  app.get('/api/orders/mine', attachOptionalAuth, (req, res) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Please sign in to view your orders and downloads.' });
      return;
    }

    const myOrders = store.orders
      .filter(
        (o) =>
          o.userId === authUser.userId ||
          (authUser.email && o.customerEmail.toLowerCase() === authUser.email.toLowerCase())
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const myDownloads = store.downloads
      .filter(
        (d) =>
          d.userId === authUser.userId ||
          (authUser.email && d.customerEmail.toLowerCase() === authUser.email.toLowerCase())
      )
      .sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt));

    res.json({ orders: myOrders, downloads: myDownloads });
  });

  // --- Protected Payment Proof Image Serving (Admin or Owning Customer Only) ---
  app.get('/api/proofs/:filename', attachOptionalAuth, (req, res) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Authentication required to inspect payment proof.' });
      return;
    }
    const filename = String(req.params.filename || '');
    const order = store.orders.find((o) => o.screenshotUrl === `/api/proofs/${filename}`);
    if (!order) {
      res.status(404).json({ error: 'Proof image not found.' });
      return;
    }
    const isOwner =
      order.userId === authUser.userId ||
      (authUser.email && order.customerEmail.toLowerCase() === authUser.email.toLowerCase());
    if (!isOwner && authUser.role !== 'admin') {
      res.status(403).json({ error: 'Not authorized to view this payment screenshot.' });
      return;
    }

    const filePath = resolveConfinedPath(UPLOAD_PROOFS_DIR, filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Proof file missing.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(filePath);
  });

  // --- Admin Manual Payment Verification & Order Revocation ---
  app.post('/api/admin/orders/:id/verify', requireAdmin, (req, res) => {
    const order = store.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const action = String(req.body?.action ?? '').toUpperCase();
    const reason = String(req.body?.reason ?? '').trim().slice(0, 300);

    if (action !== 'APPROVE' && action !== 'REJECT') {
      res.status(400).json({ error: 'Action must be APPROVE or REJECT.' });
      return;
    }

    const nextStatus = action === 'APPROVE' ? 'PAID' : 'REJECTED';
    if (!canTransitionOrderStatus(order.status, nextStatus, 'admin')) {
      res.status(400).json({ error: `Cannot transition order from ${order.status} to ${nextStatus}.` });
      return;
    }

    const now = new Date().toISOString();
    order.status = nextStatus;
    order.verifiedBy = req.authUser!.email;
    order.rejectionReason = action === 'REJECT' ? reason || 'Payment could not be verified.' : '';
    order.updatedAt = now;

    const payment = store.payments.find((p) => p.id === order.paymentId);
    if (payment) {
      payment.status = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      payment.verifiedBy = req.authUser!.email;
      payment.rejectionReason = order.rejectionReason;
      payment.updatedAt = now;
    }

    saveStore();
    res.json({ order, payment });
  });

  app.post('/api/admin/orders/:id/revoke', requireAdmin, (req, res) => {
    const order = store.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const revoked = Boolean(req.body?.revoked);
    const reason = String(req.body?.reason ?? '').trim().slice(0, 300);

    order.downloadRevoked = revoked;
    order.revokedReason = revoked ? reason || 'Access revoked by administrator.' : '';
    order.updatedAt = new Date().toISOString();
    saveStore();
    res.json({ order });
  });

  // --- Secure Short-Lived Signed Download System ---
  app.post('/api/downloads/request', attachOptionalAuth, (req, res) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Authentication required to request a secure download.' });
      return;
    }
    const orderId = String(req.body?.orderId ?? '').trim();
    const order = store.orders.find((o) => o.id === orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const access = canDownloadOrder(order, {
      userId: authUser.userId,
      email: authUser.email,
      isAdmin: authUser.role === 'admin',
    });
    if (!access.allowed) {
      res.status(403).json({ error: access.reason || 'Download access denied.' });
      return;
    }

    const product = store.products.find((p) => p.id === order.productId);
    if (!product || !product.privateFileId) {
      res.status(404).json({ error: 'Digital product package is not available for download.' });
      return;
    }

    const ttlSeconds = 120;
    const { token, expiresAt } = signDownloadToken(
      {
        orderId: order.id,
        productId: product.id,
        userId: order.userId,
        fileId: product.privateFileId,
      },
      DOWNLOAD_SECRET,
      ttlSeconds
    );

    res.json({
      downloadUrl: `/api/downloads/file/${encodeURIComponent(token)}`,
      expiresAt,
      ttlSeconds,
      fileName: product.fileName || `${product.id}.zip`,
    });
  });

  app.get('/api/downloads/file/:token', (req, res) => {
    const token = String(req.params.token || '');
    const payload = verifyDownloadToken(token, DOWNLOAD_SECRET);
    if (!payload) {
      res.status(403).json({
        error: 'Download link is invalid or expired. Please request a fresh secure link.',
      });
      return;
    }

    // Re-verify live order state so admin revocation takes effect immediately
    const order = store.orders.find((o) => o.id === payload.orderId);
    if (!order || order.status !== 'PAID' || order.downloadRevoked) {
      res.status(403).json({
        error: 'Download access for this order is not active or has been revoked.',
      });
      return;
    }

    const product = store.products.find((p) => p.id === payload.productId);
    if (!product || product.privateFileId !== payload.fileId) {
      res.status(404).json({ error: 'Product package could not be verified.' });
      return;
    }

    const filePath = resolveConfinedPath(UPLOAD_PRIVATE_DIR, payload.fileId);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Private product file not found on storage.' });
      return;
    }

    // Log verified download activity
    const downloadEntry: DownloadLog = {
      id: `dl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      orderId: order.id,
      productId: product.id,
      productName: product.name,
      userId: order.userId,
      customerEmail: order.customerEmail,
      fileName: product.fileName || `${product.id}.zip`,
      downloadedAt: new Date().toISOString(),
    };
    store.downloads.unshift(downloadEntry);
    saveStore();

    res.setHeader('Cache-Control', 'private, no-store');
    res.download(filePath, downloadEntry.fileName);
  });

  // --- Support Contact Form ---
  app.post('/api/support', attachOptionalAuth, (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const subject = String(req.body?.subject ?? '').trim();
    const message = String(req.body?.message ?? '').trim();

    if (name.length < 2 || name.length > 120) {
      res.status(400).json({ error: 'Please enter your name (2–120 characters).' });
      return;
    }
    if (!validateEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (subject.length < 2 || subject.length > 160) {
      res.status(400).json({ error: 'Please enter a subject (2–160 characters).' });
      return;
    }
    if (message.length < 5 || message.length > 2000) {
      res.status(400).json({ error: 'Please enter a message (5–2000 characters).' });
      return;
    }

    const entry: SupportMessage = {
      id: `msg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: req.authUser?.userId || `guest_${crypto.randomBytes(4).toString('hex')}`,
      name,
      email,
      subject,
      message,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    store.supportMessages.unshift(entry);
    saveStore();
    res.status(201).json({ message: entry });
  });

  app.patch('/api/admin/support/:id', requireAdmin, (req, res) => {
    const item = store.supportMessages.find((m) => m.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }
    item.status = req.body?.status === 'resolved' ? 'resolved' : 'open';
    saveStore();
    res.json({ message: item });
  });

  // Global error handler for Multer & unexpected API errors
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const msg = err instanceof Error ? err.message : 'Request failed.';
      res.status(400).json({ error: msg });
      return;
    }
    next(err);
  });

  // Mount Vite in dev or serve built dist in production
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ALL FF PANEL APP server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
