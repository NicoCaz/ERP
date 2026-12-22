/**
 * Input guards for the AI endpoints (chat, TTS, receipt vision). Pure, no `$env`/`$app`
 * imports: runs under `node --test`.
 */
import { z } from 'zod';
import { isIsoDate } from './pos-invoicing.js';

export const MAX_TTS_CHARS = 1500;
export const CHAT_MAX_BODY_BYTES = 64 * 1024;
export const TTS_MAX_BODY_BYTES = 16 * 1024;
export const VISION_MAX_BODY_BYTES = 9 * 1024 * 1024;
export const MAX_RECEIPT_IMAGE_BYTES = 6 * 1024 * 1024;

const MAX_CHAT_MESSAGES = 30;
const MAX_CHAT_CONTENT = 4000;

/**
 * Reads the body as text, refusing anything over `maxBytes`. Trusts neither side alone:
 * a declared Content-Length over the cap is refused up front, and the stream is counted
 * as it arrives (cancelled past the cap) because the header can lie or be missing.
 */
export async function readCappedText(
	request: Request,
	maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; status: 413 }> {
	const declared = Number(request.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413 };
	if (!request.body) return { ok: true, text: '' };

	const reader = request.body.getReader();
	const decoder = new TextDecoder();
	let total = 0;
	let text = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maxBytes) {
			await reader.cancel().catch(() => {});
			return { ok: false, status: 413 };
		}
		text += decoder.decode(value, { stream: true });
	}
	return { ok: true, text: text + decoder.decode() };
}

/**
 * Per-key sliding window: at most `maxPerMinute` hits in the last 60 s.
 * ponytail: in-memory per process, resets on restart and is not shared across replicas.
 */
export function createRateLimiter(maxPerMinute: number, now: () => number = Date.now) {
	const hits = new Map<string, number[]>();
	return {
		check(key: string): boolean {
			const t = now();
			const recent = (hits.get(key) ?? []).filter((at) => t - at < 60_000);
			const allowed = recent.length < maxPerMinute;
			if (allowed) recent.push(t);
			if (recent.length > 0) hits.set(key, recent);
			else hits.delete(key);
			return allowed;
		}
	};
}

// The chat UI echoes its whole history, including `tool` results and assistant tool-call
// stubs. Those are dropped (never forwarded to the model); only plain user/assistant text
// survives, and any other role (`system`, unknown) rejects the request.
const chatMessageSchema = z.discriminatedUnion('role', [
	z.object({ role: z.literal('user'), content: z.string().trim().min(1).max(MAX_CHAT_CONTENT) }),
	z.object({
		role: z.literal('assistant'),
		// Assistant text is our own earlier output: truncated, never a reason to lock the chat.
		content: z
			.string()
			.nullable()
			.transform((c) => (c ?? '').trim().slice(0, MAX_CHAT_CONTENT))
	}),
	z.object({ role: z.literal('tool') })
]);

const chatMessagesSchema = z.array(chatMessageSchema).min(1).max(200);

export type ClientChatMessage = { role: 'user' | 'assistant'; content: string };

export function validateChatMessages(
	raw: unknown
): { ok: true; messages: ClientChatMessage[] } | { ok: false } {
	const parsed = chatMessagesSchema.safeParse(raw);
	if (!parsed.success) return { ok: false };
	const messages: ClientChatMessage[] = [];
	for (const m of parsed.data) {
		if (m.role === 'tool' || !m.content) continue;
		messages.push({ role: m.role, content: m.content });
	}
	const kept = messages.slice(-MAX_CHAT_MESSAGES);
	if (kept.length === 0 || kept[kept.length - 1].role !== 'user') return { ok: false };
	return { ok: true, messages: kept };
}

const isoDate = z.string().refine(isIsoDate, 'Fecha inválida');
const searchText = z.string().max(200);
const limit = z.number().int().min(1).max(100);

