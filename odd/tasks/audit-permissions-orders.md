# Audit fixes: user permissions + order/logistics state

Objective: fix groups 3 and 5 of the 2026-12-10 el-socio audit. Branch: main (local commits; push on operator request). Test runner: `node:test`, run with `cd apps/erp-frontend && node --test-reporter=tap <file>` (no vitest, Zod 3.25).

## Specs

S1. Role changes and activation are guarded server-side (`routes/(app)/usuarios/+page.server.ts:53-67`, `lib/server/users.ts:28`): only a PROPIETARIO can assign or remove the PROPIETARIO role; a user cannot change their own role or deactivate themselves; the last active PROPIETARIO cannot be demoted or deactivated.
S2. Users page shows role labels (`ROLE_LABELS`) instead of raw codes and asks for confirmation before a role change is saved (`usuarios/+page.svelte:67`). New-user password requires at least 6 characters, same as password change (`usuarios/+page.server.ts:11` vs `:16`).
S3. Order status transitions are validated in the service (`lib/server/orders.ts:235`): leaving CANCELLED is rejected, and backward moves (e.g. DELIVERED to PENDING) are rejected with a clear error. Allowed set must stay consistent with how stock and account debt are applied per status.
S4. Order detail status select does not apply on change: cancelling needs an explicit confirmation, and the select only offers valid next states (`ventas/pedidos/[id]/+page.svelte:89`).
S5. Logistics pages show action errors (`logistica/+page.svelte`, `logistica/hojas/[id]/+page.svelte` read `form` and render `form.error`).
S6. Cancelling a delivery route releases its undelivered orders (`lib/server/logistics.ts:82-99`), creating a route and assigning orders is one transaction (`logistica/+page.server.ts:77-86`), and `removeOrder` only removes orders that belong to that route (`logistics.ts:131-138`).

## Tasks

- T1 S1,S2 — delegated (parallel unit P) — pending
- T2 S3,S4 — delegated (parallel unit O) — pending
- T3 S5,S6 — delegated (parallel unit L) — pending

Route evidence: 3 independent units, disjoint edit surfaces, launched together (Writer trigger a). All touch high-risk items (security; persisted state transitions), so one independent verifier runs after.

## Log

L1 (2026-12-10) User: "Dale, arrancá con permisos y pedidos" — groups 5 (permissions) and 3 (orders/logistics) of the consolidated audit.
