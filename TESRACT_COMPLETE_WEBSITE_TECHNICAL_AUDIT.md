# TESRACT — Complete Website Architecture, Functionality & Production Readiness Audit

**Audit Date:** 2026-12-25  
**Audit Scope:** Full read-only technical and functional audit of the TESRACT codebase (Public website, Brand workspace, Clipper workspace, Admin workspace, backend API, PostgreSQL schema, authentication, financial logic, security, UI/UX, and production readiness).  
**Mode:** Strictly audit-only. Zero application source files, configurations, database schemas, or database records were modified.  
**Security Note:** No passwords, API keys, Firebase secrets, database credentials, access tokens, or personal payout credentials are included in this report.

---

## Status Legend

- `WORKING` — Verified directly in source code (and runtime-checked where noted under Section 20).
- `INCOMPLETE` — Partially built or missing expected UI/workflow wiring despite partial backend or frontend code existing.
- `NOT IMPLEMENTED` — Capability does not exist in the codebase.
- `CONFIRMED ISSUE` — Definite bug, defect, mismatch, unused code, or policy/validation flaw directly observed in source code.
- `POTENTIAL ISSUE` — Risk, edge case, or scalability/security concern that depends on environment, usage, or concurrency.
- `NOT TESTED` — Could not be verified interactively during a non-destructive read-only audit (e.g., authenticated flows behind Firebase Google Sign-In, live writes, file uploads).

---

## Executive Summary

TESRACT is a **monolithic full-stack TypeScript application** (`Vite 8` + `React 19` + `Express 4` + `Cloud SQL PostgreSQL` + `Drizzle ORM` + `Firebase Google Sign-In`) totaling **26,199 lines** of first-party TypeScript/TSX code across `server.ts` (5,926 lines), 19 React components, shared domain helpers (`src/lib/domain.ts`), auth middleware, and a 17-table relational schema.

**Overall readiness verdict:** **Not yet ready for high-volume production launch without targeted fixes**, primarily due to:
1. **Ephemeral local disk storage** for uploaded source footage and campaign banners (`storage/footage`, `storage/banners`), which resets on container redeploy.
2. **File upload validation defect** (`&&` instead of `||` plus `application/octet-stream` in `upload.fileFilter`) and multer writing to disk prior to campaign ownership verification.
3. **Workflow & policy gaps**: 7-day verification not hard-enforced on submission finalization; missing `withdrawal_paid` ledger entry on payout confirmation; Brand direct edit and change-request UI missing despite backend endpoints existing; campaign status transition inconsistency between Campaign Decision API and Public Website Visibility API.
4. **Architectural maintainability**: `server.ts` is 5,926 lines in one file, `AdminWorkspace.tsx` is 3,968 lines, workspace tabs are not URL-synced on refresh, and the client ships as a single **1.65 MB** (`407 kB` gzip) JS bundle with no code splitting.
5. **Strong foundations already in place**: Transactional PostgreSQL row locking (`FOR UPDATE`) protects View Type finalization, Pool Type distribution, withdrawal holds, and refunds; strict separation of INR/USD ledgers; server-derived RBAC with Firebase token verification (`verifyIdToken`); automated TypeScript compilation (`tsc --noEmit`: 0 errors), unit tests (6/6 passing), and production Vite build all pass.

---

## 1. Project Architecture

### 1.1 Technology Stack

| Layer | Technology | Version (`package.json`) | Status | Notes |
|---|---|---|---|---|
| Frontend Framework | React | `^19.0.1` | `WORKING` | Functional components + hooks, no state library (uses Context + local state) |
| Frontend Build Tool | Vite | `^8.3.0` | `WORKING` | Single JS bundle (`dist/assets/index-ChUom3ng.js`, `1,652.44 kB` / `407.21 kB` gzip) |
| Styling | Tailwind CSS (`@tailwindcss/vite`) | `^4.3.3` | `WORKING` | CSS variables + automatic OS/browser Light/Dark theme (`prefers-color-scheme`) |
| Icons / Charts | `lucide-react`, `recharts` | `^0.546.0`, `^3.11.3` | `WORKING` | Used across workspaces and reports |
| Language | TypeScript | `^7.0.2` | `WORKING` | `"type": "module"`, strict `tsc --noEmit` passes with 0 errors |
| Backend Framework | Express | `^4.21.2` | `WORKING` | Single file `server.ts` (5,926 lines), serves API + Vite middleware (dev) or `dist/` (prod) |
| Runtime Execution | `tsx` | `^4.21.0` | `POTENTIAL ISSUE` | Both `"dev"` and `"start"` run `tsx server.ts` instead of compiled JS |
| Database | Cloud SQL PostgreSQL (`pg`) | `^8.23.1` | `WORKING` | Connection pool `max: 10`, `connectionTimeoutMillis: 15000` (`src/db/index.ts`) |
| ORM / Migrations | `drizzle-orm` / `drizzle-kit` | `^0.45.4` / `^0.31.11` | `WORKING` | 17 relational tables in `src/db/schema.ts` |
| Validation | Zod | `^4.6.7` | `WORKING` | Server-side schema validation across mutation endpoints |
| File Uploads | Multer | `^2.5.0` | `CONFIRMED ISSUE` | Disk storage in `process.cwd()/storage/*`; filter bug documented in §11/§14 |
| Authentication | Firebase Client + `firebase-admin` | `^13.5.1` / `^14.7.0` | `WORKING` | Google Sign-In popup + server-side `adminAuth.verifyIdToken()` |
| Unused Dependency | `@google/genai` | `^2.4.0` | `CONFIRMED ISSUE` | Present in `package.json`, unused for runtime AI features in audited code |

### 1.2 Project Structure & File Sizes

| Path | Lines | Responsibility |
|---|---|---|
| `server.ts` | 5,926 | Entire Express API (79 endpoints), Multer config, startup seeding, Vite/static serving |
| `src/App.tsx` | 567 | Top-level SPA router (History API), auth redirects, sidebar shell, workspace switcher |
| `src/components/AdminWorkspace.tsx` | 3,968 | Main Admin shell, Overview, Approvals, Campaigns, Brands, Clippers, Verification, Withdrawals, Pool Payouts, Payments, Reports, Support, FAQs, Access, Settings |
| `src/components/PublicPages.tsx` | 2,494 | All public pages, header/footer, auth screens, `OnboardingScreen`, campaign deep-link modal |
| `src/components/BrandWorkspace.tsx` | 1,504 | Brand overview, campaign creation, campaigns & footage, submissions, analytics, budgets, reports |
| `src/components/AdminCampaignDetailPage.tsx` | 1,347 | Dedicated full-page Admin campaign review, status controls, change-request decision, footage vault, payment type config |
| `src/components/ClipperWorkspace.tsx` | 1,317 | Clipper overview, discover campaigns, submit clips (7d tracking), earnings, wallet & withdrawals, social accounts |
| `src/components/AdminSubViews.tsx` | 1,258 | `PlatformActivityView`, `AdminAssetsView`, `AdminLedgerView`, `AdminAuditLogsView`, etc. |
| `src/components/FootageVaultModal.tsx` | 972 | Brand footage upload/link/delete modal |
| `src/components/AdminPublicWebsiteView.tsx` | 888 | Admin Public Website management (preview, campaign visibility/featuring, page inventory) |
| `src/components/FraudReviewView.tsx` | 844 | Admin Fraud & Risk investigation page & transactional decision UI |
| `src/components/SharedWorkspaceViews.tsx` | 645 | Notifications, Profile/Settings, Support tickets (shared across roles) |
| `src/components/BrandCampaignDetailModal.tsx` | 411 | Brand campaign detail popup/modal |
| `src/components/AdminCampaignDetailModal.tsx` | 395 | **ORPHANED / UNUSED** (replaced by `AdminCampaignDetailPage.tsx`) |
| `src/components/AdminClipperDetailPage.tsx` | 333 | Dedicated full-page Admin clipper inspection |
| `src/components/AdminBrandDetailPage.tsx` | 313 | Dedicated full-page Admin brand inspection |
| `src/components/UiPrimitives.tsx` | 305 | Shared UI primitives, buttons, modals, `ToastBanner` |
| `src/components/CampaignMaterialsCard.tsx` | 273 | Shared campaign footage/reference materials renderer |
| `src/components/AuthContext.tsx` | 271 | Firebase Auth listener, `authFetch` Bearer helper, `loginWithGoogle`, `selectRole`, toast state |
| `src/components/CampaignCard.tsx` | 140 | Compact campaign card component |
| `src/components/BrandMark.tsx` | 43 | Logo/wordmark component |
| `src/lib/domain.ts` | 827 | Pure business logic: View Type math, Pool Type math, public visibility helpers, formatting |
| `src/lib/domain.test.ts` | 134 | `node:test` unit tests for pure domain helpers (6/6 passing) |
| `src/lib/firebase.ts` / `firebase-admin.ts` | 82 / 11 | Client/server Firebase SDK initialization |
| `src/lib/theme.ts` | 58 | Automatic OS/browser theme sync helper |
| `src/db/schema.ts` | 347 | Drizzle PostgreSQL schema (17 tables) |
| `src/db/index.ts` / `drizzle.config.ts` | 28 / 29 | Pool setup (`max: 10`) & Drizzle Kit config (`ssl: false`) |
| `src/db/seed.ts` | 680 | Database bootstrap & seed data logic |
| `src/middleware/auth.ts` | 198 | `upsertUserFromToken`, `requireAuth`, `optionalAuth`, `requireRole` |
| `src/server/helpers.ts` | 158 | `writeAuditLog`, `notifyUser`, `getUserLedgerBalance`, `parseId`, URL validation |

