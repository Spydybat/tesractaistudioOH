# TESRACT — Performance-Based Content Clipping Marketplace

TESRACT is an India-first, performance-based clipping marketplace that connects brands, creators, podcasters, musicians, and streamers with independent short-form video clippers. It delivers the full public website plus three dedicated, role-scoped workspaces—Clipper, Brand, and Admin—backed by PostgreSQL and Google Sign-In so every step from campaign creation and footage download through seven-day manual view verification, earnings calculation, and payout confirmation persists end to end.

## User Review & Critical Decisions

> [!IMPORTANT]
> Approving this plan begins the setup flow, starting with Cloud SQL PostgreSQL provisioning (via the platform setup card) and Google Sign-In configuration before installing packages and writing application code.

- **Confirmed — Stack & Authentication**: Use the existing Vite, React, Express, and TypeScript workspace paired with **Cloud SQL for PostgreSQL** (via Drizzle ORM) and **Google Sign-In** (Firebase Authentication). This replaces the prompt's Next.js and Supabase preferences while keeping real relational PostgreSQL storage, migrations, Zod-validated server APIs, and cryptographic server-side token verification.
- **Confirmed — Dual Currency & Indian Payout Rails**: Wallets, campaigns, CPM rates, and withdrawals support both **INR (₹)** and **USD ($)** (with explicit per-campaign currency and a configurable display/reference exchange rate in Platform Settings), plus **UPI** and **Bank Transfer** (IFSC + account number) payout destinations.
- **Confirmed — Hybrid Footage Delivery**: Brands can attach authorized source footage both via **direct server-side file uploads** (validated video/archive files streamed through authenticated download endpoints) and **external cloud links** (Google Drive, Dropbox, Frame.io, or direct URLs).
- **Confirmed — Seeded Starter Marketplace & Admin Access**: The database will be seeded on setup with realistic starter campaigns, brand/clipper reference records, submissions across verification stages, and sample FAQs so every marketplace flow is immediately navigable. On first Google sign-in, **`spydybat@gmail.com`** is automatically assigned the **Admin** role, while new users choose separate **Brand** or **Clipper** registration onboarding.
- **Note on File Storage**: Direct footage uploads persist inside an authenticated server-side storage path suited for launch and single-instance deployments; large-scale raw 4K footage should continue using external cloud links until dedicated object storage is connected.
- **Note on Launch Verification & Payouts**: External social analytics APIs and automated payment gateways are intentionally excluded for launch. All seven-day view snapshots, fraud reviews, earnings finalizations, and payment confirmations are performed manually by Admin with zero fabricated live tracking or fake payment confirmations.

## 1. Overview & Core Concept

- **What It Does**: Brands and content owners submit authorized source media, rules, CPM rates, budgets, and duration windows. Admin reviews, configures terms, and publishes approved campaigns. Independent clippers discover campaigns with zero follower minimums, join, download authorized footage, post edited vertical clips to Instagram Reels, YouTube Shorts, TikTok, or X, and submit live URLs. Over a seven-day verification window, Admin records and audits view counts, flags suspicious activity, finalizes eligible views, credits clipper wallets using the strict CPM formula, and confirms manual UPI or bank payouts.
- **Target Audience / Personas**:
  - **Clippers**: Independent Indian and global short-form video editors seeking performance-based income with transparent CPM terms and reliable payouts.
  - **Brands & Content Owners**: YouTubers, podcasters, musicians, streamers, D2C brands, and media houses turning long-form content into high-reach short-form distribution without upfront retainer risk.
  - **TESRACT Admin Operations**: Platform operators governing campaign approvals, source rights verification, seven-day view audits, fraud triage, ledger reconciliation, withdrawals, support tickets, and audit logs.
- **Key Value**: Enforces strict financial safety—zero payouts on unverified views, hard campaign budget and per-clip payout caps, full auditability on every ledger entry, and a transparent seven-day verification timeline.

## 2. User Experience & Visual Design

### Key User Flows

