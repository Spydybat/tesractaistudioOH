# TESRACT Admin Operations Console: Implementation Master Prompt

You are acting as Senior Product Architect, UX Designer and Full-Stack Engineering Lead on **TESRACT**, a production content-clipping marketplace that already exists in this project. Your job is to turn the current Admin workspace into a clear, complete operations console, and to fix the confirmed defects that affect it.

This specification comes from a read-only audit of this codebase. Line numbers are from that audit and will shift as you edit, so locate code by route string and symbol name.

Tags used below:
- **[CONFIRMED]** the audit observed this in source.
- **[VERIFY]** the audit does not settle this. Inspect the code first and report what you find.
- **[DECISION]** a chosen default. Implement it unless I say otherwise.

---

## 0. How to work

1. **Execute one phase at a time (Section 10). Start with Phase 0 only, then stop and wait for me.** After each phase, report and wait.
2. Keep the existing stack: React 19, Vite 8, Tailwind 4, Express 4, `server.ts`, Drizzle ORM, Cloud SQL PostgreSQL, Firebase Google Sign-In, Zod, Multer, `lucide-react`, `recharts`, the custom History API router. Add no router, state, UI or ORM library.
3. Extend existing endpoints before creating new ones. Every response change must be additive.
4. If the code contradicts this document, stop and tell me. Do not guess.
5. Never run destructive schema commands or write to production data. Show me any SQL before it runs.
6. Each phase report lists: files changed, behaviour changed, tests run with real output, what is NOT TESTED, and how to roll back.

## 1. Invariants (never break these)

- View Type (`view_pay`) and Pool Type (`pool`) stay separate. Pool Type never uses `cpmRate` (forced to `'0.00'`).
- Seven-day verification stays protected. It may only get stricter.
- Keep `calculateViewTypeEarnings`, the pool distribution math (`proportional`, `rank_based`, `poolIndividualCap`, `poolMinViewsPerClipper`), `minViewsThreshold`, `maxPayoutPerClip` and the remaining-budget cap unchanged.
- Keep `db.transaction` + `SELECT ... FOR UPDATE` on finalize, pool distribution, withdrawals and withdrawal actions.
- INR and USD ledgers stay separate. `usdToInrRate` is display only.
- Keep `payment_records.withdrawal_id` UNIQUE.
- Never fabricate a fraud or risk score. Show only snapshot-computed metrics, and "Not available" for null.
- Archival never deletes submissions or financial rows.
- Brand, Clipper and public behaviour stays the same except where this document explicitly says otherwise.

## 2. Architecture you are working in

**Key files**

| Path | Role |
|---|---|
| `server.ts` (5,926 lines) | All 79 endpoints, Multer, seeding, static/Vite serving |
| `src/App.tsx` | SPA router, auth redirects, sidebar, workspace switcher; `adminTab`, `brandTab`, `clipperTab` and selected IDs are React state |
| `src/components/AdminWorkspace.tsx` (3,968 lines) | Most Admin pages |
| `src/components/AdminCampaignDetailPage.tsx`, `AdminBrandDetailPage.tsx`, `AdminClipperDetailPage.tsx` | Admin detail pages |
| `src/components/AdminSubViews.tsx` | `PlatformActivityView`, `AdminAssetsView`, `AdminLedgerView`, `AdminAuditLogsView` |
| `src/components/FraudReviewView.tsx`, `AdminPublicWebsiteView.tsx` | Fraud investigation, public website control |
| `src/components/UiPrimitives.tsx`, `CampaignMaterialsCard.tsx`, `CampaignCard.tsx`, `SharedWorkspaceViews.tsx`, `AuthContext.tsx` (`authFetch`) | Reuse these |
| `src/lib/domain.ts`, `domain.test.ts` | Pure business rules and tests |
| `src/middleware/auth.ts` | `requireAuth`, `optionalAuth`, `requireRole` |
| `src/server/helpers.ts` | `writeAuditLog`, `notifyUser`, `getUserLedgerBalance`, `parseId` |
| `src/db/schema.ts` | 17 tables |

