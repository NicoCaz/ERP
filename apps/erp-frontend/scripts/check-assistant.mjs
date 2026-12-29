// Asks the configured model real shop questions and checks which query it picks. Reads no data.
// Usage: LLM_API_KEY=… LLM_MODEL=… DATABASE_URL=postgresql://x@localhost/x JWT_SECRET=0123456789abcdef node scripts/check-assistant.mjs
import { createServer } from 'vite';

const CASES = [
	['cuánto vendimos hoy', 'get_daily_sales'],
	['cuánta plata entró ayer en efectivo', 'get_daily_sales'],
	['cuánto fiamos hoy', 'get_daily_sales'],
	['cómo nos fue el sábado', 'get_daily_sales'],
	['cuánto gané este mes', 'get_sales_period_report'],
	['qué fue lo que más se vendió esta semana', 'get_sales_period_report'],
	['qué margen estoy dejando en diciembre', 'get_sales_period_report'],
	['cuántas cocas de dos y cuarto me quedan', 'get_stock_status|get_product_price_and_details'],
	['hay jaineken en lata', 'get_stock_status|get_product_price_and_details'],
	['qué productos están en cero', 'get_stock_status'],
	['a cuánto está el fernet de litro', 'get_product_price_and_details'],
	['precio mayorista de la quilmes', 'get_product_price_and_details'],
	['qué oferta tiene el esprai', 'get_product_price_and_details'],
	['cuánto me sale a mí la branca de 750', 'get_product_price_and_details'],
	['quién me debe más plata', 'get_client_debtors'],
	['cuánto me debe el kiosco de juan', 'get_client_debtors'],
	['quién tiene cajones míos', 'get_client_debtors'],
	['mostrame las últimas ventas', 'get_recent_orders'],
	['qué llevó la última vez el bar de pedro', 'get_recent_orders'],
	['qué tenía el pedido 2126', 'get_recent_orders'],
	['qué me falta entregar', 'get_pending_orders'],
	['qué presupuestos quedaron sin cerrar', 'get_pending_orders'],
	['hay algún pedido en reparto', 'get_pending_orders'],
	['cuánto le compré a quilmes este mes', 'get_purchases'],
	['cuándo fue la última vez que compré fernet', 'get_purchases'],
	['cuánto gasté en mercadería en diciembre', 'get_purchases'],
	['qué tengo que reponer', 'get_restock_suggestions'],
	['armame el pedido para coca', 'get_restock_suggestions'],
	['cuánto gastamos en nafta este mes', 'get_expenses_summary'],
	['cuánto le pagué a los empleados', 'get_expenses_summary'],
	['cómo viene el negocio', 'get_business_overview'],
	['cargá una compra de diez packs de quilmes', null]
];

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { chatCompletions } = await vite.ssrLoadModule('/src/lib/server/ai/llm.ts');
const { buildSystemPrompt } = await vite.ssrLoadModule('/src/lib/server/ai/prompt.ts');
const { TOOL_DEFINITIONS } = await vite.ssrLoadModule('/src/lib/server/ai/tools.ts');

const ask = async ([question, expected]) => {
	const res = await chatCompletions({
		messages: [{ role: 'system', content: buildSystemPrompt() }, { role: 'user', content: question }],
		tools: TOOL_DEFINITIONS
	});
	const calls = (await res.json()).choices?.[0]?.message?.tool_calls ?? [];
	const got = calls.map((c) => c.function.name);
	const ok = expected ? expected.split('|').some((name) => got.includes(name)) : got.length === 0;
	if (!ok) console.log(`✖ ${question}\n  expected ${expected ?? 'no query'}, got ${got.join(', ') || 'no query'}`);
	return ok;
};

let passed = 0;
for (let i = 0; i < CASES.length; i += 8) passed += (await Promise.all(CASES.slice(i, i + 8).map(ask))).filter(Boolean).length;
console.log(`${passed}/${CASES.length}`);
await vite.close();
process.exit(passed === CASES.length ? 0 : 1);