### 1.3 Routing Architecture

- **No routing library** (`react-router` is not installed).
- Public routes use custom History API helpers (`pathToPublicPage`, `publicPageToPath` in `src/components/PublicPages.tsx`) synchronized via `popstate` in `src/App.tsx:152–166`.
- All authenticated workspaces (Admin, Brand, Clipper) mount at a single URL: **`/app`**.
- Active tab (`adminTab`, `brandTab`, `clipperTab`) and selected detail entity IDs (campaign, brand, clipper, fraud submission) live **only in React component state** (`src/App.tsx:85–87`). Reloading the browser inside `/app` resets users back to `'overview'` (`CONFIRMED ISSUE`).

### 1.4 Build & Config Observations

- `vite.config.ts:22` uses `__dirname` inside an ESM package (`"type": "module"`), triggering a Vite configLoader warning during `npm run build` (`CONFIRMED ISSUE`).
- `package.json` `"start": "tsx server.ts"` runs TypeScript directly via `tsx` at runtime instead of compiling `server.ts` to JS (`POTENTIAL ISSUE` for cold-start/memory overhead in production).

---

## 2. Complete Route & Page Inventory

### 2.1 Public Website Routes (Verified HTTP `200` via `curl`)

| Path | `PublicPageKey` / Behavior | Auth Required | Status |
|---|---|---|---|
| `/` | `home` — Landing page | No | `WORKING` |
| `/campaigns` | `campaigns` — Published campaign catalog | No | `WORKING` |
| `/campaigns/:slug` | Deep-link to public campaign detail modal (also supports `?campaign=:slug`) | No | `WORKING` |
| `/brands` | `brands` — Brand value proposition | No | `WORKING` |
| `/clippers` | `clippers` — Clipper value proposition | No | `WORKING` |
| `/how-it-works` | `how-it-works` — Marketplace workflow | No | `WORKING` |
| `/about` | `about` — About TESRACT | No | `WORKING` |
| `/faqs` | `faqs` — Database-backed FAQ accordion | No | `WORKING` |
| `/login` | `login` — Generic Google Sign-In entry (`roleIntent = undefined`) | No | `WORKING` (edge case noted in §7) |
| `/register/brand` | `register-brand` — Brand Google Sign-In (`roleIntent = 'brand'`) | No | `WORKING` |
| `/register/clipper` | `register-clipper` — Clipper Google Sign-In (`roleIntent = 'clipper'`) | No | `WORKING` |
| `/get-started` | Role choice entry screen | No | `WORKING` |
| `/admin/login` (and `/admin` alias) | `admin-login` — Dedicated Admin Google Sign-In; non-admins stay on Access Denied screen (`App.tsx:113–124`) | No | `WORKING` |
| `/app` | Authenticated workspace shell (redirects/shows Onboarding if incomplete) | Yes | `WORKING` |

### 2.2 Brand Workspace Views (`/app`, `roleView === 'brand'`, 10 sidebar items)

| Tab Key | Label | Purpose | Status |
|---|---|---|---|
| `overview` | Overview | Brand metrics, active campaigns, recent submissions | `WORKING` |
| `create` | Create Campaign | New View Type / Pool Type campaign form + banner upload | `WORKING` |
| `campaigns` | Campaigns & Footage | Compact responsive cards, `BrandCampaignDetailModal`, `FootageVaultModal` | `INCOMPLETE` (missing direct draft edit & live change-request UI) |
| `submissions` | Submissions | Clips submitted to Brand campaigns | `WORKING` |
| `analytics` | Analytics | Brand campaign performance charts | `WORKING` |
| `budgets` | Budget Management | Budget utilization across campaigns | `WORKING` |
| `reports` | Reports | Summary reporting view | `WORKING` |
| `notifications` | Notifications | Shared `SharedWorkspaceViews` notification center | `WORKING` |
| `settings` | Settings | Shared profile/company settings | `WORKING` |
| `support` | Support | Shared ticket creation/reply queue | `WORKING` |

### 2.3 Clipper Workspace Views (`/app`, `roleView === 'clipper'`, 9 sidebar items)

| Tab Key | Label | Purpose | Status |
|---|---|---|---|
| `overview` | Overview | Clipper KPIs, joined campaigns, pending balance | `WORKING` |
| `campaigns` | Discover Campaigns | Published campaigns, join, footage download, submit clip | `WORKING` |
| `submissions` | Submissions (7d) | 7-day verification progress & submitted clip history | `WORKING` |
| `earnings` | Earnings | Verified earnings breakdown | `WORKING` |
| `wallet` | Wallet & Payouts | Dual INR/USD ledger balances, UPI/Bank withdrawal request | `WORKING` |
| `socials` | Social Accounts | Connect/delete Instagram, YouTube, TikTok, X accounts | `WORKING` |
| `notifications` | Notifications | Shared notifications | `WORKING` |
| `settings` | Settings | Profile & payout destination settings | `WORKING` |
| `support` | Support | Shared support ticket queue | `WORKING` |

### 2.4 Admin Workspace Views (`/app`, `roleView === 'admin'`, 6 groups / 20 items + 3 detail pages)

| Group | Tab Key | Label | Notes | Status |
|---|---|---|---|---|
| Overview | `overview` | Dashboard | 10 real-DB KPIs + compact recent activity | `WORKING` |
| Overview | `activity` | Platform Activity | Strictly Brand & Clipper registrations (`AdminSubViews.tsx`) | `WORKING` |
| Marketplace | `campaign-approvals` | Campaign Approvals | Pending approval, deletion requests, payment-type review | `WORKING` |
| Marketplace | `campaigns` | Campaign Management | All campaigns incl. archived filter + opens `AdminCampaignDetailPage` | `WORKING` |
| Marketplace | `brands` | Brand Management | Brand directory + opens `AdminBrandDetailPage` | `WORKING` |
| Marketplace | `clippers` | Clipper Management | Clipper directory + opens `AdminClipperDetailPage` | `WORKING` |
| Operations | `assets` | Footage & Assets | Grouped by campaign + inline metadata edit/delete (`AdminSubViews.tsx`) | `WORKING` |
| Operations | `submissions` | View Verification | Daily checkpoint recording, prev/current views, finalize/flag/reject | `WORKING` (`CONFIRMED ISSUE` on 7-day guard) |
| Operations | `fraud` | Fraud & Risk Review | `FraudReviewView.tsx` — investigation view & transactional decision | `WORKING` |
| Finance | `withdrawals` | Withdrawal Requests | Approve, Processing, Reject (refund), Confirm Paid (UTR) | `WORKING` (`CONFIRMED ISSUE` missing `withdrawal_paid` ledger row) |
| Finance | `pool-payouts` | Pool Payouts | Preview & atomic distribution for Pool Type campaigns | `WORKING` |
| Finance | `payments` | Payment Records | Confirmed UTR payout receipts (`payment_records`) | `WORKING` |
| Finance | `ledger` | Financial Ledger | Immutable-style wallet transaction history (`AdminSubViews.tsx`) | `WORKING` |
| Public Website | `public-website` | Public Website | `AdminPublicWebsiteView.tsx` — real site preview, publish/unpublish/feature | `WORKING` |
| Platform | `reports` | Reports & Analytics | Marketplace analytics charts | `WORKING` |
| Platform | `audit-logs` | Audit Logs | Action history table (`AdminSubViews.tsx`) | `WORKING` |
| Platform | `support` | Support Queue | Admin view/reply to user tickets | `WORKING` |
| Platform | `faqs` | FAQs CMS | CRUD for published/unpublished public FAQs | `WORKING` |
| Platform | `admins` | Access & Roles | Admin list / role visibility | `WORKING` |
| Platform | `platform-settings` | Platform Settings | FX rate, verification days, min withdrawals, reg toggles, announcement | `INCOMPLETE` (announcement not displayed publicly) |

**Dedicated Full-Page Admin Detail Views (rendered within `AdminWorkspace` state):**
- `src/components/AdminCampaignDetailPage.tsx` (1,347 lines)
- `src/components/AdminBrandDetailPage.tsx` (313 lines)
- `src/components/AdminClipperDetailPage.tsx` (333 lines)

**Unlinked / Orphaned Component on Disk:**
- `src/components/AdminCampaignDetailModal.tsx` (395 lines) — zero imports anywhere in `src/`. Safe candidate for removal in a future cleanup task (`CONFIRMED ISSUE`).

**Admin Workspace Switcher (`src/App.tsx:379–398`):**
- Only rendered when `profile.role === 'admin'`. Allows Admin to toggle `roleView` between `admin`, `brand`, and `clipper`. Enforced on backend because admin role is accepted on `/api/brand/*` and `/api/clipper/*` endpoints.

---

## 3. Public Website Audit

