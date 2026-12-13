import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFirestoreDownloadPayload,
  buildFirestoreOrderPayload,
  buildFirestorePaymentPayload,
  buildFirestoreProductPayload,
  buildFirestoreSupportPayload,
  mergeById,
  normalizeTimestamp,
  parseFirestoreOrder,
} from './firestoreSyncLogic';
import type { Order, Product } from '../types/marketplace';

test('mergeById preserves all unique records and prefers freshest updatedAt', () => {
  const serverOrders: Order[] = [
    {
      id: 'ord_1',
      userId: 'uid_1',
      customerName: 'Aarav',
      customerEmail: 'aarav@example.com',
      productId: 'prod_1',
      productName: 'FF Panel Pro',
      amount: 199,
      status: 'PENDING_VERIFICATION',
      downloadRevoked: false,
      paymentId: 'pay_1',
      utr: '412345678901',
      screenshotUrl: '/api/proofs/a.png',
      createdAt: '2026-05-01T10:00:00.000Z',
      updatedAt: '2026-05-01T10:00:00.000Z',
    },
  ];

  const cloudOrders: Order[] = [
    {
      ...serverOrders[0],
      status: 'PAID',
      updatedAt: '2026-05-01T10:15:00.000Z',
    },
    {
      ...serverOrders[0],
      id: 'ord_2',
      paymentId: 'pay_2',
      utr: '412345678902',
      status: 'PAID',
      createdAt: '2026-05-02T10:00:00.000Z',
      updatedAt: '2026-05-02T10:00:00.000Z',
    },
  ];

  const merged = mergeById(cloudOrders, serverOrders);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'ord_2');
  assert.equal(merged[1].id, 'ord_1');
  assert.equal(merged[1].status, 'PAID');
});

test('buildFirestoreOrderPayload strips disallowed keys and enforces PENDING_VERIFICATION', () => {
  const order: Order = {
    id: 'ord_99',
    userId: 'cust_old',
    customerName: 'Rohan',
    customerEmail: 'rohan@example.com',
    productId: 'prod_ff_panel_pro',
    productName: 'FF Panel Pro',
    amount: 199,
    status: 'PAID', // Attempted escalation must be ignored
    downloadRevoked: true,
    rejectionReason: 'should not be present on Firestore order create',
    paymentId: 'pay_99',
    utr: '412345678999',
    screenshotUrl: '/api/proofs/p.png',
    createdAt: '2026-05-01T10:00:00.000Z',
    updatedAt: '2026-05-01T10:00:00.000Z',
  };

  const payload = buildFirestoreOrderPayload(order, 'firebase_uid_123', 'SERVER_TS');
  assert.equal(payload.userId, 'firebase_uid_123');
  assert.equal(payload.status, 'PENDING_VERIFICATION');
  assert.equal(payload.downloadRevoked, false);
  assert.equal('rejectionReason' in payload, false);
  assert.equal('verifiedBy' in payload, false);
});

test('buildFirestoreProductPayload omits null oldPrice and respects allowed fields', () => {
  const product: Product = {
    id: 'prod_test_1',
    name: 'Test Utility',
    description: 'Lawful utility package',
    category: 'Tools',
    price: 149,
    oldPrice: null,
    version: 'v1.0.0',
    tag: 'NEW',
    color: 'purple',
    icon: 'tools',
    thumbnailUrl: '',
    screenshots: [],
    fileName: 'util.zip',
    fileSize: 2048,
    fileMime: 'application/zip',
    status: 'published',
    createdBy: 'admin_1',
    createdAt: '2026-05-01T10:00:00.000Z',
    updatedAt: '2026-05-01T10:00:00.000Z',
  };

  const payload = buildFirestoreProductPayload(product, 'admin_uid_1', 'SERVER_TS');
  assert.equal('oldPrice' in payload, false);
  assert.equal(payload.createdBy, 'admin_uid_1');
  assert.equal(payload.status, 'published');
});

test('buildFirestorePaymentPayload, DownloadPayload, SupportPayload conform to rules', () => {
  const pay = buildFirestorePaymentPayload(
    {
      id: 'pay_1',
      orderId: 'ord_1',
      userId: 'u',
      productId: 'prod_1',
      amount: 199,
      utr: '123456789012',
      screenshotUrl: '/api/proofs/x.png',
      status: 'APPROVED',
      createdAt: '',
      updatedAt: '',
    },
    'uid_1',
    'TS'
  );
  assert.equal(pay.status, 'PENDING');
  assert.equal(pay.userId, 'uid_1');

  const dl = buildFirestoreDownloadPayload(
    {
      id: 'dl_1',
      orderId: 'ord_1',
      productId: 'prod_1',
      productName: 'FF Panel Pro',
      userId: 'u',
      customerEmail: 'a@b.com',
      fileName: 'pack.zip',
      downloadedAt: '',
    },
    'uid_1',
    'TS'
  );
  assert.equal(dl.userId, 'uid_1');
  assert.equal(dl.downloadedAt, 'TS');

  const sup = buildFirestoreSupportPayload(
    {
      id: 'sup_1',
      userId: 'u',
      name: 'Rohan',
      email: 'a@b.com',
      subject: 'Order help',
      message: 'Please verify my UTR.',
      status: 'resolved',
      createdAt: '',
    },
    'uid_1',
    'TS'
  );
  assert.equal(sup.status, 'open');
  assert.equal(sup.userId, 'uid_1');
});

test('normalizeTimestamp handles Firestore-like Timestamp objects and ISO strings', () => {
  const iso = normalizeTimestamp({ toDate: () => new Date('2026-05-05T12:00:00.000Z') });
  assert.equal(iso, '2026-05-05T12:00:00.000Z');
  const parsed = parseFirestoreOrder({
    id: 'ord_5',
    userId: 'uid_5',
    customerName: 'Dev',
    customerEmail: 'dev@example.com',
    productId: 'prod_1',
    productName: 'Pack',
    amount: 199,
    status: 'PAID',
    downloadRevoked: false,
    paymentId: 'pay_5',
    utr: '998877665544',
    createdAt: { seconds: 1700000000 },
    updatedAt: { seconds: 1700000500 },
  });
  assert.equal(parsed.status, 'PAID');
  assert.equal(parsed.amount, 199);
});
