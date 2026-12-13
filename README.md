# ALL FF PANEL APP — Full-Stack Digital Products Marketplace

A production-ready dark-neon digital products marketplace built with React, TypeScript, Tailwind CSS, Express, and Firebase (Authentication + Cloud Firestore + hardened Security Rules).

> **Compliance Notice:** This storefront only supports lawful, authorized digital products (HUD layout presets, creator overlays, sensitivity/DPI guides, performance utilities). Cheats, aimbots, unauthorized injectors, and anti-cheat bypass tools are blocked by validation rules. Not affiliated with Garena or Free Fire.

---

## Key Features

- **Customer Storefront**: Dark black + purple + red neon UI preserved from the reference design, product search, category filtering, sorting, Product Detail view with logo & screenshot gallery, UPI QR checkout with UTR + proof screenshot upload, Customer Order History, Protected Download links, Download History log, and Contact & Support form.
- **Manual UPI Payment Verification**: Customer submissions are always created as `PENDING_VERIFICATION` and never auto-approved. Admins inspect the UTR and protected screenshot proof before approving (`PAID`) or rejecting (`REJECTED`).
- **Secure Short-Lived Downloads**: Private APK/ZIP deliverables live in `data/uploads/private/` (never publicly exposed). Approved customers receive HMAC-SHA256 signed download URLs with a 120-second TTL, live ownership/revocation re-checks, and automatic download audit logging.
- **Secure Admin Dashboard**: Analytics KPIs, Recharts revenue & category charts, full Product Upload/Edit/Publish/Unpublish/Delete workflow, Payment Verification Queue with proof lightbox and instant download revocation, UPI QR & store settings manager, and download/support logs.

---

## Firebase Configuration & Collections

Firebase is pre-configured via `firebase-applet-config.json` (project `gen-lang-client-0401127860`, Firestore Enterprise database `ai-studio-6423796c-bf1d-4c02-a786-4a76fdf779c9`).

### Firestore Collections (`firebase-blueprint.json` & `firestore.rules`)

| Collection | Purpose | Access Policy |
|---|---|---|
| `/users/{userId}` | Customer/admin profiles (isolated PII) | Owner or verified Admin only; self-elevation to `admin` blocked |
| `/admins/{adminId}` | Admin allowlist | Admin-only read/write |
| `/products/{productId}` | Digital product catalog | `published` readable publicly; drafts & all writes Admin-only |
| `/orders/{orderId}` | Customer orders & revocation state | Owner or Admin read; customers create only `PENDING_VERIFICATION` matching published price; Admin-only verification/revocation |
| `/payments/{paymentId}` | UPI UTR & proof evidence | Owner or Admin read; customers create only `PENDING`; Admin-only approval/rejection |
| `/downloads/{downloadId}` | Immutable download audit log | Owner or Admin read; logged only for `PAID` non-revoked orders |
| `/admin_settings/{settingId}` | UPI QR image & support channels | Public `get`; Admin-only writes |
| `/support_messages/{messageId}` | Customer support inquiries | Owner or Admin read/create; Admin-only status resolution |

### Enabling Email/Password Sign-In (Optional)

Google Sign-In is enabled out of the box. To also enable Firebase Email/Password authentication for customers:
1. Open the [Firebase Console](https://console.firebase.google.com/) for your project.
2. Navigate to **Authentication → Sign-in method**.
3. Enable **Email/Password** and save.

---

## Environment Variables (`.env.example`)

| Variable | Description |
|---|---|
| `ADMIN_EMAIL` | Optional server-side admin email/username. If unset, use the one-time **First-Run Admin Setup** form in the Admin Login modal. |
| `ADMIN_PASSWORD` | Optional server-side admin password (set in Secrets panel; never hardcoded in frontend code). |
| `DOWNLOAD_SIGNING_SECRET` | Optional 32+ byte secret for HMAC-signing short-lived download links (auto-generated on startup if unset). |
| `SESSION_SIGNING_SECRET` | Optional 32+ byte secret for signing server Bearer session tokens (auto-generated on startup if unset). |

---

## Running & Deployment

```bash
# Install dependencies
npm install

# Run unit tests (domain validation, security crypto, Firestore rules)
npx tsx --test src/lib/marketplaceLogic.test.ts src/server/security.test.ts firestore.rules.test.ts

# Lint Firestore security rules
npx eslint firestore.rules

# Development server (Express + Vite on port 3000)
npm run dev

# Production build & start
npm run build
NODE_ENV=production npm start
```