1. **Public Discovery & Role Registration**: Visitors land on the homepage (hero statement, campaign showcase, asymmetric platform capabilities, 7-day verification walkthrough, proof strip in `#F6F6F7` light contrast, and role-split calls to action), browse **Discover Campaigns**, **For Brands**, **For Clippers**, **How It Works**, **About**, and **FAQs**, and enter **Login**, **Brand Registration**, or **Clipper Registration** via Google Sign-In followed by role-specific onboarding.
2. **End-to-End Marketplace Lifecycle**:
   - **Brand**: Completes brand profile → creates campaign draft (source footage upload/link, allowed platforms, editing rules, CPM, INR/USD currency, budget, per-clip cap, minimum view threshold, dates) → submits for Admin approval.
   - **Admin**: Reviews draft → approves/adjusts terms → publishes campaign live (or pauses/edits later).
   - **Clipper**: Browses live campaigns with live filters (platform, category, currency, CPM range) → views full brief & rules → joins campaign → downloads footage → edits & publishes clip externally → submits live video URL + linked social account.
   - **Admin (7-Day Verification)**: Opens Submission Review queue → logs Day 1–7 manual view checkpoints with optional evidence notes/links → marks suspicious submissions as Flagged for Fraud Review → finalizes eligible views (capped against remaining campaign budget & per-clip maximum).
   - **Earnings & Payout**: Finalization atomically writes an immutable credit transaction into the clipper's wallet and increments campaign spend. Clipper submits a **Withdrawal Request** (UPI or Bank Transfer, INR or USD). Admin reviews, executes manual transfer externally, enters UTR/reference ID, and clicks **Confirm Payment**—updating wallet balances, payment records, notifications, and audit logs.
3. **Cross-Role Operations**: Every role receives real in-app notifications, can open and reply to **Support Tickets**, and manages profile/payout/platform preferences. Admin additionally gets an **Audit Log** trail, **Brand/Clipper Management**, **Reports** (with CSV export), and **Platform Settings** (reference INR↔USD rate, minimum withdrawal thresholds, default verification window).

### Visual Identity & Theme

- **Aesthetic Direction**: Disciplined international technology company—sharp editorial geometry, high-contrast dark/light alternating pacing, precision financial tables, and restrained motion. Zero generic AI templates, zero decorative neon glows, zero glassmorphism bloat.
- **70 / 30 Surface Allocation & Color Palette**:
  - **Primary Dark Canvas (`#07090D`)**: Hero, public dark sections, workspace shell, sidebar, and primary data views (~70% of viewport surfaces).
  - **Secondary Dark Surface (`#0E0E11`)**: Cards, tables, drawers, modal backdrops, and structured panels.
  - **Elevated Dark Surface (`#1A1F29`)**: Active nav items, hovered table rows, input fills, and segmented filter tracks.
  - **Light Editorial Surface (`#F6F6F7`)**: Strategic public contrast sections (How It Works workflow, Earnings Mechanics, For Brands / For Clippers comparison, FAQs, and clean light report/invoice cards) providing ~30% balanced visual relief.
  - **Primary Accent (`#00A3FF`)**: Reserved strictly for primary CTAs, active tabs/focus rings, selected campaign states, and verified data highlights.
  - **Semantic Data States**: Paired text labels with muted emerald (Approved / Paid / Verified), amber (Pending / Day 1–7 Active), and crimson (Flagged / Rejected / Suspended)—never color alone.
- **Typography & Hierarchy**:
  - **Display & Body**: **Mona Sans** loaded via Google Fonts with tight display tracking (`-0.025em` on hero headlines sized `clamp(2.25rem, 4vw, 3.75rem)` with `text-wrap: balance`), dark-mode optical weight balance, and readable `15px–16px` body copy (`1.55–1.65` line-height).
  - **Financial & Data Numerals**: `JetBrains Mono` / `tabular-nums` strictly on CPM rates, budgets, view counts, wallet balances, dates, and payout references.