**Routes**
- Public: `/`, `/campaigns`, `/campaigns/:slug`, `/brands`, `/clippers`, `/how-it-works`, `/about`, `/faqs`, `/login`, `/register/brand`, `/register/clipper`, `/get-started`, `/admin/login` (alias `/admin`). All authenticated workspaces mount at `/app`.
- Brand tabs: `overview, create, campaigns, submissions, analytics, budgets, reports, notifications, settings, support`.
- Clipper tabs: `overview, campaigns, submissions, earnings, wallet, socials, notifications, settings, support`.

**Tables**
`users`, `social_accounts`, `campaigns`, `campaign_change_requests`, `campaign_assets`, `campaign_applications`, `submissions`, `verification_snapshots`, `withdrawal_requests`, `wallet_transactions`, `payment_records`, `notifications`, `support_tickets`, `ticket_messages`, `audit_logs`, `platform_settings`, `faqs`.

**Status values**
- campaigns: `draft, pending_approval, approved, published, paused, completed, rejected, archived` (+ `archivedAt`)
- submissions: `submitted, in_verification, flagged, rejected, verified, paid`
- withdrawals: `pending, approved, processing, paid, rejected`
- ledger `tx_type`: `earning_credit, withdrawal_hold, withdrawal_paid, withdrawal_refund, admin_adjustment`
- tickets: `open, in_progress, resolved, closed`

**Workflows**
- Campaign: Brand creates draft → submits → Admin reviews → publish → pause / complete / archive. Live edits go through `campaign_change_requests`. `paymentTypeNeedsReview` blocks finalization, pool distribution and website publishing.
- Footage: Brand or Admin uploads a file (≤50MB) or adds a link → Clipper joins → downloads.
- Clip: Clipper submits URL → daily snapshots → finalize, flag or reject → fraud decision if flagged.
- Money: View Type finalize credits `earning_credit`. Pool Type is preview → atomic distribute. Withdrawal inserts `withdrawal_hold` → approve → processing → `confirm_paid` with UTR, or reject with `withdrawal_refund`.

## 3. Problems to solve

**Confirmed defects**
1. `finalize` does not require 7 snapshots and hard-codes `verificationDay: 7`.
2. `POST /api/admin/campaigns/:id/decision` can publish from `draft`, `pending_approval` or `rejected` and ignores `paymentTypeNeedsReview`; the website visibility API does not allow this.
3. `confirm_paid` writes no `withdrawal_paid` ledger row.
4. Tabs and detail IDs are not in the URL, so refresh and Back lose context.
5. `platform_announcement` is editable but never rendered.
6. Footage filter uses `&&` instead of `||` and allows `application/octet-stream`.
7. Multer writes before the ownership check and leaves orphan files on DB errors.
8. Uploads and banners sit on ephemeral local disk.
9. `AdminCampaignDetailModal.tsx` is orphaned.
10. Brand UI never calls `PATCH /api/brand/campaigns/:id` or `POST /api/brand/campaigns/:id/change-requests`, so the Admin change-request review has no normal source of requests.

**Structural problems (design assessment based on the audit)**
- 20 sidebar items in 6 groups, ordered by data type, with work queues mixed among directories and history.
- A 3,968-line component holds most pages.
- Overlapping destinations: Campaign Approvals / Campaign Management; Payment Records / Ledger; Platform Activity / Audit Logs; Platform Settings / Access.
- No server pagination on campaigns, users, ledger or audit logs.

## 4. Admin information architecture

**[DECISION]** 17 sidebar items. Old tab keys keep working as aliases.

