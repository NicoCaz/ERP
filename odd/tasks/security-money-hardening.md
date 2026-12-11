# Security and money hardening (second-pass review, group 1)

Objective: fix group 1 of the 2026-12-10 second-pass review (security + money, code-only, no migrations). Branch: main (local commits; push on operator request). Test runner: `node:test` via `cd apps/erp-frontend && node --test-reporter=tap <file>` (no vitest, Zod 3.25).

## Specs

S1. AI chat renders model output without executing HTML: `lib/components/ai/chat-panel.svelte:131-134,363` passes `marked.parse` output to `{@html}`. Raw HTML in markdown is escaped and links only allow http(s)/mailto/tel.
S2. `/api/public/catalogo` does not publish wholesale price values (`routes/api/public/catalogo/+server.ts:59-67`). Constraint: the public site (NicoCaz/sededebebidas `public/precios.html:532`) only uses `wholesalePrice != null && > 0` to filter the wholesale mode, so the response stays compatible with that check.
S3. `/caja/api/orders` validates its body instead of passing it raw to `createOrder` (`routes/caja/api/orders/+server.ts:14`): payment amount > 0, known payment method, integer quantity >= 1, unit price > 0; `status` and `priceTierId` from the body are ignored.
S4. `/caja/api/*` derives the allowed channel from `locals.user.role` server-side and rejects a mismatched `channel`/`caja` (close, summary, sales, orders, day-report, movements and movement cancel, which also must check the movement belongs to an allowed channel).
S5. Cash close requires a finite closingCash >= 0 (`caja/api/cash-sessions/close/+server.ts:12`); close only updates a session still OPEN and fails otherwise (`cash-session.ts:65-72`); sales and movements read their session with a lock so close waits for in-flight writes (`pos.ts:73`, `cash-session.ts:109`).
S6. Cancelling an order is concurrency-safe (`orders.ts:194-231`: lock the order or conditional update; two concurrent cancels produce one credit note and one stock return). An order with an ISSUED invoice, or whose cash session is CLOSED, cannot be cancelled until a credit-note flow exists.

## Tasks

- T1 S1,S2 — inline (parent) — pending
- T2 S3,S4 + endpoint part of S5 — delegated (parallel unit A) — pending
- T3 S6 — delegated (parallel unit B) — pending
- T4 service part of S5 — delegated (parallel unit C) — pending

Route evidence: 3 independent units with disjoint surfaces launched together (Writer trigger a); T1 is small and inline. All touch high-risk items (security, persisted money state, concurrency): one independent verifier after.

## Log

L1 (2026-12-10) User: "Dale, arrancá por el grupo 1".
L2 (2026-12-10) Parent check: the public site filters the wholesale mode on `wholesalePrice > 0` but never displays the value, so S2 keeps that field truthy-compatible instead of removing it.