- **Brand Identity & Layout Rules**:
  - Crisp geometric **TESRACT** hypercube SVG mark paired with single-line uppercase wordmark (`TESRACT`).
  - **Public Top Bar (3-zone contract)**: Left single-element `TESRACT` mark, center 5 concise single-line links (`Campaigns`, `For Brands`, `For Clippers`, `How It Works`, `About`), right single primary CTA (`Sign In` / `Open Console`).
  - **Workspace Shell (Clipper / Brand / Admin)**: Fixed `256px` left sidebar with clean section grouping, slim contextual top bar with breadcrumbs, live notification count, and role-safe navigation. Single-level card depth with hairline `1px` borders (no nested card sandwiches, no thick left accent bars, no static pill badge clutter on metadata—use quiet `·` separators and interactive filter tabs).
- **Imagery Plan**: Generate a cohesive, focused batch of bespoke dark-editorial visuals (abstract architectural hypercube hero scene, creator editing suite, podcast/media studio footage showcase, and subtle brand/campaign thumbnails) using high-resolution aspect ratios matched to their containers, paired with styled geometric CSS/SVG fallbacks for resilience.
- **Interactive Feedback & Motion**: Crisp `150ms–200ms` compositor-only transitions (`transform`, `opacity`), inline Zod field validation, clear skeleton loading states matching table geometry, actionable empty states, error banners on failed requests, and toast confirmations for mutations.

### Complete Application Area Coverage

| Surface | Core Pages & Functional Views |
| --- | --- |
| **Public Website** | Homepage · Discover Campaigns (live filter/search + brief preview) · For Brands · For Clippers · How It Works · About · FAQs · Login · Brand Registration · Clipper Registration |
| **Clipper Workspace** | Overview Dashboard · Discover Campaigns · Campaign Details & Rules · Join Campaign & Download Footage · Submit Video URL · My Submissions & 7-Day Verification Tracker · Earnings Ledger · Wallet · Withdrawal Requests (UPI / Bank, INR / USD) · Social Accounts · Notifications · Settings · Support Tickets |
| **Brand Workspace** | Overview Dashboard · Create Campaign (rules, CPM, budget, currency, upload/link footage, submit for approval) · Campaign Management · Submissions Viewer · Verified Views & Campaign Analytics · Budget Management & Remaining Pool · Reports (CSV Export) · Notifications · Support Tickets |
| **Admin Workspace** | Overview Dashboard · Brand Management · Clipper Management · Campaign Creation / Approval / Publish / Edit / Pause · Campaign Applications · Submission Review · Manual 7-Day View Verification (Day 1–7 snapshots) · Fraud Review Queue · Earnings Finalization · Wallet Ledger Management · Withdrawal Approvals & Payment Confirmation · Payment Records · Reports (CSV Export) · Notifications · Support Tickets · Audit Logs · Platform Settings |

## 3. Key Product Decisions & Trade-Offs

