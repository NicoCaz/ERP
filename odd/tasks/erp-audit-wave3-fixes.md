# ERP audit wave 3 fixes

Objective: apply the wave-3 audit fixes (AI endpoint hardening, UTC−3 dates and overnight cash reconciliation, B2B invoice return and payment guards) plus the wave-3 visual fixes. Repo `NicoCaz/ERP`, baseline `main@6d4fb19`. Zero DB migrations. Test runner: `node --test` from `apps/erp-frontend`.

## Specs

W3-S1. AI endpoints hardening (`#29`, `#30`, `#31`, `#32`): pure `src/lib/ai-guards.ts` (`readCappedText`, `createRateLimiter`, `validateChatMessages`, `validateToolArgs`, `validateReceiptImage`, `MAX_TTS_CHARS = 1500`, `CHAT_MAX_BODY_BYTES = 64 * 1024`, `TTS_MAX_BODY_BYTES = 16 * 1024`, `VISION_MAX_BODY_BYTES = 9 * 1024 * 1024`); LLM calls time out after 45 s, honor the caller `signal` and never echo provider error text (`ai_provider_error` event); `/api/chat` `20/min` → `429`, 64 KB → `413`, invalid messages → `400`, tool args parsed strictly (`{ error: 'Parámetros inválidos' }`); `/api/voice/speak` `20/min`, 16 KB, `1500` chars, OpenAI key only (`LLM_API_KEY` fallback only without `LLM_BASE_URL`/`OPENROUTER_API_KEY`), 20 s timeout, `502` generic; `/api/inventory/scan-receipt` `10/min`, 9 MB, MIME allowlist and 6 MB decoded cap, no receipt text in logs (`ai_vision_parse_error`); `get_client_debtors` via `SELECT DISTINCT ON ("clientId")` over all clients without `phone`; `get_expenses_summary` / `get_business_overview` use Argentine days.
W3-S2. UTC−3 dates and overnight shifts (`#34`, `#36`, `#37`, `#38`): `parseCivilDate` (UTC noon, rejects `2026-02-31`); expenses and delivery routes validate `isIsoDate` (`400`); `getDailySalesBreakdown` attaches each session's lifetime CASH total (`sessionCashTotal`) and `summarizeCajas` uses it for expected cash while sales stay scoped to the day; callers without it keep the old result.
W3-S3. B2B and money guards (`P1-17`, `P1-9`, `#41`, `#12`): `createOrder` returns `{ ...order, invoice }` (also on replay); `INVALID_UNIT_PRICE` names the product (`El precio de "${product.name}" cambió en el catálogo. Actualizá el carrito antes de cobrar.`); price signs query pending (`limit 200`) and history (`limit 50`) apart; client page validates `isUuid(params.id)` and payments are finite, `> 0`, `<= 9_999_999_999.99`, whole cents.
W3-S4. ODD tracker and unit tests (`ai-guards.test.ts`, `day-report-overnight.test.ts`).
W3-V1..W3-V3. Visual fixes owned by the visual agent; see its report.

User stock rule (unchanged by this wave): "NEVER deduct stock when `stock <= 0` or missing `Inventory` row, NEVER let POS/order sales drive stock below `0`, and NEVER block sales for zero stock."

## Tasks

- T1 Core W3-S1–W3-S4 — core agent (`NicoCaz/erp-wave3-core`) — delegated — DONE, awaiting review (`0929399`, `828d548`, `7f49dde`, tracker/tests commit)
- T2 Visual W3-V1–W3-V3 — visual agent — delegated
- T3 Review — independent reviewer (effort `high`) — delegated

## Log

L1 (2026-12-19) User: "lanza en los sub agentes la ola 3"
L2 (2026-12-19) Core agent (T1): W3-S1–W3-S4 in four commits. Checks: `node --test src/lib/*.test.ts` 194/194 pass; `check-pos-invoicing.mjs` ok; `check-day-report.mjs` ok; `svelte-check` 0 errors / 0 warnings; `vite build` adapter-node ok. Deviations and notes: (a) the chat UI (`chat-panel.svelte`, not in this allowlist) resends `tool` results and assistant tool-call stubs, so `validateChatMessages` drops them instead of rejecting the request (only `system`/unknown roles are `400`), truncates echoed assistant text to 4000 chars and forwards the last 30 messages, so a long chat never locks itself; the 64 KB cap still counts the echoed tool results, so the UI should stop resending them (visual follow-up). (b) `logistics.ts` is outside the allowlist: the route page validates `isIsoDate` (`400`) but the row is still stored through `parseLocalDate`. (c) Legacy expenses stored at UTC midnight are now counted on the previous Argentine day by the AI expense tool; new expenses are stored at UTC noon. (d) `get_daily_sales` also moved to Argentine days. (e) `orders.ts` returns the invoice; `b2b-sales.service.ts` (visual agent) must read `order.invoice`.
