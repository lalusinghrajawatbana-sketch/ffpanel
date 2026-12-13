import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  hashPassword,
  resolveConfinedPath,
  signDownloadToken,
  signSessionToken,
  verifyDownloadToken,
  verifyPassword,
  verifySessionToken,
} from './security';

const TEST_SECRET = 'unit-test-ephemeral-secret-key-2026';

test('scrypt password hashing verifies matching password and rejects wrong password', () => {
  const hash = hashPassword('Str0ngAdminPass!2026');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(verifyPassword('Str0ngAdminPass!2026', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);
});

test('short-lived download tokens validate integrity and enforce expiration', () => {
  const { token } = signDownloadToken(
    {
      orderId: 'ord_101',
      productId: 'prod_1',
      userId: 'user_42',
      fileId: 'sample.zip',
    },
    TEST_SECRET,
    120
  );

  const valid = verifyDownloadToken(token, TEST_SECRET);
  assert.ok(valid);
  assert.equal(valid.orderId, 'ord_101');
  assert.equal(valid.fileId, 'sample.zip');

  // Tampered token must fail
  assert.equal(verifyDownloadToken(`${token}tamper`, TEST_SECRET), null);

  // Wrong secret must fail
  assert.equal(verifyDownloadToken(token, 'other-secret'), null);

  // Expired token must fail
  const expired = verifyDownloadToken(token, TEST_SECRET, Date.now() + 180_000);
  assert.equal(expired, null);
});

test('session tokens sign and verify role claims safely', () => {
  const token = signSessionToken(
    { sub: 'admin-1', email: 'admin@example.com', name: 'Admin', role: 'admin' },
    TEST_SECRET,
    60
  );
  const parsed = verifySessionToken(token, TEST_SECRET);
  assert.ok(parsed);
  assert.equal(parsed.role, 'admin');
  assert.equal(verifySessionToken(token, TEST_SECRET, Date.now() + 120_000), null);
});

test('resolveConfinedPath blocks path traversal attempts', () => {
  const baseDir = path.resolve('/tmp/all-ff-private');
  const safe = resolveConfinedPath(baseDir, 'panel-pro-v2.zip');
  assert.equal(safe, path.join(baseDir, 'panel-pro-v2.zip'));

  assert.equal(resolveConfinedPath(baseDir, '../etc/passwd'), null);
  assert.equal(resolveConfinedPath(baseDir, '../../secret.env'), null);
  assert.equal(resolveConfinedPath(baseDir, 'nested/file.zip'), null);
});
