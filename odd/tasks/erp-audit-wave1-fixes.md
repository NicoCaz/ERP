# ERP audit wave 1 fixes

Objective: apply the wave-1 audit fixes (conditional stock, B2B order validation, idempotent checkout, pagination/filters, N+1, public catalog) plus the visual fixes. Repo `NicoCaz/ERP`, base `main@d239b09`. Test runner: `node --test` from `apps/erp-frontend`. Run `/db-migrate erp` (migration `20261218203000_audit_wave1_indexes_idempotency`) in production before push.

## Specs

S1. Conditional stock on sales and safe cancel. `posService.createSale` and `orderService.createOrder` (only when `charges === true`, never on `QUOTE`) deduct only `isStockManaged` products that have an `Inventory` row with `quantity > 0`, deducting `Math.min(inv.quantity, item.quantity)`; no error and no `SALE` movement otherwise. `cancelOrder` restores only the quantities recorded as `StockMovement` `type = 'SALE'` with `reference IN ('order:' + id, 'pos-sale:' + id)`; nothing when there are none. User rule (L2): "todavia no se cargo correctamente el stock de los productos por lo que no podemos descontar lo que no sabemos que tenemos, por eso esta deshabilitado, lo que podemos hacer es habilitarlo unicamente para productos que si tengamos stock."
S2. `ventas/pedidos/nuevo` validation and permissions: `ADMIN` blocked in `actions.default` too; `cartJson` validated with Zod; `withBalance: false` for the client list. `orders.ts` rejects inactive/missing products, non-integer quantities, `unitPrice <= 0` (`INVALID_UNIT_PRICE`) and `total <= 0` when charging. Page: non-zero initial price, inline 2-step "Vaciar", layout fixes.
S3. Idempotent migration (no `CONCURRENTLY`) adding `Order.clientRequestId` + unique partial index and the missing indexes; `clientRequestId` idempotency in `createSale`/`createOrder` (including the `23505` race); full Zod validation of `/caja/api/pos/sales`; 15 s client timeout mapped to "No se confirmó la respuesta del servidor. Revisá Tickets (F5) antes de reintentar."; cart protections in both registers (`beforeunload`, F-key `preventDefault`, `??` default surcharge, `sessionError`/`knownSession` in Distribuidora).
S4. Pagination primitives and real date validation: safe `listParams`, accessible `Pagination`, calendar-valid `isIsoDate` + `daysBetweenIso`, 92-day cap in day summaries, 366-day cap and `to >= from` in reports.
S5. Pagination, filters, N+1 and light payloads: single `DISTINCT ON` balance query, order status chips + date range + `orderNumber` search, paginated valued inventory, `unassignedOnly` for logistics, current-month default for employee expenses, light `getProductOptions()`, receipts loaded on demand from `/api/inventory/receipts/[id]`, validated `from`/`to` in movements and purchases.
S6. Public catalog: `price` only from the default (retail) tier, `null` otherwise; essential DB failure returns `503` with `Cache-Control: no-store`.
S7–S11. Visual fixes owned by the visual agent (T1); see its report.

## Tasks

- T1 S7–S11 — visual agent (separate worktree) — pending
- T2 S1–S6 — core agent, inline — done (commits 1e65603 S1+S3 migration, 86f651c S2+S3 checkout, feat(lists) commit S4–S6)
- T3 review gate — reviewer agent approves or rejects T1/T2 — pending

## Log

L1 (2026-12-18) User: "Quiero que revises el ERP y busques lugares para mejorar (visuales o de funcionamiento) si existe logs de OpenObserver usalas en busqueda de errores. Lanza todos los agentes que consideres necesarios de distintos proveedores (antigravity, codex y claude) para lograr el mejor objetivo posible. busca donde podemos aplicar paginacion, filtros, etc"
L2 (2026-12-18) User: "todavia no se cargo correctamente el stock de los productos por lo que no podemos descontar lo que no sabemos que tenemos, por eso esta deshabilitado, lo que podemos hacer es habilitarlo unicamente para productos que si tengamos stock. Teniendo eso en cuenta me gustaria avanzar con los fix, para hacer eso necesito que todo lo que tenga que ver con cambios visuales se los asignes a codex astra bajo, para el resto dividilo entre un agente para codearlo y otro para revisar los cambios y aprobarlos o no"
L3 (2026-12-18) Core agent (T2): implemented S1–S6. Checks: `node --test src/lib/*.test.ts` 124/124 pass; `node scripts/check-pos-invoicing.mjs` ok; `node scripts/check-day-report.mjs` ok; `svelte-check` 0 errors (node_modules borrowed from the main checkout via a temporary symlink). Deviations: Caja Distribuidora keeps client balances (its picker shows "Saldo", so `withBalance: false` there would hide real data; the single `DISTINCT ON` query makes it cheap); the purchases page feeds the scan modal `getProductOptions()` plus `inventory` (quantity/avgCost) because the modal projects WAC from it. Pending: apply migration `20261218203000_audit_wave1_indexes_idempotency` in production before push; no DB-backed test for decrementStock/cancelOrder/idempotency (needs a real Postgres).