| Group | Item | URL | Existing tab key(s) |
|---|---|---|---|
| Home | Dashboard | `/app/admin` | `overview` |
| Work queues | Campaign Review | `/app/admin/review` | `campaign-approvals` |
| | View Verification | `/app/admin/verification` | `submissions` |
| | Fraud & Risk | `/app/admin/fraud` | `fraud` |
| | Withdrawals | `/app/admin/withdrawals` | `withdrawals` |
| | Support | `/app/admin/support` | `support` |
| Marketplace | Campaigns | `/app/admin/campaigns` | `campaigns` |
| | Brands | `/app/admin/brands` | `brands` |
| | Clippers | `/app/admin/clippers` | `clippers` |
| | Footage & Assets | `/app/admin/assets` | `assets` |
| Finance | Pool Payouts | `/app/admin/pool-payouts` | `pool-payouts` |
| | Transactions (tabs: Payments, Ledger) | `/app/admin/transactions/payments`, `/ledger` | `payments`, `ledger` |
| Website | Public Website | `/app/admin/website` | `public-website` |
| | FAQs | `/app/admin/faqs` | `faqs` |
| System | Reports | `/app/admin/reports` | `reports` |
| | History (tabs: Signups, Audit Log) | `/app/admin/history/signups`, `/audit` | `activity`, `audit-logs` |
| | Settings (tabs: Platform, Access) | `/app/admin/settings/platform`, `/access` | `platform-settings`, `admins` |

Detail URLs: `/app/admin/campaigns/:id`, `/brands/:id`, `/clippers/:id`, `/verification/:submissionId`, `/fraud/:submissionId`, `/support/:ticketId`, and `?open=:id` for the withdrawal drawer.

Work queue items show a count badge. Keep the existing workspace switcher. **[VERIFY]** whether Admin currently has a way to reach its own notifications; if not, add a header bell reusing `SharedWorkspaceViews` and `/api/notifications`.

**Shared behaviour for every Admin page**
- Loading, empty, error-with-retry and success states.
- Search, status filter and page number kept in the query string.
- One `AdminPageHeader`, `AdminDataTable` (cards below 768px), `StatusBadge`, `ConfirmActionDialog` and `DetailDrawer`, built on `UiPrimitives.tsx`.
- Every state-changing action: confirmation that names the record and effect, button disabled while pending, `ToastBanner` result, data refetched. Money actions also show amount and currency. Never update money or status optimistically.
- Show only actions valid for the current status. Where an action is blocked, show it disabled with the reason. The server remains the authority.
- Use the existing CSS variables and automatic light/dark theme. No manual toggle. No page-level horizontal scroll at 375px.

## 5. Page specifications

### 5.1 Dashboard
- **Purpose:** show what needs action now.
- **API:** `GET /api/admin/overview`, `GET /api/admin/activity`.
- **Content:** action cards first: campaigns awaiting approval, deletion requests, pending change requests, payment type reviews, submissions awaiting verification, submissions ready to finalize, flagged submissions, pending withdrawals, pool campaigns ready for distribution, open tickets. Then the existing platform totals and recent signups.
- **Actions:** each card opens its queue with the filter applied.
- **Backend:** **[VERIFY]** which counts `overview` already returns. Add the missing ones as new fields, computed in SQL from existing columns. Do not rename existing fields. Show money totals only per currency.

### 5.2 Campaign Review
- **Purpose:** every campaign decision that is waiting on an Admin.
- **Tabs:** New submissions, Change requests, Deletion requests, Payment type review.
- **API:** `GET /api/admin/campaigns`; `POST /api/admin/campaigns/:id/decision`; `POST /api/admin/campaigns/:id/reject-delete`; `POST /api/admin/campaigns/:id/confirm-payment-type`; `POST /api/admin/change-requests/:requestId/decision`.
- **Actions:** approve, reject (reason ≥3 chars), accept or reject deletion, confirm payment type, approve or reject change. Opening a row goes to campaign detail.
- **Backend:** there is no change-request list endpoint. Add a `pendingChangeRequestCount` field to `GET /api/admin/campaigns`. **[VERIFY]** how deletion requests are flagged and which call "accept deletion" currently makes; keep that behaviour.