- **Database-driven vs Static Content:**
  - **Database-driven (`WORKING`):** Campaigns (`/api/public/campaigns`, `/api/public/campaigns/:slug`), FAQs (`/api/public/faqs`), uploaded banner images (`/api/public/banners/:filename`). Verified live: 2 published campaigns (0 non-published leaked), 7 published FAQs.
  - **Static JSX in `PublicPages.tsx` (`WORKING`):** Homepage hero/copy, Brands page, Clippers page, How It Works, About.
  - **Unused live stats endpoint (`CONFIRMED ISSUE`):** `GET /api/public/stats` (`server.ts:346`) returns live DB counts (`liveCampaigns`, `registeredClippers`, `activeBrands`, `verifiedViews`, `openPoolInr`, `openPoolUsd`, `usdToInrRate`, `verificationWindowDays`, `announcement`), but `PublicPages.tsx` never calls it.
  - **Announcement banner (`INCOMPLETE`):** `platform_settings.platform_announcement` is editable in Admin Settings and seeded with text, returned by `/api/public/stats` and `/api/auth/me`, but **never rendered** on the public website or workspace header.
- **Public Campaign Deep-Links (`WORKING`):** `/campaigns/:slug` and `/campaigns?campaign=:slug` automatically open the campaign detail modal without requiring login.
- **Public Campaign Isolation (`WORKING`):** Verified live via `curl`: `GET /api/public/campaigns` returned 2 published campaigns and 0 non-published leaked campaigns.

---

## 4. Brand Workspace Audit

