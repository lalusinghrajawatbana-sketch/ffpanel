import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');

test('firestore.rules exists and enforces all Eight Pillars & Dirty Dozen guards', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // Pillar 1 & Safety Net
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // Dirty Dozen #1 & #2: Role integrity & admin allowlist
  assert.match(rules, /incoming\(\)\.role == 'customer'/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /lalusinghrajawatbana@gmail\.com/);

  // Dirty Dozen #3: PII isolation
  assert.doesNotMatch(rules, /allow read:\s*if\s*isSignedIn\(\);/);

  // Dirty Dozen #4, #5, #6, #7, #8: Never trust client payment status
  assert.match(rules, /incoming\(\)\.status == 'PENDING_VERIFICATION'/);
  assert.match(rules, /incoming\(\)\.downloadRevoked == false/);
  assert.match(rules, /incoming\(\)\.status == 'PENDING'/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(\['status', 'downloadRevoked', 'revokedReason', 'updatedAt'\]\)/);

  // Dirty Dozen #9: Unpaid or revoked download logging blocked
  assert.match(rules, /data\.status == 'PAID'/);
  assert.match(rules, /data\.downloadRevoked == false/);

  // Dirty Dozen #10: Draft product protection
  assert.match(rules, /existing\(\)\.status == 'published' \|\| isAdmin\(\)/);

  // Dirty Dozen #11: Admin settings protected
  assert.match(rules, /match \/admin_settings\/\{settingId\}/);

  // Dirty Dozen #12: Path variable hardening & strict timestamps
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);

  // All collections covered
  for (const col of [
    'users',
    'admins',
    'products',
    'orders',
    'payments',
    'downloads',
    'admin_settings',
    'support_messages',
  ]) {
    assert.match(rules, new RegExp(`match \\/${col}\\/`), `Missing match block for ${col}`);
  }
});