### 5.3 Campaigns and campaign detail
- **List:** all campaigns including archived filter; filters for status, View/Pool type, currency, Brand; columns for title, Brand, type, status, budget used/total, featured.
- **API:** `GET /api/admin/campaigns`, `GET /api/admin/campaigns/:id`, `PATCH /api/admin/campaigns/:id`, decision, `DELETE /api/admin/campaigns/:id`, `GET /api/admin/applications`, `GET /api/admin/submissions`.
- **Detail** (refactor `AdminCampaignDetailPage.tsx`): header with status, type and valid actions; tabs Overview, Payment & Budget, Footage (`CampaignMaterialsCard` plus existing CRUD), Clippers (joins), Submissions, Change Requests, History.
- **Payment tab:** render View Type fields or Pool Type fields, never both.
- **[VERIFY] before shipping:**
  - Does `DELETE` hard-delete? If it can remove a campaign that has submissions or ledger history, make it return 409 and offer Archive instead. This matters because foreign keys cascade.
  - Can `PATCH` change `status`, or change payment type after submissions exist? Route status changes through the shared transition rule, and block type changes once submissions or credits exist.
- **Backend:** add optional `campaignId` filters to applications and submissions.

### 5.4 View Verification
- **Purpose:** record daily checkpoints and finalize.
- **List API:** `GET /api/admin/submissions`. Filters: Due today, In progress, Ready to finalize, Flagged, Verified, Rejected. Show "Day n of 7", missing days, latest and previous views.
- **Detail:** reuse `GET /api/admin/submissions/:id/investigation` for submission, campaign, creator, social account, snapshot timeline and history. No new detail endpoint.
- **Actions:** `POST .../:id/snapshots`, `.../finalize`, `.../flag`, `.../reject`.
- **Finalize dialog:** final views, checkpoints present, and for View Type the expected credit computed by the existing domain function (label it a preview). For Pool Type state that money is paid at pool distribution.
- **Backend:** add `snapshotCount`, `missingDays` and `canFinalize` with a reason to the list, from the rule in 7.1.

### 5.5 Fraud & Risk
- Keep `FraudReviewView.tsx` and its evidence and calculations.
- **API:** `GET /api/admin/submissions` (flagged), `.../:id/investigation`, `POST .../:id/fraud-decision` (clear, reject, hold).
- Add deep link, links to Clipper and campaign, and decision history. Clearing a flag must not finalize or credit; it returns the submission to verification. **[VERIFY]** that this is current behaviour and that flagged submissions cannot be finalized or counted in a pool.

### 5.6 Withdrawals
- **API:** `GET /api/admin/withdrawals`, `POST /api/admin/withdrawals/:id/action`.
- **Tabs:** Pending, Approved, Processing, Paid, Rejected. Separate totals for INR and USD.
- **Drawer:** Clipper (link), amount, currency, payout destination, timeline, reviewer, UTR.
- **Actions:** approve, processing, reject (refunds the hold), confirm paid (UTR required).
- **[VERIFY]** the accepted action names and allowed source statuses. The server must reject any action on `paid` or `rejected`, so a withdrawal can never be refunded twice or refunded after payment. Check this inside the locked transaction.
- Payout destinations are shown only to Admins and never written to logs or audit metadata.

### 5.7 Support
- **API:** `GET /api/support/tickets`, `POST /api/support/tickets/:id/messages`.
- Queue by status with requester and role; thread view with reply.
- The endpoint list has no status-change route. **[VERIFY]** whether replying changes status. If Admin cannot set status, add `PATCH /api/admin/support/tickets/:id` `{status}`, admin only, Zod-validated, with `writeAuditLog` and `notifyUser`.

### 5.8 Brands and Clippers
- **API:** `GET /api/admin/users`, `GET /api/admin/brands/:id`, `GET /api/admin/clippers/:id`, `PATCH /api/admin/users/:id`.
- **Lists:** name, email, status, joined date, search.
- **Brand detail:** profile, campaigns, submissions across campaigns, spend per currency, suspend/activate.
- **Clipper detail:** profile, social accounts, submissions, INR and USD balances, ledger, withdrawals, suspend/activate, manual adjustment (`POST /api/admin/wallet/adjust`, signed amount, currency, mandatory reason, confirmation, audit log).
- Show only data the detail endpoints return; extend them additively if a listed item is missing.
- **[VERIFY]** guards on `PATCH /api/admin/users/:id`: an Admin cannot suspend or demote themself; do not expose Brand↔Clipper role changes in the UI for accounts with campaigns, submissions or ledger rows, and reject them on the server.