- **Campaign Creation (`WORKING`):** Supports both View Type (`view_pay`) and Pool Type (`pool` with proportional or rank-based tiers), currency (`INR`/`USD`), allowed platforms, dates, rules, prohibited content, and banner upload (`/api/brand/banners/upload`).
- **Campaign Cards & Detail Modal (`WORKING`):** Compact cards (`CampaignCard.tsx`) with `BrandCampaignDetailModal.tsx` showing full brief, rules, payment configuration, budget, and actions.
- **Footage Vault (`WORKING` with storage risk):** `FootageVaultModal.tsx` supports uploading files (up to 50MB) or adding external links (Google Drive, etc.), and deleting assets. See §11 for upload filter and ephemeral storage defects.
- **Missing Brand Edit & Change-Request UI (`INCOMPLETE` / `CONFIRMED ISSUE`):**
  - `PATCH /api/brand/campaigns/:id` (`server.ts:1691`) is implemented for editing draft/pending/rejected campaigns, but **no component calls it**.
  - `POST /api/brand/campaigns/:id/change-requests` (`server.ts:3362`) is implemented so Brands can request changes to live/approved campaigns (matching Admin's decision UI in `AdminCampaignDetailPage.tsx:351`), but **no Brand UI calls it**.
- **Brand Asset Status Guard Gap (`POTENTIAL ISSUE`):** Brands can upload or delete assets via `POST /api/brand/campaigns/:id/assets/upload` (`server.ts:1990`) and `DELETE /api/brand/campaigns/:id/assets/:assetId` (`server.ts:2058`) regardless of campaign status (`published`, `completed`, `archived`), even though campaign metadata edits are blocked on live campaigns.

---

## 5. Clipper Workspace Audit

- **Discovery & Joining (`WORKING`):** Clippers browse published campaigns, view materials, join (`POST /api/campaigns/:id/join`), and download assets (`GET /api/campaigns/:id/assets/:assetId/download`).
- **Pending Campaign Redirect (`WORKING`):** Unauthenticated users clicking Join on a public campaign save `tesract_pending_campaign_id` in `sessionStorage` (`src/App.tsx:51–76`), register/sign in as Clipper, and land on the Discover Campaigns tab. Brand/Admin accounts clear it automatically.
- **Clip Submission (`WORKING` with URL normalization gap):** Requires joined status, allowed platform, published non-expired campaign, remaining budget > 0. Duplicate check uses exact string match on `videoUrl` (`server.ts:1305–1313`) — see §12.
- **Wallet & Withdrawals (`WORKING`):** Strictly separates INR and USD balances; enforces minimum withdrawal from `platform_settings`; uses transactional `FOR UPDATE` row lock before creating `withdrawal_hold`.
- **Social Accounts (`WORKING`):** Add/list/delete linked social profiles (`social_accounts`).

---

## 6. Admin Workspace Deep Audit (All 12 Areas)

| # | Area | Implementation Status | Grounded Findings |
|---|---|---|---|
| 1 | **Overview** | `WORKING` | `GET /api/admin/overview` (`server.ts:2148`) computes 10 real-DB metrics: Total Brands, Clippers, Campaigns, Published, Pending Approvals, Active, Pending Submissions, Pending View Verification, Flagged Submissions, Pending Withdrawals, plus compact recent activity. |
| 2 | **Platform Activity** | `WORKING` | `GET /api/admin/activity` (`server.ts:2301`) + `PlatformActivityView` (`AdminSubViews.tsx`) display strictly Brand and Clipper registrations. |
| 3 | **Campaign Approvals** | `WORKING` (`CONFIRMED ISSUE` policy mismatch) | Supports approve/publish/pause/reject (mandatory ≥3 char reason)/archive, deletion request accept/reject, and payment-type confirmation. **Issue:** `POST /api/admin/campaigns/:id/decision` (`server.ts:3573`) permits jumping directly from `draft`, `pending_approval`, or `rejected` to `published`, bypassing the stricter guard in Public Website Visibility API (`server.ts:5484`). |
| 4 | **Campaign Management** | `WORKING` | Dedicated `AdminCampaignDetailPage.tsx` handles full inspection, status decisions, change-request review (`POST /api/admin/change-requests/:requestId/decision`), footage vault CRUD, and payment-type resolution. Safe archival preserves historical submissions/ledger rows. |
| 5 | **Brand Management** | `WORKING` | Directory + dedicated `AdminBrandDetailPage.tsx` (`GET /api/admin/brands/:id`). Suspend/activate via `PATCH /api/admin/users/:id`. |
| 6 | **Clipper Management** | `WORKING` | Directory + dedicated `AdminClipperDetailPage.tsx` (`GET /api/admin/clippers/:id`) with submissions, social accounts, wallet balances, and withdrawal history. |
| 7 | **Footage & Assets** | `WORKING` (`CONFIRMED ISSUE` storage) | `AdminAssetsView` groups assets by campaign with inline metadata edit (`PATCH /api/admin/campaigns/:id/assets/:assetId`) and delete. Relies on ephemeral local disk for uploaded files. |
| 8 | **View Verification** | `WORKING` (`CONFIRMED ISSUE` 7d check) | Daily snapshots (`POST /api/admin/submissions/:id/snapshots`) record views, delta, proof URL, suspicious flag, and verifier notes. Displays previous & current views. **Issue:** `finalize` (`server.ts:4823, 4862`) does **not** enforce that 7 snapshots exist before finalizing and hard-codes `verificationDay: 7`. |
| 9 | **Fraud & Risk Review** | `WORKING` | `FraudReviewView.tsx` calls `GET /api/admin/submissions/:id/investigation` (`server.ts:4326`), returning **real snapshot-computed anomaly metrics only** (`detectedAt`, `dayNumber`, `previousViews`, `newViews`, `viewIncrease`, `growthRatePercent`, `intervalHours`, `flagSource`). Confirmed: **no fabricated/fake risk score exists** in backend or frontend. Transactional decisions handled via `POST /api/admin/submissions/:id/fraud-decision` (`server.ts:4519`). |
| 10 | **Finance & Payouts** | `WORKING` (`CONFIRMED ISSUE` ledger label) | Withdrawals (`approve`, `processing`, `reject` w/ atomic refund, `confirm_paid` w/ UTR), Pool Payouts (preview + atomic distribute), Payment Records (`payment_records`), Ledger (`wallet_transactions`), manual wallet adjust (`POST /api/admin/wallet/adjust`). **Issue:** `confirm_paid` does not emit a `withdrawal_paid` ledger entry (see §13). |
| 11 | **Audit Logs** | `WORKING` (`POTENTIAL ISSUE` scale) | `GET /api/admin/audit-logs` (`server.ts:5200`) returns audit records; `writeAuditLog` logs actor, action, entityType, entityId, metadata. No server-side pagination; insert errors swallowed via `console.error` (`src/server/helpers.ts`). |
| 12 | **Public Website Management** | `WORKING` | `AdminPublicWebsiteView.tsx` calls `GET /api/admin/public-website` (`server.ts:5278`) and `PATCH /api/admin/public-website/campaigns/:id/visibility` (`server.ts:5455`). Opens actual public URLs, previews `/` and `/campaigns` in iframes, controls publish/unpublish/feature with strict approval & `paymentTypeNeedsReview` guards. Unpublishing preserves all history. |

**Duplication / Cleanup Notes:**
- `src/components/AdminCampaignDetailModal.tsx` is orphaned on disk (unused).
- `POST /api/admin/submissions/:id/flag` and `POST /api/admin/submissions/:id/reject` are used from View Verification while `POST /api/admin/submissions/:id/fraud-decision` is used from Fraud & Risk Review — functionally distinct stages, though keeping status transition rules unified in a helper would prevent drift.

---

## 7. Authentication & Role Management Audit

### 7.1 Architecture (`WORKING`)
- **Identity Provider:** Firebase Google Sign-In (`signInWithPopup`).
- **Server Verification:** Every protected route executes `requireAuth` (`src/middleware/auth.ts:124–155`), verifying the Firebase ID token via `adminAuth.verifyIdToken(token)` and upserting/reading the authoritative PostgreSQL `users` row.
- **Suspended Users:** Blocked at middleware level with `403` (`src/middleware/auth.ts:145–148`).
- **Admin Elevation:** `DEFAULT_ADMIN_EMAILS = ['spydybat@gmail.com']` merged with comma-separated `process.env.ADMIN_EMAILS` (`src/middleware/auth.ts:16–25`), requiring `decoded.email_verified === true` (`src/middleware/auth.ts:33`).
- **Dedicated Admin Login:** `/admin/login` (`App.tsx:113–124`) does not redirect non-admin users into Onboarding or `/app`; they remain on an explicit Access Denied screen.
- **Role Locking:** Once `onboardingComplete === true`, `POST /api/auth/select-role` returns `403` (`server.ts:722–725`), and `AuthContext.tsx:157` never overrides the saved DB role.

### 7.2 Specific Investigation: Could a Clipper Ever Be Asked to Select Brand Again?

**Short answer:** **Not after onboarding completes — YES only in a narrow first-time edge case (`POTENTIAL ISSUE`).**

Exact trace through the code:
1. **First-time DB insert (`src/middleware/auth.ts:95–106`):** Any new non-admin user is inserted with `role: 'clipper', onboardingComplete: false`.
2. **Registration via `/register/clipper` or `/register/brand` (`AuthContext.tsx:197–215`):** `loginWithGoogle(roleIntent)` sets `pendingRoleIntentRef` synchronously **before** `signInWithPopup`. When `onAuthStateChanged` fires, `refreshProfile` (`AuthContext.tsx:159–169`) immediately calls `selectRole(chosenRole)`, which sets `onboardingComplete = true` in PostgreSQL.
3. **Edge case where `OnboardingScreen` (showing both Brand & Clipper choices) appears:**
   - Signing in via **`/login`** (where `roleIntent` is `undefined`), OR
   - If the `selectRole` API call fails transiently (e.g., network drop, or Admin temporarily paused Clipper registration in `platform_settings`).
   - In either case, `profile.onboardingComplete` remains `false`, so `App.tsx:188–193` renders `<OnboardingScreen />` offering **both** Brand and Clipper choices — even though the database row holds the temporary default `role: 'clipper'`.
4. **Returning users:** Once `onboardingComplete === true`, a Clipper is **never** shown role selection again, and cannot switch to Brand.

### 7.3 Auth Issues Noted
- `CONFIRMED ISSUE`: `POST /api/auth/onboard` (`server.ts:775`) is unused by the frontend (`AuthContext.tsx` exclusively calls `/api/auth/select-role`).
- `POTENTIAL ISSUE`: `DEFAULT_ADMIN_EMAILS` is hardcoded in `src/middleware/auth.ts:16` rather than purely environment-configured.
- `POTENTIAL ISSUE`: `optionalAuth` (`src/middleware/auth.ts:157–180`) calls `upsertUserFromToken(decoded)` on public `GET` routes if a Bearer token is present, which can trigger a database `INSERT`/`UPDATE` on a read request.

---

## 8. Backend API Inventory (All 79 Endpoints)

Status column reflects code inspection (auth-guard `401` runtime check passed on 17 tested protected routes; full authenticated write flows marked `NOT TESTED` in §20).

### 8.1 Public & Upload Routes (7)

| Method | Path | Line | Auth / Role | Purpose | Status / Issues |
|---|---|---|---|---|---|
| GET | `/api/health` | 340 | None | Health check | `WORKING` (200 verified) |
| GET | `/api/public/stats` | 346 | None | Aggregate live stats + announcement | `CONFIRMED ISSUE`: Unused by frontend |
| GET | `/api/public/faqs` | 398 | None | Published FAQs | `WORKING` (200 verified, 7 rows) |
| GET | `/api/public/campaigns` | 412 | `optionalAuth` | Published campaigns list | `WORKING` (200 verified, 0 leaked) |
| GET | `/api/public/campaigns/:slug` | 541 | `optionalAuth` | Single public campaign detail | `WORKING` |
| GET | `/api/public/banners/:filename` | 641 | None | Serves banner from `storage/banners` | `CONFIRMED ISSUE`: Ephemeral disk |
| POST | `/api/brand/banners/upload` | 654 | `brand`, `admin` | Uploads PNG/JPG/WebP banner (≤10MB) | `CONFIRMED ISSUE`: Ephemeral disk |

### 8.2 Auth, Profile & Social Routes (7)

| Method | Path | Line | Auth / Role | Purpose | Status / Issues |
|---|---|---|---|---|---|
| GET | `/api/auth/me` | 682 | `requireAuth` | Profile, unread count, settings, calls `ensureSeeded()` | `WORKING` |
| POST | `/api/auth/select-role` | 708 | `requireAuth` | First-time Brand/Clipper lock-in | `WORKING` (403 once completed) |
| POST | `/api/auth/onboard` | 775 | `requireAuth` | Legacy onboarding endpoint | `CONFIRMED ISSUE`: Unused by frontend |
| PATCH | `/api/profile` | 854 | `requireAuth` | Update user profile & payout details | `WORKING` |
| GET | `/api/social-accounts` | 887 | `requireAuth` | List user's social accounts | `WORKING` |
| POST | `/api/social-accounts` | 900 | `requireAuth` | Add social account | `WORKING` |
| DELETE | `/api/social-accounts/:id` | 927 | `requireAuth` | Delete owned social account | `WORKING` |

### 8.3 Shared Campaign & Clipper Routes (7)

| Method | Path | Line | Auth / Role | Purpose | Status / Issues |
|---|---|---|---|---|---|
| POST | `/api/campaigns/:id/join` | 950 | `clipper` | Join published campaign | `WORKING` |
| GET | `/api/campaigns/:id/assets/:assetId/download` | 1010 | `requireAuth` | Authorized file download + increment count | `CONFIRMED ISSUE`: Fails if ephemeral disk cleared |
| GET | `/api/clipper/overview` | 1084 | `clipper`, `admin` | Clipper dashboard metrics | `WORKING` |
| GET | `/api/clipper/submissions` | 1163 | `clipper`, `admin` | Clipper's clip submissions + snapshots | `WORKING` |
| POST | `/api/clipper/submissions` | 1230 | `clipper`, `admin` | Submit clip URL | `POTENTIAL ISSUE`: Exact URL duplicate check only |
| GET | `/api/clipper/wallet` | 1356 | `clipper`, `admin` | Dual-currency balances, txns, withdrawals | `WORKING` |
| POST | `/api/clipper/withdrawals` | 1390 | `clipper`, `admin` | Atomic withdrawal hold (`FOR UPDATE`) | `WORKING` |

### 8.4 Brand Routes (12 — incl. change-requests at line 3362)

| Method | Path | Line | Auth / Role | Purpose | Status / Issues |
|---|---|---|---|---|---|
| GET | `/api/brand/overview` | 1502 | `brand`, `admin` | Brand KPIs & overview | `WORKING` |
| GET | `/api/brand/campaigns` | 1558 | `brand`, `admin` | List Brand's campaigns | `WORKING` |
| POST | `/api/brand/campaigns` | 1608 | `brand`, `admin` | Create draft campaign | `WORKING` |
| PATCH | `/api/brand/campaigns/:id` | 1691 | `brand`, `admin` | Edit draft/pending/rejected campaign | `CONFIRMED ISSUE`: Unused by Brand UI |
| POST | `/api/brand/campaigns/:id/submit` | 1802 | `brand`, `admin` | Submit draft for Admin approval | `WORKING` |
| POST | `/api/brand/campaigns/:id/request-delete` | 1842 | `brand`, `admin` | Request deletion of campaign | `WORKING` |
| POST | `/api/brand/campaigns/:id/cancel-delete` | 1906 | `brand`, `admin` | Cancel pending deletion request | `WORKING` |
| POST | `/api/brand/campaigns/:id/assets/link` | 1947 | `brand`, `admin` | Attach external footage link | `POTENTIAL ISSUE`: No campaign status check |
| POST | `/api/brand/campaigns/:id/assets/upload` | 1990 | `brand`, `admin` | Upload footage file (≤50MB) | `CONFIRMED ISSUE`: Filter bug, pre-auth disk write, no DB-error unlink, ephemeral disk |
| DELETE | `/api/brand/campaigns/:id/assets/:assetId` | 2058 | `brand`, `admin` | Delete asset + disk file | `POTENTIAL ISSUE`: No campaign status check |
| GET | `/api/brand/submissions` | 2105 | `brand`, `admin` | View clips submitted to Brand's campaigns | `WORKING` |
| POST | `/api/brand/campaigns/:id/change-requests` | 3362 | `brand`, `admin` | Submit live campaign change request | `CONFIRMED ISSUE`: Unused by Brand UI |

### 8.5 Admin Routes (40)

| Method | Path | Line | Purpose | Status / Issues |
|---|---|---|---|---|
| GET | `/api/admin/overview` | 2148 | 10 platform KPIs + activity | `WORKING` |
| GET | `/api/admin/activity` | 2301 | Brand/Clipper signup feed | `WORKING` |
| GET | `/api/admin/assets` | 2347 | All campaign assets | `WORKING` |
| PATCH | `/api/admin/campaigns/:id/assets/:assetId` | 2383 | Edit asset metadata | `WORKING` |
| GET | `/api/admin/ledger` | 2440 | Full wallet transaction ledger | `WORKING` (no server pagination) |
| GET | `/api/admin/users` | 2494 | Brands/Clippers/Admins list | `WORKING` (no server pagination) |
| GET | `/api/admin/brands/:id` | 2703 | Brand full detail | `WORKING` |
| GET | `/api/admin/clippers/:id` | 2899 | Clipper full detail | `WORKING` |
| PATCH | `/api/admin/users/:id` | 3024 | Suspend/activate/role edit | `WORKING` |
| GET | `/api/admin/campaigns` | 3071 | All campaigns list | `WORKING` (no server pagination) |
| GET | `/api/admin/campaigns/:id` | 3126 | Full campaign review data | `WORKING` |
| PATCH | `/api/admin/campaigns/:id` | 3270 | Direct Admin edit of campaign | `WORKING` |
| POST | `/api/admin/change-requests/:requestId/decision` | 3447 | Approve/reject Brand change request | `WORKING` |
| POST | `/api/admin/campaigns/:id/decision` | 3573 | Change campaign status / feature | `CONFIRMED ISSUE`: Can jump straight to `published` |
| POST | `/api/admin/campaigns/:id/reject-delete` | 3644 | Reject Brand delete request | `WORKING` |
| DELETE | `/api/admin/campaigns/:id` | 3689 | Delete campaign | `WORKING` |
| POST | `/api/admin/campaigns/:id/confirm-payment-type` | 3809 | Resolve `paymentTypeNeedsReview` | `WORKING` |
| GET | `/api/admin/campaigns/:id/pool-preview` | 3915 | Read-only pool payout calculation | `WORKING` |
| POST | `/api/admin/campaigns/:id/distribute-pool` | 3983 | Atomic pool payout + close campaign | `WORKING` |
| GET | `/api/admin/applications` | 4137 | All campaign joins | `WORKING` |
| GET | `/api/admin/submissions` | 4160 | All submissions queue | `WORKING` |
| POST | `/api/admin/submissions/:id/snapshots` | 4237 | Record daily verification snapshot | `WORKING` |
| GET | `/api/admin/submissions/:id/investigation` | 4326 | Fraud evidence + real anomaly math | `WORKING` |
| POST | `/api/admin/submissions/:id/fraud-decision` | 4519 | Clear/reject/hold flagged submission | `WORKING` |
| POST | `/api/admin/submissions/:id/flag` | 4643 | Flag submission from verification queue | `WORKING` |
| POST | `/api/admin/submissions/:id/reject` | 4716 | Reject submission | `WORKING` |
| POST | `/api/admin/submissions/:id/finalize` | 4777 | Atomic finalize views + View Type credit | `CONFIRMED ISSUE`: No 7-snapshot minimum guard |
| POST | `/api/admin/wallet/adjust` | 4941 | Manual signed wallet adjustment | `WORKING` |
| GET | `/api/admin/withdrawals` | 5012 | All withdrawal requests | `WORKING` |
| POST | `/api/admin/withdrawals/:id/action` | 5040 | Approve/processing/reject/confirm_paid | `CONFIRMED ISSUE`: Missing `withdrawal_paid` ledger entry |
| GET | `/api/admin/payments` | 5181 | Payment UTR records | `WORKING` |
| GET | `/api/admin/audit-logs` | 5200 | Audit log entries | `POTENTIAL ISSUE`: No server pagination |
| GET | `/api/admin/settings` | 5209 | Load `platform_settings` | `WORKING` |
| PATCH | `/api/admin/settings` | 5218 | Update `platform_settings` | `WORKING` |
| GET | `/api/admin/public-website` | 5278 | Public website overview & visibility | `WORKING` |
| PATCH | `/api/admin/public-website/campaigns/:id/visibility` | 5455 | Strict publish/unpublish/feature | `WORKING` |
| GET | `/api/admin/faqs` | 5584 | All FAQs | `WORKING` |
| POST | `/api/admin/faqs` | 5594 | Create FAQ | `WORKING` |
| PATCH | `/api/admin/faqs/:id` | 5624 | Edit FAQ | `WORKING` |
| DELETE | `/api/admin/faqs/:id` | 5663 | Delete FAQ | `WORKING` |

*(Count note: 79 total routes = 7 public/upload + 7 auth/profile/social + 7 shared/clipper + 12 brand + 40 admin + 6 notifications/support. Total 79 verified via `grep`.)*

### 8.6 Notifications & Support Routes (6)

| Method | Path | Line | Auth | Purpose | Status |
|---|---|---|---|---|---|
| GET | `/api/notifications` | 5690 | `requireAuth` | Current user's notifications | `WORKING` |
| POST | `/api/notifications/:id/read` | 5704 | `requireAuth` | Mark one read | `WORKING` |
| POST | `/api/notifications/read-all` | 5721 | `requireAuth` | Mark all read | `WORKING` |
| GET | `/api/support/tickets` | 5733 | `requireAuth` | Own tickets (or all for Admin) | `WORKING` |
| POST | `/api/support/tickets` | 5777 | `requireAuth` | Create support ticket | `WORKING` |
| POST | `/api/support/tickets/:id/messages` | 5816 | `requireAuth` | Reply to ticket | `WORKING` |

---

## 9. Database Schema & Relationships (`src/db/schema.ts`)

**17 PostgreSQL tables** managed via Drizzle ORM (`src/db/drizzle.config.ts`, `ssl: false`).

| # | Table | Primary Purpose | Key Foreign Keys | Unique Constraints | Key Status / Enum Text Values |
|---|---|---|---|---|---|
| 1 | `users` | Accounts (Admin, Brand, Clipper), payout details | — | `uid`, `email` (`users_email_unique`) | `role`: `admin\|brand\|clipper`; `status`: `active\|suspended` |
| 2 | `social_accounts` | Connected social handles | `user_id → users(id)` CASCADE | None | `platform`: `instagram\|youtube\|tiktok\|x` |
| 3 | `campaigns` | View Type & Pool Type campaigns | `brand_id → users(id)` CASCADE; `pool_distributed_by_id → users(id)` SET NULL | `slug` | `status`: `draft\|pending_approval\|approved\|published\|paused\|completed\|rejected` (code also writes `archived` + `archivedAt`) |
| 4 | `campaign_change_requests` | Live campaign edit requests | `campaign_id → campaigns(id)` CASCADE; `requested_by_id`, `reviewed_by_id → users(id)` SET NULL | None | `status`: `pending\|approved\|rejected` |
| 5 | `campaign_assets` | Uploaded footage & external links | `campaign_id → campaigns(id)` CASCADE | None | `asset_type`: `upload\|external_link`; `asset_category`: `reference\|source_footage` |
| 6 | `campaign_applications` | Clipper joins | `campaign_id → campaigns(id)` CASCADE; `clipper_id → users(id)` CASCADE | `(campaign_id, clipper_id)` | `status`: `joined\|removed` |
| 7 | `submissions` | Clip URLs, views, earnings | `campaign_id` CASCADE; `clipper_id` CASCADE; `social_account_id` SET NULL; `finalized_by_id` SET NULL | `(campaign_id, video_url)` | `status`: `submitted\|in_verification\|flagged\|rejected\|verified\|paid` |
| 8 | `verification_snapshots` | Daily view checkpoints (1..7) | `submission_id → submissions(id)` CASCADE; `recorded_by_id → users(id)` SET NULL | None | `suspicious_flag`: boolean |
| 9 | `withdrawal_requests` | Clipper payout requests | `user_id → users(id)` CASCADE; `reviewed_by_id → users(id)` SET NULL | None | `status`: `pending\|approved\|processing\|paid\|rejected` |
| 10 | `wallet_transactions` | Signed financial ledger | `user_id` CASCADE; `submission_id` SET NULL; `withdrawal_id` SET NULL; `created_by_id` SET NULL | None | `tx_type`: `earning_credit\|withdrawal_hold\|withdrawal_paid\|withdrawal_refund\|admin_adjustment` |
| 11 | `payment_records` | Confirmed UTR payout receipts | `withdrawal_id → withdrawal_requests(id)` CASCADE; `user_id` CASCADE; `confirmed_by_id` SET NULL | `withdrawal_id` | — |
| 12 | `notifications` | In-app alerts | `user_id → users(id)` CASCADE | None | `category`: `campaign\|submission\|wallet\|support\|system` |
| 13 | `support_tickets` | Help desk threads | `user_id → users(id)` CASCADE | None | `status`: `open\|in_progress\|resolved\|closed` |
| 14 | `ticket_messages` | Messages inside tickets | `ticket_id → support_tickets(id)` CASCADE; `sender_id → users(id)` CASCADE | None | — |
| 15 | `audit_logs` | Action log | `actor_id → users(id)` SET NULL | None | — |
| 16 | `platform_settings` | Singleton config row | — | `key` (`default`) | — |
| 17 | `faqs` | Public FAQ CMS items | — | None | `published`: boolean |

### Schema Integrity & Indexing Risks (`POTENTIAL ISSUE`)
- **Missing secondary indexes:** No explicit indexes on `wallet_transactions(user_id, currency)`, `submissions(campaign_id, status)`, `submissions(clipper_id)`, `audit_logs(entity_type, entity_id)`, `audit_logs(created_at)`, `campaigns(status, featured)`, `verification_snapshots(submission_id, day_number)`.
- **Missing unique partial index on `wallet_transactions`:** No DB-level unique constraint preventing two `earning_credit` rows for the same `submission_id` (currently guarded inside `db.transaction` via `SELECT ... FOR UPDATE`).
- **Schema comment drift (`src/db/schema.ts:95`):** Comment lists 7 statuses and omits `'archived'`, even though `server.ts:3580` writes `status: 'archived'` alongside `archivedAt`.
- **No `CHECK` constraints:** Status enums and non-negative numeric amounts are enforced by Zod/application logic only, not PostgreSQL constraints.
- **No TLS in `drizzle.config.ts:26` (`ssl: false`) or `src/db/index.ts`:** Acceptable over private VPC/Cloud SQL Auth Proxy, risky over untrusted networks.
- **Live DB constraint verification:** `NOT TESTED` (audit did not run raw SQL against Cloud SQL `information_schema`).

---

## 10. Campaign Workflow Audit

- **Creation (`draft`) → Submission (`pending_approval`) → Admin Review (`approved`/`published`/`paused`/`rejected`/`archived`):** `WORKING`.
- **Safe Archival:** Sets `status = 'archived'`, `archivedAt = new Date()`, `featured = false` without cascading deletes to submissions or financial records (`WORKING`).
- **Inconsistency (`CONFIRMED ISSUE`):**
  - `PATCH /api/admin/public-website/campaigns/:id/visibility` strictly rejects publishing unless status is in `approved | paused | completed` AND `paymentTypeNeedsReview === false`.
  - `POST /api/admin/campaigns/:id/decision` permits transitioning straight from `draft`, `pending_approval`, or `rejected` to `published`, and does **not** check `paymentTypeNeedsReview`.
- **Change Requests:** Admin review works (`AdminCampaignDetailPage.tsx` + `server.ts:3447`), Brand submission UI is missing (`INCOMPLETE`).
- **Payment Type Safety:** `paymentTypeNeedsReview` flag blocks finalization, pool distribution, and public-website publishing until Admin resolves via `confirm-payment-type` (`server.ts:3809`).

---

## 11. Footage & Asset Workflow Audit

- **Storage directories:** `process.cwd()/storage/footage` and `process.cwd()/storage/banners` (`server.ts:64–69`). Both directories are **currently empty (0 files on disk)**.
- **`CONFIRMED ISSUE` — Ephemeral Local Disk Storage:** Uploaded videos and banners live on the container filesystem. Container restarts, scaling, or redeployments permanently lose uploaded assets. Should be migrated to Cloud Storage (GCS) / S3 with signed URLs.
- **`CONFIRMED ISSUE` — Weak Footage File Filter (`server.ts:143`):**
  - Code: `if (!ALLOWED_EXTS.has(ext) && !ALLOWED_MIMES.has(file.mimetype))`
  - Uses `&&` instead of `||`, and `ALLOWED_MIMES` includes `'application/octet-stream'` (`server.ts:128`).
  - A file with a disallowed extension and `application/octet-stream` MIME bypasses the filter (saved with `.bin` extension; partially mitigated on download via `res.download`, but still unsafe).
- **`CONFIRMED ISSUE` — Multer Writes Before Auth/Ownership Check & Leaks on DB Error (`server.ts:1995–2054`):**
  - `upload.single('file')` writes the file to disk before validating campaign existence or ownership. It unlinks on 404/403, but the `catch` block (`server.ts:2052–2054`) does **not** unlink the file if `db.insert` throws.
- **`POTENTIAL ISSUE` — No Campaign Status Guard:** Brands can upload/delete assets on `published`, `completed`, or `archived` campaigns.
- **Banner Upload (`server.ts:97–104`):** Correctly uses `||` (`!BANNER_EXTS.has(ext) || !BANNER_MIMES.has(file.mimetype)`) and strict UUID filename regex (`BANNER_FILENAME_RE`), plus `X-Content-Type-Options: nosniff`.

---

## 12. View Verification & Fraud Workflow Audit

- **Snapshot Recording (`POST /api/admin/submissions/:id/snapshots`, `server.ts:4237`):** Supports recording daily view checkpoints (`dayNumber`, `recordedViews`, `deltaViews`, `proofUrl`, `verifierNote`, `suspiciousFlag`).
- **Seven-Day Verification Enforcement (`CONFIRMED ISSUE`):**
  - `POST /api/admin/submissions/:id/finalize` (`server.ts:4777–4897`) does **not** verify that 7 daily snapshots have been recorded (or that `verificationWindowDays` elapsed). It unconditionally writes `verificationDay: 7` on lines `4823` and `4862`.
- **Fraud Investigation (`WORKING`):**
  - `GET /api/admin/submissions/:id/investigation` (`server.ts:4326–4516`) joins submission, campaign, creator, social account, all snapshots with recorder details, creator stats, related submissions in the same campaign, and audit log decision history.
  - Computes real anomaly metrics purely from consecutive saved snapshots (returns `null` when unavailable — never fabricates a score).
- **Duplicate Video URL Bypass (`POTENTIAL ISSUE`):**
  - `POST /api/clipper/submissions` (`server.ts:1305–1313`) and `uniqueIndex('submissions_campaign_url_unique_idx')` compare exact `videoUrl` strings without canonicalizing URLs (e.g., `?si=...` tracking params, `youtu.be/` vs `youtube.com/watch?v=`, trailing slashes).

---

## 13. Payment & Financial Logic Audit

| Area | Status | Findings |
|---|---|---|
| View Type Calculation | `WORKING` | `calculateViewTypeEarnings` uses `(views / viewRateUnit) * rewardRate`; enforces `minViewsThreshold`, `maxPayoutPerClip`, and `remainingBudget` cap inside `FOR UPDATE` transaction (`server.ts:4792–4897`). |
| Pool Type Calculation | `WORKING` | Completely decoupled from `cpmRate` (forced to `'0.00'`). Supports `proportional` and `rank_based` with `poolIndividualCap` and `poolMinViewsPerClipper`. Checks duplicate credits, marks submissions `paid`, marks campaign `completed` and `poolDistributionStatus = 'distributed'` (`server.ts:3991–4095`). |
| Withdrawal Holds & Refunds | `WORKING` | Atomic `FOR UPDATE` lock checks balance before inserting negative `withdrawal_hold`; `reject` inserts positive `withdrawal_refund` (`server.ts:5066–5093`). |
| Duplicate UTR Protection | `WORKING` | `payment_records.withdrawal_id` has a DB-level `UNIQUE` constraint (`src/db/schema.ts:261`). |
| Currency Isolation | `WORKING` | INR and USD balances live in separate ledger sums (`wallet_transactions.currency`). `usdToInrRate` is used strictly for display conversion. |
| `withdrawal_paid` Ledger Row | `CONFIRMED ISSUE` | When Admin confirms payment (`confirm_paid`, `server.ts:5095–5123`), `withdrawal_requests.status` becomes `'paid'` and `payment_records` is inserted, **but no `withdrawal_paid` ledger row is recorded**. Balance math stays correct (already debited by `withdrawal_hold`), yet `TX_TYPE_LABELS` (`AdminSubViews.tsx:47`) defines `withdrawal_paid`, creating an audit-trail inconsistency. |
| 7-Day Window Enforcement | `CONFIRMED ISSUE` | See §12 — `finalize` skips checking snapshot count / window days. |
| Transaction Safety | `WORKING` | All balance-changing paths (`finalize`, `distribute-pool`, `withdrawals`, `withdrawal action`) run inside `db.transaction` with `FOR UPDATE`. |

---

## 14. Security Audit

### Confirmed Issues
1. **`CONFIRMED ISSUE` — Footage `upload.fileFilter` Logic Bug (`server.ts:143`):** Uses `&&` instead of `||` and whitelists `'application/octet-stream'`.
2. **`CONFIRMED ISSUE` — Pre-Auth Disk Write & Missing Error Cleanup (`server.ts:1995–2054`):** Footage written before campaign existence/ownership check; DB error catch block skips `unlinkSync`.

### Potential Risks
3. **`POTENTIAL ISSUE` — Hardcoded Default Admin Email (`src/middleware/auth.ts:16`):** `DEFAULT_ADMIN_EMAILS = ['spydybat@gmail.com']` (protected by `email_verified === true`, still cleaner as env-only).
4. **`POTENTIAL ISSUE` — `optionalAuth` DB Write on Public GET (`src/middleware/auth.ts:157–180`):** Calls `upsertUserFromToken` on public endpoints when a Bearer token is supplied.
5. **`POTENTIAL ISSUE` — No `ssl` / TLS Configured for PostgreSQL (`src/db/index.ts`, `src/db/drizzle.config.ts:26`):** Must ensure private VPC/Auth Proxy or enable TLS in production.
6. **`POTENTIAL ISSUE` — `frame-ancestors` / Framing Policy:** `AdminPublicWebsiteView.tsx` embeds `/` and `/campaigns` in same-origin iframes; ensure `Content-Security-Policy: frame-ancestors 'self'` rather than leaving framing open.
7. **`POTENTIAL ISSUE` — Rate Limiting & CSRF:** No Express rate-limiting middleware on `/api/*` or upload routes (mitigated partially for state changes by Bearer token auth rather than cookies).
8. **`POTENTIAL ISSUE` — Non-blocking Audit Log Errors (`src/server/helpers.ts`):** `writeAuditLog` logs DB errors via `console.error` without failing the request — good for availability, weaker for strict financial compliance.
9. **`POTENTIAL ISSUE` — Client `window.open`/`alert`/`confirm`:** Verified clean during grep checks (previous `window.open` in `AdminCampaignDetailPage.tsx:474` was replaced with safe anchor click).

**Strong Security Baselines Verified:**
- Firebase ID token verification on every protected route via `firebase-admin`.
- Role enforcement via `requireRole(...)` server-side; verified 17/17 tested protected endpoints return `401` without auth.
- Zod input validation on mutations.
- Path traversal checks (`resolveSafeBannerPath`, `resolveSafeUploadPath`) restrict file reads/deletes strictly inside storage roots.
- Zero secrets hardcoded in repository source files.

---

## 15. UI/UX Audit

- **Automatic Light/Dark Theme (`WORKING`):** Controlled via OS/browser `prefers-color-scheme` (`index.html` inline script, `src/lib/theme.ts`, CSS variables in `src/index.css`). Zero manual toggle by design.
- **Horizontal Scrolling & Responsive Layout (`WORKING` with minor table wrappers):**
  - 33 occurrences of `overflow-x-auto` / `whitespace-nowrap` remain across `src/components/` (mostly wide financial/audit data tables and compact top headers — need visual review on 375px mobile).
  - Brand Campaigns & Footage Vault were previously refactored to compact cards + modals.
- **Navigation & URL Sync (`CONFIRMED ISSUE`):**
  - Inside `/app`, all 3 workspaces share the same URL without tab or detail-ID query/path syncing. Browser Back/Forward and page refresh lose context inside Admin, Brand, and Clipper workspaces.
- **Large Monolithic Components (`POTENTIAL ISSUE`):** `AdminWorkspace.tsx` (3,968 lines) makes UI changes harder to audit and contributes to the 1.65 MB single bundle.
- **Loading / Empty / Error / Confirmation States:** Implemented across Admin modals (mandatory reject reason, safe archival confirmation) and Fraud Review. Full visual inspection of every responsive breakpoint is marked `NOT TESTED` under this read-only pass.

---

## 16. Production Readiness Assessment

| Category | Score / Rating | Summary |
|---|---|---|
| Core Business Logic & Financial Math | **Strong** | Atomic transactions, row locking, dual-currency separation, Pool vs View Type isolation |
| Auth & RBAC | **Strong** | Server-verified Firebase tokens, dedicated `/admin/login`, suspended-user blocking |
| Data Persistence & Integrity | **Good (with caveats)** | 17-table relational schema, needs secondary indexes, partial unique ledger index, TLS review |
| File Storage & Uploads | **Blocker** | Local ephemeral disk + `upload.fileFilter` bug + missing DB-error unlink |
| Codebase Maintainability & Scale | **Needs Refactor** | 5,926-line `server.ts`, 3,968-line `AdminWorkspace.tsx`, 1.65 MB unsplit JS bundle, no server pagination |
| Workflow Completeness | **Partial** | Brand edit/change-request UI missing, 7-day check soft-enforced, announcement unrendered |
| Observability & Testing | **Weak** | Only 6 pure domain unit tests; no integration/API/E2E tests; no error tracking/rate limiting |

**Go-Live Blockers Before Real-Money Production:**
1. Move uploads & banners from local disk to persistent object storage (GCS/S3).
2. Fix `upload.fileFilter` (`&&` → `||`, drop `application/octet-stream`) and pre-auth disk write / cleanup.
3. Unify campaign publish guard across `/api/admin/campaigns/:id/decision` and `/api/admin/public-website/campaigns/:id/visibility`.
4. Decide and enforce strict 7-day verification rule on `POST /api/admin/submissions/:id/finalize`.
5. Add DB indexes, URL canonicalization for duplicate video URLs, and server-side pagination on high-growth Admin lists.

---

## 17. Confirmed Bugs & Exact Source-Code Locations

### Issue #1 — Weak Footage Upload File Filter
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Disallowed file extensions can be uploaded if MIME is `application/octet-stream`.
- **Actual:** `if (!ALLOWED_EXTS.has(ext) && !ALLOWED_MIMES.has(file.mimetype))` allows files passing only one check, and `ALLOWED_MIMES` includes `'application/octet-stream'`.
- **Expected:** Require both extension and MIME allowlist match (`||`), excluding generic `'application/octet-stream'`.
- **File path:** `server.ts:128, 143`
- **Component / Function / API:** `upload` Multer config / `POST /api/brand/campaigns/:id/assets/upload`
- **DB model:** `campaign_assets`
- **Root cause:** Boolean operator bug (`&&` instead of `||`) + overly broad MIME whitelist.
- **Recommended fix:** Change `&&` to `||`, remove `'application/octet-stream'`, and consider magic-byte validation.

### Issue #2 — Pre-Auth Disk Write & Orphan File on DB Insert Error
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Uploaded footage is written to disk before validating campaign ownership/existence; DB insert errors do not remove the file.
- **Actual:** `upload.single('file')` runs before DB checks; `catch` block (`server.ts:2052–2054`) skips `unlinkSync`.
- **Expected:** Check campaign existence/ownership (and status) before accepting the file stream, and always unlink temp files on any failure path.
- **File path:** `server.ts:1990–2056`
- **Component / Function / API:** `POST /api/brand/campaigns/:id/assets/upload`
- **DB model:** `campaign_assets`, `campaigns`
- **Root cause:** Multer middleware placed ahead of authorization check and missing cleanup in `catch`.
- **Recommended fix:** Move ownership/status check before Multer middleware and unlink inside `finally`/error paths (or migrate to object storage signed upload URLs).

### Issue #3 — Ephemeral Local Filesystem Storage for Uploads & Banners
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Uploaded footage and banners are stored on container disk and lost on restart/redeploy.
- **Actual:** `UPLOAD_DIR` and `BANNER_DIR` point to `process.cwd()/storage/*` (currently empty).
- **Expected:** Durable cloud object storage (e.g., Google Cloud Storage) with signed URLs or CDN serving.
- **File path:** `server.ts:64–69, 641–651, 1010–1082`
- **Component / Function / API:** Footage & banner upload/download routes
- **DB model:** `campaign_assets`, `campaigns.cover_image_key`
- **Root cause:** Local disk storage used instead of managed object storage.
- **Recommended fix:** Migrate both directories to GCS/S3 bucket storage and store object keys.

### Issue #4 — Missing `withdrawal_paid` Ledger Row on Payout Confirmation
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Confirming a withdrawal as paid leaves only the initial `withdrawal_hold` row in `wallet_transactions`.
- **Actual:** `confirm_paid` updates `withdrawal_requests.status = 'paid'` and inserts `payment_records`, without inserting a `withdrawal_paid` ledger row (even though `TX_TYPE_LABELS` defines it).
- **Expected:** Either record a `0.00` status-settlement audit row (`withdrawal_paid`) or remove unused `withdrawal_paid` wording so ledger and UI match.
- **File path:** `server.ts:5095–5123`, `src/components/AdminSubViews.tsx:47`
- **Component / Function / API:** `POST /api/admin/withdrawals/:id/action`
- **DB model:** `wallet_transactions`, `withdrawal_requests`, `payment_records`
- **Root cause:** Incomplete ledger settlement convention (hold already debits `-amount`).
- **Recommended fix:** Clarify ledger convention: either insert a zero-delta audit entry or consolidate label to `"Withdrawal Hold / Paid"` and document it.

### Issue #5 — Seven-Day Verification Not Hard-Enforced at Finalize
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Admins can finalize a submission with fewer than 7 verification snapshots.
- **Actual:** `finalize` skips checking snapshot count/age and unconditionally writes `verificationDay: 7`.
- **Expected:** Either enforce minimum snapshot count / `verificationWindowDays` (with optional explicit audited override reason) or store the actual snapshot count.
- **File path:** `server.ts:4777–4872` (lines `4823`, `4862`)
- **Component / Function / API:** `POST /api/admin/submissions/:id/finalize`
- **DB model:** `submissions`, `verification_snapshots`
- **Root cause:** Missing server-side precondition check.
- **Recommended fix:** Validate `snapshotCount >= campaign.verificationWindowDays` unless an explicit admin override flag + reason is provided, and store actual day count.

### Issue #6 — Inconsistent Publish Approval Guard
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Two Admin endpoints enforce conflicting rules for publishing a campaign.
- **Actual:** `PATCH /api/admin/public-website/campaigns/:id/visibility` requires `approved | paused | completed` and `!paymentTypeNeedsReview`; `POST /api/admin/campaigns/:id/decision` allows jumping straight from `draft`/`pending_approval`/`rejected` to `published`.
- **Expected:** Single shared server policy validating status transitions and `paymentTypeNeedsReview`.
- **File path:** `server.ts:3573–3615` vs `server.ts:5483–5499`
- **Component / Function / API:** Campaign Decision API vs Public Website Visibility API
- **DB model:** `campaigns`
- **Root cause:** Legacy shortcut retained when adding Public Website Management.
- **Recommended fix:** Centralize transition checks in `src/lib/domain.ts` and call from both endpoints.

### Issue #7 — Unused Backend Endpoints & Orphaned Component
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Dead/unwired code increases audit surface and confusion.
- **Actual:**
  - `src/components/AdminCampaignDetailModal.tsx` (395 lines, 0 imports)
  - `POST /api/auth/onboard` (`server.ts:775`, unused)
  - `GET /api/public/stats` (`server.ts:346`, unused)
  - `PATCH /api/brand/campaigns/:id` (`server.ts:1691`, unused by Brand UI)
  - `POST /api/brand/campaigns/:id/change-requests` (`server.ts:3362`, unused by Brand UI)
- **Expected:** Either wire intended Brand edit/change-request/stats features or remove obsolete endpoints/files.
- **File path:** Listed above
- **Component / Function / API:** Multiple
- **DB model:** `campaigns`, `campaign_change_requests`, `users`
- **Root cause:** Incremental refactors replaced modal/onboard paths without cleanup; Brand edit UI never built.
- **Recommended fix:** Wire Brand edit + change-request UI; delete `AdminCampaignDetailModal.tsx` and `/api/auth/onboard` after confirmation.

### Issue #8 — Workspace Tabs & Detail Views Not URL-Synced
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Browser refresh or Back/Forward inside `/app` resets users to Overview.
- **Actual:** `adminTab`, `brandTab`, `clipperTab` live solely in React `useState`.
- **Expected:** URL reflects active workspace tab and open entity ID (e.g., `/app/admin/campaigns/12`).
- **File path:** `src/App.tsx:85–87, 152–166`
- **Component / Function / API:** `TesractApp` router logic
- **DB model:** N/A
- **Root cause:** Custom History API router handles only public pages.
- **Recommended fix:** Adopt URL path/query sync (or `react-router`) for `/app/*`.

### Issue #9 — `platformAnnouncement` Never Rendered
- **Status:** `CONFIRMED ISSUE`
- **Problem:** Admins can edit `platformAnnouncement` in Settings, but users never see it.
- **Actual:** Stored in `platform_settings` and returned by `/api/auth/me` & `/api/public/stats`, not rendered in `PublicPages.tsx` or `App.tsx`.
- **Expected:** Display banner when non-empty, or remove setting if unused.
- **File path:** `src/components/PublicPages.tsx`, `src/App.tsx`, `src/components/AdminWorkspace.tsx:3147`
- **Component / Function / API:** `Platform Settings` / Public Header
- **DB model:** `platform_settings`
- **Root cause:** Missing consumer UI.
- **Recommended fix:** Render dismissible announcement bar when string is non-empty.

### Issue #10 — Vite `__dirname` Warning & Single 1.65 MB Bundle
- **Status:** `CONFIRMED ISSUE`
- **Problem:** `npm run build` warns about `__dirname` in ESM config and ships one large JS chunk (`1,652.44 kB` raw / `407.21 kB` gzip).
- **Actual:** `vite.config.ts:22` uses `__dirname`; all 3 workspaces import eagerly in `src/App.tsx`.
- **Expected:** Use `import.meta.dirname` (or `fileURLToPath`) and lazy-load workspaces via `React.lazy`.
- **File path:** `vite.config.ts:22, 39`, `src/App.tsx:33–36`
- **Component / Function / API:** Build config & app entry
- **DB model:** N/A
- **Root cause:** CJS pattern in ESM file + eager imports.
- **Recommended fix:** Replace `__dirname` and code-split `AdminWorkspace`, `BrandWorkspace`, `ClipperWorkspace`.

---

## 18. Missing or Incomplete Features

- `INCOMPLETE`: Brand UI for editing draft/pending/rejected campaigns (`PATCH /api/brand/campaigns/:id` exists).
- `INCOMPLETE`: Brand UI for requesting live campaign changes (`POST /api/brand/campaigns/:id/change-requests` exists; Admin approval side exists).
- `INCOMPLETE`: Public announcement banner (`platform_settings.platform_announcement`).
- `INCOMPLETE`: Public website live stats display (`GET /api/public/stats` exists).
- `NOT IMPLEMENTED`: Persistent object storage (GCS/S3) for uploaded footage & banners.
- `NOT IMPLEMENTED`: Server-side pagination/filtering on high-growth Admin lists (`audit-logs`, `ledger`, `campaigns`, `users`).
- `NOT IMPLEMENTED`: URL canonicalization for duplicate clip URL detection (YouTube/Instagram tracking params).
- `NOT IMPLEMENTED`: Automated integration/API tests and E2E Playwright regression suite.
- `NOT IMPLEMENTED`: Express rate limiting & structured request logging / error monitoring.
- `NOT IMPLEMENTED`: Automated social-platform view scraping/API sync (verification is intentionally manual 7-day checkpointing).
- `NOT IMPLEMENTED`: Automated payment gateway payout disbursement (payouts are manual UPI/bank transfers confirmed by UTR).
- `NOT IMPLEMENTED`: Real automated fraud risk scoring model (Fraud Review accurately displays real snapshot anomalies only).

---

## 19. Recommended Improvements (Prioritized Roadmap)

### P0 — Security & Production Blockers
1. Fix `upload.fileFilter` (`&&` → `||`, remove `application/octet-stream`), enforce campaign ownership/status before Multer writes, and unlink on DB failure.
2. Migrate `storage/footage` and `storage/banners` to durable object storage (Cloud Storage / S3) with signed URLs.
3. Verify PostgreSQL TLS / Cloud SQL Auth Proxy enforcement in production deployment.

### P1 — Workflow & Financial Integrity
4. Unify campaign publish transition rules in `src/lib/domain.ts` and enforce across both `decision` and `public-website/.../visibility` routes.
5. Enforce 7-day verification snapshot minimum (or explicit audited override) in `POST /api/admin/submissions/:id/finalize`.
6. Resolve `withdrawal_paid` ledger convention (emit settlement record or align labels).
7. Canonicalize submitted video URLs before duplicate checks.
8. Add missing PostgreSQL secondary indexes and a partial unique index on `wallet_transactions(submission_id) WHERE tx_type = 'earning_credit'`.
9. Guard Brand asset upload/delete endpoints against mutating `completed`/`archived` campaigns.

### P2 — UX Completeness & Admin Rebuild Readiness
10. Wire Brand draft editing & live change-request forms to the existing backend endpoints.
11. Sync `/app` workspace tabs and detail page IDs to the browser URL.
12. Render `platformAnnouncement` banner or remove unused field; remove orphaned `AdminCampaignDetailModal.tsx` and unused `/api/auth/onboard`.
13. Fix `vite.config.ts` `__dirname` warning and add `React.lazy` code splitting for Admin/Brand/Clipper workspaces.
14. Split `server.ts` (5,926 lines) into route modules (`routes/public`, `routes/auth`, `routes/clipper`, `routes/brand`, `routes/admin`) and decompose `AdminWorkspace.tsx` (3,968 lines) by domain.
15. Add server-side pagination to Admin lists (`audit-logs`, `ledger`, `campaigns`, `users`) and add API rate limiting + automated integration tests.

---

## 20. Testing Results & Limitations

### Executed Safe Read-Only Checks (All Exit Code `0`)
| Check | Command / Target | Result |
|---|---|---|
| TypeScript type check | `npm run lint` (`tsc --noEmit`) | **0 errors** |
| Pure domain unit tests | `npx --yes tsx --test src/lib/domain.test.ts` | **6 / 6 passed** |
| Production frontend build | `npm run build` (`vite build`) | **Built in 1.19s** (warnings: `__dirname` in `vite.config.ts:22`; single bundle `1,652.44 kB` / `407.21 kB` gzip) |
| Public HTML & health routes | `curl` against 13 routes (`/api/health`, `/`, `/campaigns`, `/brands`, `/clippers`, `/how-it-works`, `/about`, `/faqs`, `/login`, `/register/brand`, `/register/clipper`, `/get-started`, `/admin/login`) | **All 13 returned HTTP `200`** |
| Unauthenticated auth guards | `curl` against 17 protected endpoints | **All 17 returned HTTP `401`** |
| Public DB connectivity | `GET /api/public/stats`, `GET /api/public/faqs`, `GET /api/public/campaigns` | Connected: `liveCampaigns: 2`, `registeredClippers: 3`, `activeBrands: 4`, `verifiedViews: 100000`, `openPoolInr: 120000`, `openPoolUsd: 3352`, `7` published FAQs, `2` published campaigns (`0` non-published leaked) |

### Explicitly `NOT TESTED`
- Authenticated interactive UI flows inside Brand, Clipper, and Admin workspaces (behind Firebase Google Sign-In).
- Live write operations (creating campaigns, joining, submitting clips, recording snapshots, finalizing views, distributing pools, approving/confirming withdrawals) — skipped strictly per audit-only constraint.
- Live file upload and download round-trips — skipped strictly per audit-only constraint (both `storage/footage` and `storage/banners` currently contain 0 files).
- Live Cloud SQL `information_schema` inspection of deployed constraints/indexes (schema audited from `src/db/schema.ts` only).
- Mobile/tablet visual overflow verification across all 375px / 768px / 1280px breakpoints.
- Automated React component or Express route integration tests (none exist in repository).

---

*End of audit report. No application code, configurations, or database records were altered during this audit.*
