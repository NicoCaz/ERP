# Audit fixes: money/stock correctness + double submits

Objective: fix groups 1 and 2 of the 2026-12-10 el-socio audit. Branch: main (local commits, push only on operator request). Delivery: ask-on-risk. Test runner: vitest scoped per file (`npx vitest run <file>`), pure functions only (no DB test infra).

## Specs

S1. Reports and employee payments use Argentine day bounds, not UTC (`lib/server/reports.ts:16-17`, `lib/server/cash-session.ts:216-217`, default `from` in `reportes/+page.server.ts:8-10`). Reuse `argentineDayRangeUtc` / `todayInArgentina` from `$lib/pos-invoicing`.
S2. Period totals and day totals use the same order-status criteria (`reports.ts:15` vs `reports.ts:90`). Assumption: CONFIRMED + DELIVERED (period criteria) is the source of truth.
S3. Inventario valorizado total covers all products, not the first 500 (`valorizado/+page.server.ts:5`; use `totalCostValue` from `inventory.ts:256`).
S4. Gastos "Total activo" is not a page-only sum shown as a global total (`gastos/+page.svelte:28-36`).
S5. A blank "Precio Minorista *" is rejected, never saved as $0 (`catalogo/productos/product-form.ts:12`).
S6. Margin calculator cannot produce Infinity or negative prices (`catalogo/productos/[id]/+page.svelte:32`), and Enter inside it does not submit the product form.
S7. Stock adjustment: avg cost is only sent when the user edited it; adjust + avg cost run in one transaction; direction (ingreso/egreso) is explicit so typing 5 for a loss does not add stock (`inventario/ajuste/*`, `lib/server/inventory.ts`).
S8. Caja local: Enter does not add from stale search results; after qty-stepper / remove actions focus returns to search so the scanner Enter does not re-press `+` (`routes/caja/(local)/+page.svelte:138-149,551-555,822-824`, `qty-stepper.svelte`).
S9. Caja distribuidora edited unit price is rounded to 2 decimals and the payment amount is rounded (`routes/caja/distribuidora/+page.svelte:92,137`).
S10. No double registration on double click / double Enter: cliente pago (`clientes/[id]`), Facturar (`ventas/pedidos/[id]`, plus server guard so two concurrent requests cannot issue two invoices), compras/nuevo (also keep rows on server failure), ajuste, gastos (form resets after success), caja retiro (`caja-movement-modal.svelte:64`), cierre de caja (`caja-close-modal.svelte`).

## Tasks

- T1 S1,S2,S4 + gastos part of S10 — delegated (parallel unit A) — pending
- T2 S3,S7 + compras/ajuste part of S10 — delegated (parallel unit B) — pending
- T3 S5,S6 — delegated (parallel unit C) — pending
- T4 S8,S9 + caja retiro/cierre part of S10 — delegated (parallel unit D) — pending
- T5 cliente pago + Facturar part of S10 — delegated (parallel unit E) — pending

Route evidence: 5 independent units, disjoint edit surfaces, each several files; launched together (Writer trigger a). Parent owns git and the final seam check.

## Log

L1 (2026-12-10) User: "Dale, arrancá por el 1 y el 2" — groups 1 (money/stock silently wrong) and 2 (double submits) from the consolidated audit.