### 5.9 Footage & Assets
- `AdminAssetsView`, grouped by campaign. **API:** `GET /api/admin/assets`, `PATCH /api/admin/campaigns/:id/assets/:assetId`, existing upload, link and delete routes.
- Add filters (upload or link, `reference` or `source_footage`), link to campaign, delete confirmation, and a "File missing" badge when an uploaded file cannot be found (add a boolean to the list response).

### 5.10 Pool Payouts
- **API:** `GET /api/admin/campaigns`, `GET .../:id/pool-preview`, `POST .../:id/distribute-pool`.
- Lists: Ready, Blocked (with reason), Distributed. Preview shows method, per-Clipper views and amount, caps, excluded entries and total against pool. Distribution is irreversible and needs typed confirmation of the campaign title.
- **[VERIFY]** which submission statuses enter the pool. Only verified submissions that passed the 7-day rule should. If unverified or flagged ones can enter, stop and show me before changing anything. Confirm that a second distribution call is rejected.

### 5.11 Transactions
- **Payments tab:** `GET /api/admin/payments` (UTR receipts).
- **Ledger tab:** `GET /api/admin/ledger`, filters for user, currency, `tx_type`, date. Read only: no edit or delete. Link rows to submission, withdrawal and user.

### 5.12 Public Website and FAQs
- Keep `AdminPublicWebsiteView.tsx` with `GET /api/admin/public-website` and `PATCH .../campaigns/:id/visibility`, previews included.
- FAQs: `GET/POST /api/admin/faqs`, `PATCH/DELETE /api/admin/faqs/:id`. Confirm on delete.

### 5.13 Reports, History, Settings
- **Reports:** **[VERIFY]** which data the current page uses. Keep it working after pagination (6.4). Never add INR to USD without labelling it a converted estimate.
- **History:** `GET /api/admin/activity` (Brand and Clipper signups only) and `GET /api/admin/audit-logs` with filters for actor, action, entity and date.
- **Platform settings:** `GET/PATCH /api/admin/settings`. Group into Currency, Verification, Withdrawals, Registration, Announcement. Verification days cannot be set below 7, in Zod and in the UI.
- **Access:** current read-only Admin list from `GET /api/admin/users`. Do not invent sub-roles or in-app Admin invitations; elevation stays with `ADMIN_EMAILS`.

## 6. Frontend changes

1. **Modularise:** move pages one at a time from `AdminWorkspace.tsx` into `src/components/admin/` (`AdminShell`, `adminRoutes.ts`, `pages/`, `components/`). Move first, verify identical behaviour, then improve.
2. **URL sync:** `adminRoutes.ts` maps path ↔ page and ID. Integrate with the existing `popstate` handling in `src/App.tsx` so `/app/...` is never treated as a public page. Refresh, Back, Forward and signed-out deep links (return after `/admin/login`) must work. Plain `/app` still works. **[VERIFY]** the server returns `index.html` for deep `/app/*` paths in dev and production. Brand and Clipper URL sync is optional.
3. **Code split:** `React.lazy` for the three workspaces; replace `__dirname` in `vite.config.ts`.
4. **Pagination:** UI for campaigns, users, ledger and audit logs. On the server add optional `page`, `pageSize` (max 100) and filters. **Without `page`, return exactly today's response**, so Reports, pickers and other consumers keep working.

## 7. Mandatory backend changes

### 7.1 Seven-day guard
Add a pure `getFinalizeEligibility` to `src/lib/domain.ts` and call it in `POST /api/admin/submissions/:id/finalize` inside the transaction after the row lock.
- Required days = `max(7, configured verificationWindowDays)`. **[VERIFY]** whether that setting is per platform or per campaign, and how day numbers are capped.
- **[DECISION]** Require both: distinct snapshot `dayNumber` for every required day, and that many days elapsed since submission. **No override.**
- Failure: 409 with `missingDays`, nothing written. Also reject status `flagged`, `rejected`, `verified` or `paid`.
- Snapshot route: reject duplicate or out-of-range day numbers.
- Before shipping, report how many in-flight submissions this blocks and whether missed days can be recorded. Do not backfill invented view counts. Leave already verified records untouched.

