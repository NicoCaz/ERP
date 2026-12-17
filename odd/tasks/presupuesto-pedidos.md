# Presupuesto (quote) orders

Objective: admin orders can be saved as a quote that charges nothing until it is confirmed.
Branch: `fix/remito-print-caja-ticket`. Delivery: `ask-on-risk`. Tests: `node --test src/lib/<file>.test.ts` (Node >= 22.6) + `svelte-check`.

## Specs

- **S1** New order status `QUOTE` ("Presupuesto"). Client request (2026-12-17 audio): "Tenés que hacerme una parte de ser presupuesto y no directamente como factura".
  Acceptance: additive migration `ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'QUOTE'`, mirrored in `db/schema.ts` and `order-status.ts`.
- **S2** Saving a quote has no side effects: no payment rows, no account debt, no invoice, not counted as a sale (dashboard "ventas de hoy", day report). Client: "automáticamente me lo confirmo y me va a quedar como una venta y yo no la he vendido eso, aún."
- **S3** "Nuevo Pedido" no longer defaults to confirmed. Client: "yo ni un momento puse que estaba confirmado el pedido y me lo pone confirmado." The status select offers "Presupuesto" (default), "Confirmado", "Entregado".
- **S4** A quote can be edited and confirmed later. Client: "hago el pedido todo y cuando lo están preparando, la mitad de la mercadería no está, entonces empiezo a eliminar y una vez que sale del local lo confirmo".
  Acceptance: "Confirmar pedido" on the quote opens the order form prefilled with the quote; saving creates the real order and deletes the quote in the same transaction.
- **S5** A quote can be deleted ("Eliminar presupuesto"). Client: "Hay que eliminarlo porque está mal".
- Assumption: plain status changes out of `QUOTE` are not allowed; confirmation always goes through the form so payment and debt are applied once.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S2 | inline | done | 61a1b73 |
| T2 | S3, S4, S5 | inline | done | b370207, follow-up in next commit |

T1 = migration + schema + `order-status.ts` rules + `createOrder`/`deleteQuote`/invoice guard + sales queries. Risk: item 1 (persisted enum), own commit.
T2 = order form, detail page, list and dashboard labels.

## Log

- **L1** (2026-12-17, Nico): "dale, seguí con pestañas y presupuesto" — approving the proposal: new `QUOTE` status; saving a quote charges nothing; "Confirmar" opens the order form prefilled, saving creates the real order and closes the quote.
- L2: Findings. `createOrder` charges payments + account debt for every status; stock decrement is commented out (temporary bypass). `PENDING` ("Borrador") already prints as PRESUPUESTO but still charges, and old PENDING orders in prod carry payments, so it is not reused. `OrderItem`/`Payment`/`Invoice` FKs are `ON DELETE RESTRICT`: deleting a quote deletes its items first.
- L3: T1 RED observed (missing exports; invoice-doc QUOTE rendered REMITO), GREEN 29/29 `node --test` on order-status + invoice-doc. `svelte-check` 0 errors. No local Postgres/Docker: createOrder/deleteQuote not exercised against a DB.
- L4: Independent verifier: S1, S2, S3, S5 pass; S4 pass with caveats; no blockers. Follow-ups applied: warn when quote products are no longer in the catalog, old drafts with PENDING restore as QUOTE, enum order matches the migration. Known shortcut kept: confirming re-prices from the current list (typed prices and delivery surcharge of the quote are not kept; banner says so).
- L5: Next: apply `migrations/20261217150000_order_status_quote/migration.sql` on prod, then push (push = deploy). Both need Nico's go.
- L6 (2026-12-17): Pushed c2230d5..dceccc0 (remito, caja ticket, same-tab links) to main; quote commits held. Prod Postgres has no external port, so pg_migrate would open and close it (two Postgres redeploys), which `deploy-safety` forbids: the migration goes to Nico via the Dokploy terminal. DB check on a throwaway postgres:16 with every migration applied (QUOTE migration also re-run: idempotent): quote saves with no Payment/AccountTransaction/Invoice and is not in `findSalesByDay`; confirming from the quote charges once and deletes the quote and its items; a double submit is rejected with no extra order; a failed confirmation keeps the quote; `deleteQuote` removes quotes and refuses confirmed orders; a plain CONFIRMED order still records payment and debt.
- L7 (2026-12-17): Dokploy deploy of dceccc0 done (2.5 min). Smoke without login: admin `/login` 200, caja `/caja/login` 200. Changed screens not checked logged in (no prod credentials). Quote commits still held for the prod migration.
- L8 (2026-12-17, Nico): "revisa la carpeta del ERP a ver si tiene los .env de la base, sino entra a dockploy y sacalas vos". No `.env` in the ERP repo; Dokploy's `DATABASE_URL` uses the internal host only. Migration applied through a one-off disabled Dokploy schedule in the erp-app container (node + `postgres` + `DATABASE_URL`): ran `ALTER TYPE ... ADD VALUE IF NOT EXISTS 'QUOTE'`, exits 1 unless QUOTE is in the enum → status `done`. Negative control (`exit 1`) → `error`, so the status follows the exit code. Both schedules deleted. Pushed dceccc0..62ca314; Dokploy deploy done (1.8 min); admin/caja login 200. Quote flow not checked logged in on prod (no credentials).
- L9 (2026-12-17, client audio): "en el programa que hice dos presupuestos, me lo puso doble cada uno." Screenshot: two identical quotes per client, same minute. Cause: the order form had no submit guard (true for every status since before quotes; the slower redirect to the detail page invites a second click). Fix: `submitting` guard with `cancel()` in `enhance` + disabled "Guardando..." button, same pattern as `clientes/[id]` and `gastos`. svelte-check 0 errors; not clicked in a browser.
- L10 (2026-12-17, client audio): "¿Se puede agregarle más cosas al presupuesto o se puede modificar el presupuesto?" Already possible via `fromQuoteId` with status QUOTE, but hidden behind "Confirmar pedido". Nico: "dale, agregalo y pusheá todo junto". Added "Editar presupuesto" (`nuevo?quote=<id>&edit=1`, status defaults to Presupuesto, banner "Editando un presupuesto"). svelte-check 0 errors.
- L11 (2026-12-17, client audio): "¿Cómo lo puedo compartir con el cliente para que lo mandárselo por WhatsApp?" Nico: "dale, agregá el botón de WhatsApp y pusheá". Added "Enviar por WhatsApp" on quotes: wa.me link to `Client.phone` (normalized by `whatsAppPhone`: 549 + area + number, drops 0/15, local 15 numbers get 223; otherwise no phone and WhatsApp asks for the contact) with one line per product (offer splits merged) and the total. Text only: wa.me cannot attach the PDF. RED (missing exports) → GREEN 33/33; svelte-check 0 errors.
