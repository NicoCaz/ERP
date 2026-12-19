# Local checkout prices and credit

Implementation requested by operator. L2. Branch feature/caja-precios-deudas.

Cashiers need to record different selling prices, variable amounts and credit separately. Generic manual adjustments cannot attribute stock or debt.

- [x] Keep the catalog item and stock movement. Allow a higher final unit price or reset, store original price, surcharge, reason and cashier. Apply the surcharge once after offers, separately from card fees.
- [x] Use distinct stable products for Queso and Salame. Enter the amount per portion and aggregate sales by product without inferring grams from money.
- [x] Allow full or partial ACCOUNT payment for an identified customer only. Reuse ledger charges. Show outstanding amount separately in the ticket and session summary.
- [x] Record later cash payment in the active session and customer ledger atomically. Never count it as another sale.
- [x] Test a 10000 sale with 6000 cash and 4000 credit. Closing cash increases by 6000. Collecting 4000 the next day increases that session by 4000, clears the debt and leaves sales unchanged. Check retries, cancellations, competing collections and closed sessions.

Plan: verify schema and add migration where necessary, update POS validation and transaction handling, then cart, ticket and session reports. Run targeted tests and local type checks. Production requires separate authorization.

Risk: double counting collections, recording anonymous debt or changing promotional totals on retries.

## Local verification

- 79 scoped tests passed, plus check-caja-api, check-pos-debts, check-day-report, check-historical-reconciliation and check-pos-invoicing. Svelte check passed.
- PostgreSQL 16 disposable database, full migration history with 20261219140000_caja_precios_deudas applied twice. Real checkout and receipt replay, stock 10 to 9, item 5000 plus 500 increase, Queso 2000 and Salame 2500. Mixed sale 6000 cash and 4000 credit. Duplicate concurrent collection credited once. Historical reports for separate dates showed zero difference on each day.
- Two different Queso portions on full credit (2000.50). Competing collections of 1500 with different keys left 500.50 pending, closing cash 1500.
- Existing customer ledger is shared. Portions are non-stock and carry no cost estimate. No historical data reclassification. Production migration and release pending.
