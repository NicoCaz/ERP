# Audit fixes: remaining caja, mayorista and ofertas items

Objective: fix the remaining items of the 2026-12-10 el-socio audit (groups 4 and 6). Branch: main (local commits; push on operator request). Test runner: `node:test` via `cd apps/erp-frontend && node --test-reporter=tap <file>` (no vitest, Zod 3.25).

## Specs

S1. Caja local: a transient DB error while loading the active cash session must not be shown as "no session" (which wipes the ticket in progress and shows "Abrir Caja"). `routes/caja/(local)/+page.server.ts:25` uses `getActive().catch(() => null)`; the page reloads on window focus (`+page.svelte:563`).
S2. Caja distribuidora finds every client, not only the first 200 (`routes/caja/distribuidora/+page.server.ts:20` loads `findAll({ limit: 200 })` and filters in the browser).
S3. Mayorista "Compartir enlace" copies a link that works for the client: today it copies `window.location.href`, which lacks the `?key` when an admin is logged in, so the client gets 403 (`routes/mayorista/+page.svelte:57`, `+page.server.ts:10`, `getWholesaleShareKey()`).
S4. Ofertas: on edit, the auto-generated promo name follows buy/pay changes (`catalogo/ofertas/[id]/+page.svelte:61` starts with `promoNameManuallyEdited = true`); switching mode on "nueva" does not carry the promo name into combo/scale names (`nueva/+page.svelte:37,49`).
S5. Ofertas scale mode saves what the table shows, not the half-filled inputs (`[id]/+page.svelte:166-175`); Enter in combo/scale quantity inputs adds the line instead of submitting the whole offer (`nueva/+page.svelte:427,505` and `[id]`); a scale or FIXED combo at $0 is rejected client- and server-side (`nueva/+page.svelte:65,514`, `+page.server.ts:83`).

## Tasks

- T1 S1 — delegated (parallel unit A) — pending
- T2 S2,S3 — delegated (parallel unit B) — pending
- T3 S4,S5 — delegated (parallel unit C) — pending

Route evidence: 3 independent units, disjoint edit surfaces, launched together (Writer trigger a).

## Log

L1 (2026-12-10) User: "Seguí con los pendientes de la auditoría". Stock decrement decision for wholesale orders (orders.ts:151) is still open with the user and out of scope here.
