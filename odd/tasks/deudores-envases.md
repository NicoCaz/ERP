# Debtors and returnable containers
Approved L2. Extend local checkout and admin on feature/caja-precios-deudas. No deployment or production data. Never commit personal records.

- [x] Search by name or alias and quick customer creation, no silent merges.
- [x] Shared ledger for money, separate signed bottle and crate counts by type. Positive means owed to store. Track time, operator, session and note.
- [x] Local cash collection via existing service only. Manual debts, returns, initial balances and admin corrections never alter physical cash. Show differences and container movements separately at close.
- [x] Admin sees outstanding, overdue, credit, uncollectible, history and audited corrections. Import Deudores.ods via explicit row review and deduplication.
- [x] Verify migration, role restrictions, partial returns, concurrent retry, distinct sales and collection accounting, import preview and repeat import.

Ownership: Claude backend, Gemini import, Astra UI, coordinator shared contract and integration. Separate authorization for production.

Local verification: 55 scoped tests, Svelte check and PostgreSQL 16 integration passed, including replay of opening balances with bottles. Original ODS preview only. Risk: import keys identify source rows by position. Keep original ordering when retrying. Apply both checkout migrations before release.
