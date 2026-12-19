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

- T1 Core W2-S1–W2-S6 — core agent (`claude/claude-opus-5-5`, `NicoCaz/erp-wave2-core`) — inline — in progress
- T2 Visual W2-V1–W2-V5 — visual agent — pending
- T3 Review — independent reviewer — pending

## Log

L1 (2026-12-18) User: "dale, con la misma logica de la ola anterior avanza con la segunda ola"