### 7.2 One publish rule
Add `canPublishCampaign` to `domain.ts`: status in `approved | paused | completed` and `paymentTypeNeedsReview === false`. Use it in both the decision and visibility routes, and any other path that can set `published`. Nothing leaves `archived` through these routes. **[VERIFY]** whether a distributed pool campaign can be republished; report it to me.

### 7.3 Payout ledger entry
**[DECISION]** In the `confirm_paid` transaction insert a `withdrawal_paid` row with amount `0.00`, same user, currency and `withdrawal_id`. The hold already debited the balance, so balances must not move. Check that no query counts rows in a way a zero row would distort. No historical backfill.

### 7.4 Upload safety
- Require allowed extension **and** MIME (`||` rejection); remove `application/octet-stream`. Test the formats Brands really upload.
- Check campaign existence, ownership and status **before** Multer runs.
- Delete the file on every failure path.
- Brands cannot add or delete assets on `completed` or `archived` campaigns (upload, link, delete). Admin still can, with an audit log.

### 7.5 Duplicate clip URLs
Add `canonicalizeVideoUrl` to `domain.ts` (YouTube `youtu.be`, `watch?v=`, Shorts; Instagram; TikTok; X; tracking parameters, trailing slashes). Keep the parts that identify the video. In `POST /api/clipper/submissions`, compare the canonical new URL with canonicalized existing URLs for that campaign, serialised by locking the campaign row, and store the canonical form for new rows. Do not rewrite old rows; report existing duplicates.

### 7.6 Announcement
Render a dismissible bar in `PublicPages.tsx` (from `GET /api/public/stats`) and the `/app` shell (from `/api/auth/me`) when non-empty. Plain text only.

### 7.7 Persistent storage (required before real-money launch)
Move footage and banners to Google Cloud Storage behind a small storage module. Keep existing route URLs and authorisation; downloads use short-lived signed URLs or streaming, and keep the download count. Keep type and size checks. Ask me for bucket and credentials first; never hard-code them. The audit found both folders empty, so report DB rows that point to missing files. Also confirm PostgreSQL uses TLS or the Cloud SQL Auth Proxy (`ssl: false` today).

## 8. Database changes

No new tables, columns or status values are required. Inspect the migration workflow, then propose SQL for review:
- Indexes: `wallet_transactions(user_id, currency)`, `submissions(campaign_id, status)`, `submissions(clipper_id)`, `audit_logs(entity_type, entity_id)`, `audit_logs(created_at)`, `campaigns(status, featured)`, `verification_snapshots(submission_id, day_number)`.
- Partial unique index on `wallet_transactions(submission_id) WHERE tx_type = 'earning_credit'`. Run a duplicate-check query first; if rows exist, stop and report. **[VERIFY]** that pool distribution never legitimately writes two such rows per submission.
- Fix the status comment in `schema.ts` to include `archived`.

## 9. Permissions

| Caller | `/api/admin/*` | `/api/brand/*` | `/api/clipper/*` | Admin UI |
|---|---|---|---|---|
| Signed out | 401 | 401 | 401 | Admin login |
| Clipper | 403 | 403 | Own data | Access denied |
| Brand | 403 | Own campaigns only | 403 | Access denied |
| Suspended | 403 | 403 | 403 | Blocked |
| Admin | Allowed | Allowed (current behaviour) | Allowed (current behaviour) | Allowed |

- Every existing and new Admin route uses `requireAuth` and `requireRole` for admin. Produce a table proving it for all of them.
- Keep `verifyIdToken`, the verified-email requirement for elevation, and role locking after onboarding.
- **[VERIFY]** `POST /api/campaigns/:id/join` and the asset download route enforce join or ownership.
- Every Admin mutation calls `writeAuditLog` with actor, action, entity and reason. No secrets or payout details in metadata.
- **[VERIFY]** whether an Admin can submit clips through the workspace switcher and then verify or pay their own submission. Report it; do not change it without my approval.

