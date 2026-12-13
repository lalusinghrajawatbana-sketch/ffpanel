import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canDownloadOrder,
  canTransitionOrderStatus,
  computeDashboardAnalytics,
  filterProducts,
  formatFileSize,
  formatINR,
  validateAdminUsername,
  validateProductInput,
  validateUploadFile,
  validateUtr,
} from './marketplaceLogic';
import type { Order, Product } from '../types/marketplace';

test('validateAdminUsername accepts @ffpanel_store handle and emails while rejecting invalid input', () => {
  assert.equal(validateAdminUsername('@ffpanel_store'), true);
  assert.equal(validateAdminUsername('owner@allffpanelapp.com'), true);
  assert.equal(validateAdminUsername(''), false);
  assert.equal(validateAdminUsername('bad handle with spaces'), false);
});

test('validateProductInput accepts lawful digital products and blocks prohibited cheat tools', () => {
  const ok = validateProductInput({
    name: 'FF HUD Layout Studio',
    description: 'Customizable touch HUD layout template pack for competitive mobile gaming.',
    category: 'Premium Panel',
    price: 199,
    oldPrice: 499,
    version: 'v2.4.0',
    status: 'published',
  });
  assert.equal(ok.valid, true);

  const blocked = validateProductInput({
    name: 'Pro Aimbot Injector',
    description: 'Auto headshot hack with anti-cheat bypass',
    category: 'Tools',
    price: 299,
    version: 'v1.0',
  });
  assert.equal(blocked.valid, false);

  const badPrice = validateProductInput({
    name: 'Valid Tool',
    description: 'Helpful utility pack',
    category: 'Tools',
    price: 0,
    version: '1.0',
  });
  assert.equal(badPrice.valid, false);
});

test('validateUtr validates transaction reference IDs strictly', () => {
  assert.equal(validateUtr('429183746512').valid, true);
  assert.equal(validateUtr('UPI-2026_9988').valid, true);
  assert.equal(validateUtr('123').valid, false);
  assert.equal(validateUtr('invalid space!').valid, false);
});

test('validateUploadFile restricts extensions and file sizes', () => {
  assert.equal(validateUploadFile('panel-kit-v2.zip', 1024 * 500, 'product').valid, true);
  assert.equal(validateUploadFile('utility-app.apk', 1024 * 1024 * 12, 'product').valid, true);
  assert.equal(validateUploadFile('malware.exe', 1024, 'product').valid, false);
  assert.equal(validateUploadFile('huge.zip', 150 * 1024 * 1024, 'product').valid, false);
  assert.equal(validateUploadFile('qr-code.png', 200 * 1024, 'image').valid, true);
  assert.equal(validateUploadFile('script.html', 200, 'image').valid, false);
});

test('canTransitionOrderStatus never permits customers to approve orders', () => {
  assert.equal(canTransitionOrderStatus('PENDING_VERIFICATION', 'PAID', 'customer'), false);
  assert.equal(canTransitionOrderStatus('PENDING_VERIFICATION', 'PAID', 'admin'), true);
  assert.equal(canTransitionOrderStatus('PENDING_VERIFICATION', 'REJECTED', 'admin'), true);
  assert.equal(canTransitionOrderStatus('REJECTED', 'PAID', 'admin'), true);
});

test('canDownloadOrder strictly enforces ownership, PAID status, and non-revocation', () => {
  const baseOrder = {
    userId: 'user-1',
    customerEmail: 'buyer@example.com',
    status: 'PAID' as const,
    downloadRevoked: false,
  };

  assert.equal(canDownloadOrder(baseOrder, { userId: 'user-1' }).allowed, true);
  assert.equal(canDownloadOrder(baseOrder, { email: 'BUYER@example.com' }).allowed, true);
  assert.equal(canDownloadOrder(baseOrder, { userId: 'attacker-2' }).allowed, false);

  const pendingOrder = { ...baseOrder, status: 'PENDING_VERIFICATION' as const };
  assert.equal(canDownloadOrder(pendingOrder, { userId: 'user-1' }).allowed, false);

  const revokedOrder = { ...baseOrder, downloadRevoked: true };
  assert.equal(canDownloadOrder(revokedOrder, { userId: 'user-1' }).allowed, false);
});

test('filterProducts and computeDashboardAnalytics aggregate accurately', () => {
  const now = new Date().toISOString();
  const products: Product[] = [
    {
      id: 'p1',
      name: 'FF Panel Pro',
      description: 'HUD layout preset suite',
      category: 'Premium Panel',
      price: 199,
      oldPrice: 499,
      version: 'v2.4',
      tag: 'POPULAR',
      color: 'pink',
      icon: 'crown',
      screenshots: [],
      status: 'published',
      createdBy: 'admin',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p2',
      name: 'FPS Monitor',
      description: 'Thermal and performance dashboard',
      category: 'Performance',
      price: 149,
      version: 'v1.2',
      tag: 'FEATURED',
      color: 'blue',
      icon: 'zap',
      screenshots: [],
      status: 'draft',
      createdBy: 'admin',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const orders: Order[] = [
    {
      id: 'o1',
      userId: 'u1',
      customerName: 'Aarav',
      customerEmail: 'aarav@example.com',
      productId: 'p1',
      productName: 'FF Panel Pro',
      amount: 199,
      status: 'PAID',
      downloadRevoked: false,
      paymentId: 'pay1',
      utr: '429183746512',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'o2',
      userId: 'u2',
      customerName: 'Priya',
      customerEmail: 'priya@example.com',
      productId: 'p1',
      productName: 'FF Panel Pro',
      amount: 199,
      status: 'PENDING_VERIFICATION',
      downloadRevoked: false,
      paymentId: 'pay2',
      utr: '429183749999',
      createdAt: now,
      updatedAt: now,
    },
  ];

  assert.equal(filterProducts(products, 'HUD', 'All').length, 1);
  assert.equal(filterProducts(products, '', 'Performance').length, 1);

  const stats = computeDashboardAnalytics(products, orders, []);
  assert.equal(stats.totalProducts, 2);
  assert.equal(stats.publishedProducts, 1);
  assert.equal(stats.totalOrders, 2);
  assert.equal(stats.totalCustomers, 2);
  assert.equal(stats.totalRevenue, 199);
  assert.equal(stats.pendingPayments, 1);

  assert.equal(formatINR(1999), '₹1,999');
  assert.equal(formatFileSize(2048), '2.0 KB');
});