/** One strict schema per tool in TOOL_DEFINITIONS (src/lib/server/ai/tools.ts). */
export const TOOL_ARG_SCHEMAS = {
	get_daily_sales: z.object({ date: isoDate.optional() }).strict(),
	get_sales_period_report: z.object({ from: isoDate, to: isoDate }).strict(),
	get_stock_status: z
		.object({ search: searchText.optional(), lowStockOnly: z.boolean().optional(), limit: limit.optional() })
		.strict(),
	get_product_price_and_details: z.object({ query: z.string().trim().min(1).max(200) }).strict(),
	get_client_debtors: z.object({ clientName: searchText.optional(), limit: limit.optional() }).strict(),
	get_recent_orders: z
		.object({
			status: z.enum(['QUOTE', 'PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED']).optional(),
			search: searchText.optional(),
			limit: limit.optional()
		})
		.strict(),
	get_pending_orders: z.object({}).strict(),
	get_purchases: z
		.object({ from: isoDate.optional(), to: isoDate.optional(), search: searchText.optional() })
		.strict(),
	get_restock_suggestions: z.object({ search: searchText.optional(), limit: limit.optional() }).strict(),
	get_expenses_summary: z.object({ from: isoDate.optional(), to: isoDate.optional() }).strict(),
	get_business_overview: z.object({}).strict()
} as const;

export type ToolName = keyof typeof TOOL_ARG_SCHEMAS;

export function validateToolArgs(
	toolName: string,
	rawArgs: unknown
): { ok: true; args: Record<string, any> } | { ok: false } {
	if (!Object.hasOwn(TOOL_ARG_SCHEMAS, toolName)) return { ok: false };
	const parsed = TOOL_ARG_SCHEMAS[toolName as ToolName].safeParse(rawArgs);
	return parsed.success ? { ok: true, args: parsed.data } : { ok: false };
}

/** Tool-call arguments as sent by the model: JSON text; zero-arg tools must send `{}`. Never `{}` on garbage or empty input. */
export function parseToolArgs(toolName: string, rawJson: string) {
	if (rawJson.trim() === '') return { ok: false } as const;
	let raw: unknown;
	try {
		raw = JSON.parse(rawJson);
	} catch {
		return { ok: false } as const;
	}
	return validateToolArgs(toolName, raw);
}

/** Money amount of at least one cent, in whole cents, that fits numeric(12, 2). No tolerance: 0.0000001 is rejected. */
export function isPositiveExactCents(amount: number): boolean {
	return (
		Number.isFinite(amount) &&
		amount <= 9_999_999_999.99 &&
		Math.round(amount * 100) >= 1 &&
		Math.round(amount * 100) / 100 === amount
	);
}

/**
 * Argentine calendar day (YYYY-MM-DD) of an expense date. Legacy rows store a civil date at UTC
 * midnight (`new Date('2026-12-01')`): that is the intended day, not 21:00 ART of the day before.
 * Any other timestamp is a real instant, read in UTC−3. Mirrors `expenseCivilInstantSql`.
 */
export function expenseCivilDay(date: Date): string {
	const ms = date.getTime();
	const civil = ms % 86_400_000 === 0 ? ms + 12 * 3_600_000 : ms;
	return new Date(civil - 3 * 3_600_000).toISOString().slice(0, 10);
}

export const RECEIPT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function validateReceiptImage(
	imageBase64: unknown,
	mimeType: unknown
): { ok: true; base64: string; mimeType: string } | { ok: false; error: string } {
	const mime = mimeType === undefined || mimeType === null || mimeType === '' ? 'image/jpeg' : mimeType;
	if (typeof mime !== 'string' || !(RECEIPT_MIME_TYPES as readonly string[]).includes(mime)) {
		return { ok: false, error: 'Formato de imagen no soportado. Usá JPEG, PNG o WebP.' };
	}
	if (typeof imageBase64 !== 'string' || imageBase64 === '') {
		return { ok: false, error: 'Se requiere la imagen en base64 para escanear.' };
	}

	let base64 = imageBase64;
	if (base64.startsWith('data:')) {
		const prefix = `data:${mime};base64,`;
		if (!base64.startsWith(prefix)) return { ok: false, error: 'El tipo de la imagen no coincide.' };
		base64 = base64.slice(prefix.length);
	}

	if (base64.length % 4 !== 0 || !BASE64_RE.test(base64)) {
		return { ok: false, error: 'La imagen no es un base64 válido.' };
	}
	const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
	if ((base64.length / 4) * 3 - padding > MAX_RECEIPT_IMAGE_BYTES) {
		return { ok: false, error: 'La imagen supera los 6 MB.' };
	}
	return { ok: true, base64, mimeType: mime };
}
