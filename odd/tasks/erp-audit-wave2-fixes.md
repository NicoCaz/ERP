# ERP audit wave 2 fixes

Objective: apply the wave-2 audit fixes (cash session concurrency, stock/ledger locks, auth hardening, OpenObserve observability) plus the wave-2 visual fixes. Repo `NicoCaz/ERP`, baseline `main@bdf8ae3`. Test runner: `node --test` from `apps/erp-frontend`. Run `/db-migrate erp` (migration `20261218220000_audit_wave2_cash_auth`) in production before push.

## Specs

W2-S1. Idempotent migration (no `CONCURRENTLY`): unique partial index `CashSession_open_channel_caja_key` on `("channel", "cajaNumber") WHERE "status" = 'OPEN'`, `User.tokenVersion INTEGER NOT NULL DEFAULT 0`, and indexes on `CashSession.openedAt`, `CashMovement.createdAt`, `DeliveryRoute.date`, `Order.orderNumber`. Drizzle `users.tokenVersion` mirrors it.
W2-S2. Cash session concurrency: `open` validates amount/register and maps `23505` on `CashSession_open_channel_caja_key` to `409 CASH_SESSION_ALREADY_OPEN`; `createMovement` and `close` lock the OPEN session `FOR UPDATE`, reject a stale `sessionId` (`409 CASH_SESSION_MISMATCH`); `close` recomputes the expected cash and rejects a stale `expectedCash` (`409 CASH_SESSION_CHANGED`); `cancelMovement` and `expenseService.cancel` lock `CashSession` → `CashMovement` → `Expense`. Amounts are finite, exact cents and `<= 9_999_999_999.99`.
W2-S3. Stock and ledger locks: `decrementStock` reads `Inventory` `FOR UPDATE` and keeps the conditional deduction rule; `incrementStock` sorts by `productId`, initializes missing rows with `ON CONFLICT DO NOTHING` and locks them; `adjustStock` supports atomic target mode with `expectedStock` (`409 STOCK_CONFLICT`, `400 NO_STOCK_CHANGE`); ledger locks `Client` with `FOR NO KEY UPDATE`; purchases endpoint preserves `BusinessError` status. User rule: "NEVER deduct stock when `stock <= 0` or missing `Inventory` row, NEVER let POS/order sales drive stock below `0`, and NEVER block sales for zero stock."
W2-S4. Auth hardening: `/mayorista` admin view requires `ADMIN_ROLES` and sends `cache-control: no-store` / `referrer-policy: no-referrer`; JWT carries `tv` (token version), persistent tokens expire in `30d`, password change or deactivation increments `tokenVersion`; `App.Error` gains optional `code` / `requestId`.
W2-S5. OpenObserve observability (stream `erp`): optional env vars, strict allowlist sanitizer, bounded batched sender (no-op without credentials), `requestId` per request, 5xx/409/slow events, sanitized `handleError`, explicit degradation events (public catalog `503`, ARCA `ERROR`, caja `sessionError`), authenticated client error ingestion.
W2-S6. Unit tests for the sanitizer and the cash session guards.
W2-V1..W2-V5. Visual fixes owned by the visual agent (T2); see its report.

## Tasks

- T1 Core W2-S1–W2-S6 — core agent (`claude/claude-opus-5-5`, `NicoCaz/erp-wave2-core`) — inline — done, pending review (commits `76a8673` W2-S1, `d02efe5` W2-S2/S3, `f49427c` W2-S4, plus the W2-S5/S6 commit that carries this entry)
- T2 Visual W2-V1–W2-V5 — visual agent — pending
- T3 Review — independent reviewer — pending

## Log

L1 (2026-12-18) User: "dale, con la misma logica de la ola anterior avanza con la segunda ola"
L2 (2026-12-18) Core agent (T1): implemented W2-S1–W2-S6 in four commits. Checks: `node --test src/lib/*.test.ts` 154/154 pass; `check-pos-invoicing.mjs` ok; `check-day-report.mjs` ok; `svelte-check` 0 errors / 18 warnings (same 2 files as baseline); `vite build` ok. Deviations: `apps/erp-frontend/.env.example` not edited (local permission settings deny reading or writing `.env*` files), so the OpenObserve placeholders are documented in `env.ts` only; the product page accepts `expectedStock` but the form field lives in a `.svelte` file owned by the visual agent (T2), so until T2 sends it the adjustment is atomic but not stale-checked; the close/movement endpoints accept `sessionId`/`expectedCash` but `pos.service.ts` (T2) must send them for the 409 checks to fire. Pending: production pre-check for duplicate OPEN sessions per (channel, cajaNumber) before `/db-migrate erp` (`20261218220000_audit_wave2_cash_auth`), real Postgres concurrency tests, OpenObserve credentials in the deploy env.
