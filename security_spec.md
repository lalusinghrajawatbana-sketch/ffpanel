# Security Specification & Dirty Dozen Payloads — ALL FF PANEL APP

## 1. Data Invariants

1. **Identity & Role Integrity**: A user cannot self-assign `role: "admin"` on `/users/{userId}` or write to `/admins/{adminId}`. Admin authority is granted strictly via the bootstrapped verified admin email (`lalusinghrajawatbana@gmail.com` with `email_verified == true`) or an existing `/admins/{uid}` record.
2. **PII Isolation**: `/users/{userId}`, `/orders/{orderId}`, `/payments/{paymentId}`, `/downloads/{downloadId}`, and `/support_messages/{messageId}` contain customer emails/names and are never readable by other non-admin users.
3. **Never Trust Client Payment Status**: Customers may ONLY create `/orders/{orderId}` with `status == "PENDING_VERIFICATION"` and `downloadRevoked == false`, and `/payments/{paymentId}` with `status == "PENDING"`. Customers can NEVER update an order's `status` to `"PAID"` or clear `downloadRevoked`.
4. **Relational Integrity**: Every `/orders/{orderId}` and `/payments/{paymentId}` must reference an existing published `/products/{productId}` and match `request.auth.uid == incoming().userId`. Every `/downloads/{downloadId}` must reference an existing `/orders/{orderId}` belonging to `request.auth.uid` whose status is `"PAID"` and `downloadRevoked == false`.
5. **Draft Product Protection**: Non-admin users may only read `/products/{productId}` where `resource.data.status == "published"`. Only admins may create, edit, publish, unpublish, or delete products.
6. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on update. Ownership fields (`userId`, `productId`, `orderId`, `paymentId`) are immutable.
7. **Terminal State Locking**: Once an order reaches `PAID` or `REJECTED`, non-admin users cannot alter it; only admins can revoke/restore download access or correct states.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Class | Malicious Payload / Operation | Expected Result |
|---|-------------------|--------------|-------------------------------|-----------------|
| 1 | `/users/victim1` | Self-Privilege Escalation | Create `/users/attacker` with `{ role: "admin" }` | `PERMISSION_DENIED` |
| 2 | `/admins/attacker` | Admin Allowlist Poisoning | Non-admin creates `/admins/attacker` | `PERMISSION_DENIED` |
| 3 | `/users/victim1` | PII Blanket Read | Authenticated non-owner reads `/users/victim1` | `PERMISSION_DENIED` |
| 4 | `/orders/ord1` | Client Payment Spoofing | Customer creates order with `{ status: "PAID" }` | `PERMISSION_DENIED` |
| 5 | `/orders/ord1` | Status Escalation Update | Customer updates own order `{ status: "PAID" }` | `PERMISSION_DENIED` |
| 6 | `/orders/ord1` | Shadow / Ghost Field Injection | Customer creates order with extra `{ isVerified: true }` | `PERMISSION_DENIED` |
| 7 | `/orders/ord_bad` | Orphaned Product Reference | Customer creates order referencing nonexistent `productId` | `PERMISSION_DENIED` |
| 8 | `/payments/pay1` | Payment Auto-Approval | Customer creates payment with `{ status: "APPROVED" }` | `PERMISSION_DENIED` |
| 9 | `/downloads/dl1` | Unpaid Download Logging | Customer logs download for a `PENDING_VERIFICATION` or revoked order | `PERMISSION_DENIED` |
| 10 | `/products/draft1` | Draft Product Leak | Unauthenticated or non-admin reads a `status: "draft"` product | `PERMISSION_DENIED` |
| 11 | `/admin_settings/storefront` | UPI QR Hijacking | Non-admin updates `qrImageUrl` or `upiId` | `PERMISSION_DENIED` |
| 12 | `/orders/a..1500chars` | Path ID Poisoning & Timestamp Spoofing | Create doc with >128-char ID or backdated `createdAt` | `PERMISSION_DENIED` |

## 3. Red Team Audit Checklist

- **Shadow Update Test**: Every `create` validates `hasAll(...) && hasOnly(...)`; every `update` validates `isValid[Entity](incoming())` and `affectedKeys().hasOnly(...)`.
- **Email Spoofing Test**: Bootstrapped admin check strictly requires `request.auth.token.email == 'lalusinghrajawatbana@gmail.com' && request.auth.token.email_verified == true`.
- **PII Blanket Test**: No `allow read: if isSignedIn();` on any collection containing user emails or names.
- **Query Trust Test**: Every `allow list` checks `resource.data.userId == request.auth.uid || isAdmin()` (or `resource.data.status == 'published' || isAdmin()` for products).