## 10. Implementation sequence

| Phase | Work | Gate before continuing |
|---|---|---|
| 0 | Inspect only. Read the files in Section 2, answer every **[VERIFY]**, record baseline test output and current API response shapes. | I approve the findings |
| 1 | Add pure rules and unit tests in `domain.ts` (no wiring) | Tests pass |
| 2 | Wire 7.1, 7.2, withdrawal transition guard, delete and user-edit guards | Financial tests pass |
| 3 | 7.3, 7.4, 7.5 | Upload and ledger tests pass |
| 4 | Database indexes (8) | I approve SQL; backup exists |
| 5 | Admin shell, URL sync, new sidebar, existing pages unchanged | Every old page reachable |
| 6 | Extract and improve pages in order: Dashboard, Campaign Review, Campaigns, Brands, Clippers, Footage | Each page verified before the next |
| 7 | Verification, Fraud, Withdrawals, Pool Payouts, Transactions | Money tests rerun |
| 8 | Website, FAQs, Support, Reports, History, Settings, 7.6, pagination | Full matrix |
| 9 | 7.7 storage, code split | Upload and download round trip survives a redeploy |

One phase per change set, so each can be reverted alone.

## 11. Testing

**Every phase:** `npm run lint` (baseline 0 errors), `npx --yes tsx --test src/lib/domain.test.ts` (baseline 6/6), `npm run build`, the 13 public routes return 200, protected routes return 401 without a token.

**New unit tests:** finalize eligibility (6 checkpoints fails, 7 passes, duplicate days fail, 7 checkpoints before 7 days elapsed fails, setting below 7 still needs 7); publish rule across every status and the review flag; URL canonicalisation including two different videos staying different; withdrawal transitions.

**Workflow tests** on a non-production database with one Admin, two Brand and two Clipper test accounts:
1. Campaign (both types): draft → submit → reject with reason → resubmit → approve → publish → pause → republish → archive. Direct publish from draft or pending fails on both endpoints.
2. Change request and deletion request: approve and reject each.
3. Join → download → submit → URL variant rejected.
4. Snapshots days 1–6: finalize returns 409 with no ledger row. Full 7: one credit; repeat call adds nothing; budget and per-clip caps hold.
5. Flag → hold → clear → verify; flag → reject gives no credit.
6. Pool proportional and rank-based: preview equals distribution; second distribution fails; View Type cannot be distributed.
7. Withdrawal INR and USD: hold → approve → processing → paid (UTR, one zero ledger row, balance unchanged) and hold → reject (one refund). Concurrent and repeated actions fail safely.
8. Uploads: valid video passes; bad extension, bad MIME, octet-stream and wrong owner fail and leave no file.
9. Admin UI: every sidebar item, refresh and Back on each detail URL, empty and error states, 375 / 768 / 1280px, light and dark.
10. Brand and Clipper: every tab still loads and works.
11. Permissions: each row of Section 9.

You may not be able to complete Google Sign-In or live uploads yourself. Where you cannot, give me exact click-by-click steps with expected results and mark them **NOT TESTED**. Never report an unrun test as passed.

## 12. Optional (only after everything above, and only if I ask)

- Brand draft-edit and change-request forms in `BrandWorkspace.tsx` using the two existing endpoints. Recommended first among these, since Admin change-request review depends on it.
- Split `server.ts` into route modules.
- Rate limiting, structured logging, error monitoring, integration and Playwright tests.
- Show live public stats from `GET /api/public/stats`.
- Delete `AdminCampaignDetailModal.tsx` and `POST /api/auth/onboard` after re-confirming zero usage.
- Move `DEFAULT_ADMIN_EMAILS` to environment only (set `ADMIN_EMAILS` in production first to avoid lockout); stop `optionalAuth` writing to the DB on public reads.
- Fix the `/login` onboarding edge case; add `frame-ancestors 'self'`.

Out of scope: automated view scraping, payment gateway payouts, fraud scoring.

---

**Begin now with Phase 0 only. Change no files. Report your findings and stop.**