- **Cloud SQL PostgreSQL + Drizzle ORM + Express Backend**
  - *Chosen Approach*: Keep the existing Vite + React + Express + TypeScript runtime, running a unified `server.ts` backend with PostgreSQL via Drizzle ORM, structured `SQL_*` connection pooling, and Zod request validation on every endpoint.
  - *Why*: Matches the confirmed answer and platform runtime cleanly with real relational constraints, atomic transactions for earnings/wallet updates, and zero mismatch with Next.js or Supabase infrastructure.
  - *Alternatives Considered*: Rewriting to Next.js + Supabase (incompatible with the container's managed PostgreSQL/Vite runtime and lacks supplied Supabase credentials).
- **Strict Role-Based Access Control (RBAC) with Google Sign-In**
  - *Chosen Approach*: Verify every protected API call server-side using Firebase Admin ID token verification, map users to a persistent PostgreSQL `users` table (`admin`, `brand`, `clipper`), auto-promote `spydybat@gmail.com` to `admin` on first sign-in, and isolate Brand/Clipper data by ownership checks. Admin users additionally have dedicated preview/impersonation-free read views across all Brand and Clipper campaigns so they can operate the entire platform cleanly without weakening security.
  - *Why*: Cryptographic verification guarantees real authentication while preventing privilege escalation (`role` cannot be self-elevated to `admin` via client payloads).
- **Deterministic Earnings & Atomic Budget Protection**
  - *Chosen Approach*: Enforce the exact formula `Earnings = (Final Eligible Views / 1000) × Campaign CPM` strictly on the **server** inside a PostgreSQL transaction during Admin finalization. Verify: (1) submission is verified and not flagged/rejected, (2) views meet campaign minimum threshold, (3) clip payout respects optional per-clip max cap, and (4) payout never exceeds the campaign's remaining unspent budget (`budget - spent_amount`).
  - *Why*: Eliminates client-side tampering, prevents double-crediting (unique constraint per finalized submission), and guarantees campaign budgets are never exceeded.
- **Immutable Wallet Ledger & Dual-Currency Accounting**
  - *Chosen Approach*: Maintain per-user currency balances (`INR` and `USD`) derived from/synchronized with an append-only `wallet_transactions` ledger (`earning_credit`, `withdrawal_hold`, `withdrawal_paid`, `withdrawal_refund`, `admin_adjustment`). Every withdrawal creates a hold immediately on request; rejection refunds atomically; Admin payment confirmation records the bank/UPI UTR reference in `payment_records`.
  - *Why*: Auditable, reconcilable financial records matching real marketplace accounting without relying on mock balance increments.
- **Seven-Day Manual Verification Timeline**
  - *Chosen Approach*: Track structured daily verification checkpoints (`verification_snapshots` for Days 1–7) per submission, recording timestamp, view count, likes/comments context, verifier note, proof URL, and anomaly flag. Finalization locks the verified view count, computes final earnings, and logs an `audit_logs` entry.
  - *Why*: Delivers the exact operational workflow required for launch without faking automated platform scraping or third-party APIs.
- **Hybrid Authorized Footage Storage**
  - *Chosen Approach*: Accept both external cloud URLs and direct multipart/binary file uploads stored server-side outside the public web root, streamed back only to authenticated, campaign-joined Clippers, the owning Brand, or Admin.
  - *Why*: Enforces authorized footage access while supporting immediate real file upload and download workflows.

## 4. Technical Architecture & Data Strategy

### System Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────────┐
│                      TESRACT Client (React + Vite)                   │
│  ┌────────────────┐  ┌──────────────┐  ┌───────────┐  ┌───────────┐  │
│  │ Public Website │  │ Clipper App  │  │ Brand App │  │ Admin App │  │
│  │ 70% dark /     │  │ Campaigns    │  │ Drafts    │  │ Approvals │  │
│  │ 30% #F6F6F7    │  │ 7-Day Track  │  │ Uploads   │  │ Fraud &   │  │
│  │ Mona Sans      │  │ Wallet/UPI   │  │ Analytics │  │ Payouts   │  │
│  └───────┬────────┘  └──────┬───────┘  └─────┬─────┘  └─────┬─────┘  │
│          └──────────────────┴────────────────┴──────────────┘        │
│                    Google Sign-In (Firebase Client SDK)              │
│                    Short-lived Bearer ID Token requests              │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │ HTTPS /api/*
┌─────────────────────────────────▼────────────────────────────────────┐
│               Express API Server (TypeScript + Zod)                  │
│  ┌─────────────────────┐  ┌──────────────────────────────────────┐   │
│  │ Auth & RBAC Layer   │  │ Authorized Footage Store             │   │
│  │ verifyIdToken()     │  │ Upload validation + gated streaming  │   │
│  │ Role + Owner guards │  │ External link metadata registry      │   │
│  └──────────┬──────────┘  └──────────────────┬───────────────────┘   │
│  ┌──────────▼────────────────────────────────▼───────────────────┐   │
│  │ Domain Services (Transactional Financial & Workflow Integrity)│   │
│  │ Campaigns · Applications · Submissions · 7-Day Snapshots ·    │   │
│  │ Earnings Engine · Wallet Ledger · Withdrawals · Audit Logs    │   │
│  └──────────────────────────────┬────────────────────────────────┘   │
└─────────────────────────────────┼────────────────────────────────────┘
                                  │ Drizzle ORM (pg.Pool, SQL_* env)
┌─────────────────────────────────▼────────────────────────────────────┐
│                 Cloud SQL for PostgreSQL Database                    │
│  users · social_accounts · campaigns · campaign_assets ·             │
│  campaign_applications · submissions · verification_snapshots ·      │
│  wallet_transactions · withdrawal_requests · payment_records ·       │
│  notifications · support_tickets · ticket_messages ·                 │
│  platform_settings · audit_logs · faqs                               │
└──────────────────────────────────────────────────────────────────────┘
```

### Core Data Model

- **Identity & Accounts**:
  - `users`: Firebase `uid` (unique), email, display name, role (`admin` | `brand` | `clipper`), onboarding completion flag, status (`active` | `suspended`), company/brand details (for brands), bio/city/experience (for clippers), preferred display currency (`INR` | `USD`), saved UPI ID / Bank account payout details, timestamps.
  - `social_accounts`: Clipper-owned Instagram, YouTube, TikTok, or X handles with profile URL, follower count (optional), verification status, and ownership link.
- **Campaigns & Footage**:
  - `campaigns`: Title, slug, owning brand user ID, category (Podcast, Music, Gaming, D2C, Tech, Creator, Finance, Sports), description, rules/guidelines, forbidden rules, allowed platforms, currency (`INR` | `USD`), CPM rate (numeric), total budget, spent amount (server-maintained), minimum view threshold, optional per-clip max payout, start/end dates, status (`draft` | `pending_approval` | `approved` | `published` | `paused` | `completed` | `rejected`), admin review notes, cover visual key.
  - `campaign_assets`: Linked authorized footage items—either `upload` (stored filename, original name, MIME type, byte size, secure storage key) or `external_link` (label, provider, HTTPS URL).
  - `campaign_applications`: Clipper membership per campaign (unique `(campaign_id, clipper_id)`), status (`joined` | `removed`), join timestamp, optional download count tracking.
- **Submissions & 7-Day Verification**:
  - `submissions`: Campaign ID, clipper ID, social account ID, platform, published video URL (unique per campaign to prevent duplicate submissions), title/caption, published date, current reported/tracked views, final eligible views, calculated earnings, currency, status (`submitted` | `in_verification` | `flagged` | `rejected` | `verified` | `paid`), fraud reason/notes, verification day count (`0–7`), finalized timestamp & admin ID.
  - `verification_snapshots`: Ordered Day 1–7 manual checkpoints per submission (`day_number`, recorded views, delta views, proof link/note, suspicious flag, recorded by admin ID, timestamp).
- **Financial Ledger & Payouts**:
  - `wallet_transactions`: Immutable double-entry style credit/debit rows (`user_id`, `currency`, `type`, `amount` signed numeric, `balance_after`, `submission_id`, `withdrawal_id`, `reference_note`, `created_by`, timestamp).
  - `withdrawal_requests`: Clipper ID, currency (`INR` | `USD`), requested amount, payout method (`upi` | `bank_transfer`), destination snapshot (UPI ID or bank holder/account/IFSC/bank name), status (`pending` | `approved` | `processing` | `paid` | `rejected`), admin notes, timestamps.
  - `payment_records`: Confirmed settlement records linked to paid withdrawals (`withdrawal_id`, `utr_or_reference`, `paid_amount`, `currency`, `method`, `confirmed_by`, `paid_at`, `notes`).
- **Operations, Support & Governance**:
  - `notifications`: Recipient user ID, title, body, category, optional deep-link route, read boolean, timestamp.
  - `support_tickets` & `ticket_messages`: Role-tagged tickets (`open` | `in_progress` | `resolved` | `closed`), priority, threaded replies between Brand/Clipper and Admin.
  - `audit_logs`: Actor user ID, role, action name, entity type/ID, structured before/after metadata JSON, timestamp.
  - `platform_settings`: Single-row or key-value config (USD↔INR reference rate, default verification window = 7 days, min INR withdrawal, min USD withdrawal, platform announcement, registration toggles, support email).
  - `faqs`: Editable public FAQ entries grouped by General, Clippers, and Brands.

### Interactive Component & State Mapping

- **Auth & Role Router**: Reads Firebase Auth state on load, exchanges ID token with `/api/auth/me` to fetch PostgreSQL profile and role. Unauthenticated visitors access public pages freely; clicking Login / Brand Registration / Clipper Registration prompts Google Sign-In and routes new users directly to their chosen onboarding form before unlocking their workspace. Server enforces RBAC on every `/api/*` mutation so unauthorized role requests return `403`.
- **Campaign Discovery & Filtering**: Live search input, platform segmented tabs, category selector, currency filter (`All` | `INR` | `USD`), and sort control (`Highest CPM`, `Largest Budget`, `Newest`) querying PostgreSQL with inline loading skeletons and resettable empty states.
- **Campaign Creation & Footage Upload Form**: Multi-section validated form (Details → Platforms & Rules → CPM, Currency & Budget → Footage Uploads/Links) computing estimated max views live (`budget / cpm × 1000`), uploading files via authenticated endpoint, saving drafts, or submitting directly for Admin approval.
- **Clipper Submission & Download Drawer**: Authenticated footage download button (streams uploaded files or logs external link launch + increments download count) paired with a validated URL submission modal requiring platform match and linked social account.
- **Admin 7-Day Verification Console**: Split queue table (filterable by `Submitted`, `In Verification`, `Flagged`, `Verified`, `Rejected`) + detail panel displaying Day 1–7 snapshot stepper, add-snapshot form, live earnings preview (`Math.min(calculated, perClipCap, remainingBudget)`), fraud flag action, and atomic **Finalize Eligible Views** confirmation.
- **Wallet, Withdrawal & Admin Payment Confirmation**: Displays separate INR and USD available/held/total earned balances, immutable transaction ledger, validated withdrawal request form (rejects amounts exceeding available balance or below configured minimum), and Admin approval/rejection/UTR-confirmation dialogs that update payment records and send notifications atomically.
- **Reporting & CSV Exports**: Brand campaign performance reports and Admin platform revenue/payout reports rendered as crisp tabular summaries with real client-side CSV download built from persisted PostgreSQL query results.

### Key API Surface & Sequences

- **Public Endpoints**: `GET /api/public/campaigns`, `GET /api/public/campaigns/:slug`, `GET /api/public/faqs`, `GET /api/public/stats` (real aggregated database counts—zero fabricated stats).
- **Auth & Profile**: `GET /api/auth/me`, `POST /api/auth/onboard`, `PATCH /api/profile`, `GET/POST/DELETE /api/social-accounts`.
- **Clipper Endpoints**: `POST /api/campaigns/:id/join`, `GET /api/campaigns/:id/assets/:assetId/download`, `GET /api/clipper/overview`, `GET/POST /api/clipper/submissions`, `GET /api/clipper/wallet`, `GET/POST /api/clipper/withdrawals`.
- **Brand Endpoints**: `GET /api/brand/overview`, `GET/POST/PATCH /api/brand/campaigns`, `POST /api/brand/campaigns/:id/assets` (file upload or external link), `DELETE /api/brand/campaigns/:id/assets/:assetId`, `POST /api/brand/campaigns/:id/submit`, `GET /api/brand/submissions`, `GET /api/brand/reports`.
- **Admin Endpoints**: `GET /api/admin/overview`, `GET/PATCH /api/admin/users`, `GET/POST/PATCH /api/admin/campaigns`, `POST /api/admin/campaigns/:id/decision`, `GET /api/admin/applications`, `GET /api/admin/submissions`, `POST /api/admin/submissions/:id/snapshots`, `POST /api/admin/submissions/:id/flag`, `POST /api/admin/submissions/:id/finalize`, `POST /api/admin/submissions/:id/reject`, `GET/POST /api/admin/wallet/adjust`, `GET /api/admin/withdrawals`, `POST /api/admin/withdrawals/:id/action`, `GET /api/admin/payments`, `GET /api/admin/reports`, `GET /api/admin/audit-logs`, `GET/PATCH /api/admin/settings`, `GET/POST/PATCH /api/admin/faqs`.
- **Shared Endpoints**: `GET /api/notifications`, `POST /api/notifications/:id/read`, `GET/POST /api/support/tickets`, `GET/POST /api/support/tickets/:id/messages`.
