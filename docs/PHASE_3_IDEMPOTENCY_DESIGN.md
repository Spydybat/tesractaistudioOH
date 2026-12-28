# Phase 3 — Idempotency Design & SQL Specification

**Status:** Document only. **Not applied** to `src/db/schema.ts`, API routes, frontend forms, or any database in this project.
**Other Phase 3 items:** Sections 7.3 (`withdrawal_paid` `0.00` ledger row), 7.4 (strict upload safety + brand `completed`/`archived` lock + audit logs), and 7.5 (`canonicalizeVideoUrl` duplicate check inside locked campaign transaction) are already implemented. Phase 4 has **not** started.

---

## 1. Endpoints Covered

1. `POST /api/admin/wallet/adjust` (`server.ts`) — frontend form in `src/components/AdminWorkspace.tsx` (`handleWalletAdjust`)
2. `POST /api/clipper/withdrawals` (`server.ts`) — frontend form in `src/components/ClipperWorkspace.tsx` (`handleWithdrawal`)

---

## 2. Approved Rules

1. **Lookup order inside transaction:**
   After locking the relevant `users` row with `FOR UPDATE`:
   - `POST /api/admin/wallet/adjust`: lock target user row (`users.id = parsed.data.userId`), look up `wallet_transactions` by `(created_by_id = admin.id, idempotency_key = key)` **before** any balance/negative-balance or other business check.
   - `POST /api/clipper/withdrawals`: lock requesting user row (`users.id = user.id`), look up `withdrawal_requests` by `(user_id = user.id, idempotency_key = key)` **before** any minimum-withdrawal, balance, or other business check.
   - If a row exists and `request_hash` matches → return the original record (no duplicate insert, no duplicate `withdrawal_hold`, no duplicate audit log or notification).
   - If a row exists and `request_hash` differs → return **`409 Conflict`**.

2. **Database backstop & retry-read rule:**
   Keep the PostgreSQL partial `UNIQUE` indexes as a hard concurrency backstop.
   If an `INSERT` throws PostgreSQL error code `23505` matching the specific idempotency index name (`wallet_transactions_creator_idempotency_unique_idx` or `withdrawal_requests_user_idempotency_unique_idx`), let the failed transaction **roll back**, then **read the committed row in a new transaction** (`db.transaction` / fresh query) and compare `request_hash`:
   - Matching hash → return original record.
   - Different hash → return `409 Conflict`.

3. **Canonical request hashing (normalised amounts):**
   Compute SHA-256 over a canonical JSON payload with sorted keys. Always normalise monetary amounts to fixed 2-decimal strings before hashing (so `500`, `"500"`, `500.0`, and `"500.00"` all produce the same hash):
   - `normalizeMoneyAmount(value)` → `(Math.round(Number(value) * 100) / 100).toFixed(2)` (avoiding `-0.00` → `'0.00'`).
   - `POST /api/admin/wallet/adjust` hash fields: `{ userId, currency, amount: normalizedAmount, referenceNote: trimmedNote }`.
   - `POST /api/clipper/withdrawals` hash fields: `{ userId, currency, amount: normalizedAmount, payoutMethod, upiId, bankAccountName, bankAccountNumber, bankIfsc: uppercasedIfsc, bankName }`.

4. **Frontend form wiring (same change as backend):**
   - Generate a UUIDv4 `Idempotency-Key` header per distinct submission intent in both `AdminWorkspace.tsx` (wallet adjust modal) and `ClipperWorkspace.tsx` (withdrawal form).
   - Keep the key **unchanged** if the user retries the same unchanged request after a network error or `503`.
   - Reset/generate a fresh key only after a successful response (`200`/`201`) or when the user modifies form fields / opens a new adjustment intent.
   - Require `Idempotency-Key` header (8–128 chars, trimmed) on both routes.

5. **Required Test Matrix:**
   1. Retry after success with the same `Idempotency-Key` and identical payload → returns original record; exactly **1** DB row (and for withdrawals, exactly **1** `withdrawal_hold` row).
   2. Retry after the balance has been used up with the same `Idempotency-Key` → still returns original record (proves lookup happens **before** balance/minimum checks).
   3. Two concurrent identical requests with the same `Idempotency-Key` → both resolve cleanly to the same record; exactly **1** DB row created.
   4. Same `Idempotency-Key` with a different amount (or different payload field) → **`409 Conflict`**.
   5. Two **different** `Idempotency-Key` values for the exact same amount (and e.g. `500` vs `500.00` tested for hash equality under the same key) → **both** intentional requests succeed and create **2** rows.

---

## 3. Proposed Drizzle Schema Changes (`src/db/schema.ts` — NOT Applied Yet)

Requires `sql` imported from `'drizzle-orm'`.

### `withdrawalRequests`
```ts
export const withdrawalRequests = pgTable(
  'withdrawal_requests',
  {
    // ... existing columns unchanged ...
    idempotencyKey: text('idempotency_key'),
    requestHash: text('request_hash'),
  },
  (table) => [
    uniqueIndex('withdrawal_requests_user_idempotency_unique_idx')
      .on(table.userId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
  ],
);
```

### `walletTransactions`
```ts
export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    // ... existing columns unchanged ...
    idempotencyKey: text('idempotency_key'),
    requestHash: text('request_hash'),
  },
  (table) => [
    uniqueIndex('wallet_transactions_creator_idempotency_unique_idx')
      .on(table.createdById, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL AND ${table.createdById} IS NOT NULL`),
  ],
);
```

---

## 4. SQL Migration (Run Only After Confirming Instance & Database)

Replace `'REPLACE_WITH_VERIFIED_TEST_DB_NAME'` with the confirmed isolated database name before executing (never run against an unverified instance).

```sql
BEGIN;

DO $$
BEGIN
  IF current_database() <> 'REPLACE_WITH_VERIFIED_TEST_DB_NAME' THEN
    RAISE EXCEPTION 'Wrong database: % (expected REPLACE_WITH_VERIFIED_TEST_DB_NAME)', current_database();
  END IF;
END $$;

ALTER TABLE "withdrawal_requests"
  ADD COLUMN IF NOT EXISTS "idempotency_key" text,
  ADD COLUMN IF NOT EXISTS "request_hash" text;

CREATE UNIQUE INDEX IF NOT EXISTS "withdrawal_requests_user_idempotency_unique_idx"
  ON "withdrawal_requests" ("user_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

ALTER TABLE "wallet_transactions"
  ADD COLUMN IF NOT EXISTS "idempotency_key" text,
  ADD COLUMN IF NOT EXISTS "request_hash" text;

CREATE UNIQUE INDEX IF NOT EXISTS "wallet_transactions_creator_idempotency_unique_idx"
  ON "wallet_transactions" ("created_by_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL AND "created_by_id" IS NOT NULL;

COMMIT;

-- Read-only verification (expect 4 column rows and 2 index rows)
SELECT current_database() AS db, table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('withdrawal_requests', 'wallet_transactions')
  AND column_name IN ('idempotency_key', 'request_hash')
ORDER BY table_name, column_name;

SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'withdrawal_requests_user_idempotency_unique_idx',
    'wallet_transactions_creator_idempotency_unique_idx'
  )
ORDER BY tablename, indexname;
```
