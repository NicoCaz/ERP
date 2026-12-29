import { formatMoney } from './format-price.ts';

export type InvoiceDocKind = 'FACTURA_C' | 'PRESUPUESTO' | 'REMITO';

export interface InvoiceDocMeta {
	kind: InvoiceDocKind;
	title: string;
	letter: 'C' | null;
	subtitle: string | null;
	isMock: boolean;
	isCancelled: boolean;
	showReceivedConform: boolean;
	orderCode: string;
}

export interface VerifiableDiscount {
	listSubtotal: number;
	discount: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function resolveInvoiceDocMeta(
	order: { id: string; status: string },
	issued: { isMock?: boolean | null } | null | undefined
): InvoiceDocMeta {
	const orderCode = order.id.split('-')[0].toUpperCase();
	const isCancelled = order.status === 'CANCELLED';

	if (issued) {
		return {
			kind: 'FACTURA_C',
			title: 'FACTURA C',
			letter: 'C',
			subtitle: null,
			isMock: Boolean(issued.isMock),
			isCancelled,
			showReceivedConform: false,
			orderCode
		};
	}

	if (order.status === 'PENDING' || order.status === 'QUOTE') {
		return {
			kind: 'PRESUPUESTO',
			title: 'PRESUPUESTO',
			letter: null,
			subtitle: 'Documento no válido como factura',
			isMock: false,
			isCancelled,
			showReceivedConform: false,
			orderCode
		};
	}

	return {
		kind: 'REMITO',
		title: 'REMITO',
		letter: null,
		subtitle: 'Documento no válido como factura',
		isMock: false,
		isCancelled,
		showReceivedConform: !isCancelled,
		orderCode
	};
}

/**
 * Returns verifiable catalog discount ONLY when every line has a valid listPrice,
 * NO line has a surcharge/markup (unitPrice > listPrice), items reconcile with
 * orderTotal, and the resulting discount is positive. Delivery surcharges stay
 * completely hidden inside unitPrice.
 */
export function computeVerifiableDiscount(
	items: Array<{
		quantity: number;
		listPrice?: string | number | null;
		unitPrice: string | number;
	}>,
	orderTotal: string | number
): VerifiableDiscount | null {
	if (items.length === 0) return null;

	let listSubtotal = 0;
	let chargedSubtotal = 0;

	for (const item of items) {
		const list = Number(item.listPrice);
		const unit = Number(item.unitPrice);
		if (!Number.isFinite(list) || list <= 0 || !Number.isFinite(unit)) return null;
		// Any surcharge/markup (e.g. 5-10% delivery surcharge) hides listPrice completely.
		if (unit > list + 0.009) return null;
		listSubtotal += list * item.quantity;
		chargedSubtotal += unit * item.quantity;
	}

	const total = round2(Number(orderTotal));
	const roundedList = round2(listSubtotal);
	const roundedCharged = round2(chargedSubtotal);

	if (Math.abs(roundedCharged - total) > 0.02) return null;

	const discount = round2(roundedList - total);
	if (discount < 0.01) return null;

	return { listSubtotal: roundedList, discount };
}

const FILENAME_KIND: Record<InvoiceDocKind, string> = {
	FACTURA_C: 'FacturaC',
	PRESUPUESTO: 'Presupuesto',
	REMITO: 'Remito'
};

function sanitizeToken(value: string): string {
	return value
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-zA-Z0-9-]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, 40);
}

export function buildInvoiceFilename(input: {
	kind: InvoiceDocKind;
	invoiceNumber: string | null;
	orderCode: string;
	clientName: string;
}): string {
	const ref = input.kind === 'FACTURA_C' && input.invoiceNumber ? input.invoiceNumber : input.orderCode;
	const client = sanitizeToken(input.clientName || 'Cliente');
	return `SedeDeBebidas_${FILENAME_KIND[input.kind]}_${sanitizeToken(ref)}_${client}`;
}

export const WHOLESALE_WHATSAPP_DIGITS = '5492233051070';
export const WHOLESALE_WHATSAPP_DISPLAY = '+54 9 223 305-1070';

export function buildRepeatOrderWhatsAppUrl(
	orderCode: string,
	phoneDigits: string = WHOLESALE_WHATSAPP_DIGITS
): string {
	const msg = `Hola, quiero repetir el pedido #${orderCode}. ¿Me confirman stock y precio?`;
	return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(msg)}`;
}

// Mar del Plata: local numbers without area code get 223.
const LOCAL_AREA_CODE = '223';

/**
 * Client phone (free text) -> wa.me digits (549 + area + number, no 0 / 15).
 * ponytail: only the usual Argentine mobile shapes; anything else returns null
 * and WhatsApp asks for the contact instead of opening a wrong chat.
 */
export function whatsAppPhone(phone: string | null | undefined): string | null {
	let d = (phone ?? '').replace(/\D/g, '');
	if (d.startsWith('54')) d = d.slice(2).replace(/^9/, '');
	d = d.replace(/^0/, '');
	if (d.length === 9 && d.startsWith('15')) d = LOCAL_AREA_CODE + d.slice(2);
	// "15" after a 2-, 3- or 4-digit area code leaves 12 digits.
	if (d.length === 12) {
		const at = [2, 3, 4].find((i) => d.slice(i, i + 2) === '15');
		if (at !== undefined) d = d.slice(0, at) + d.slice(at + 2);
	}
	return d.length === 10 ? `549${d}` : null;
}

/** wa.me link with the quote as text: one line per product (offer splits merged) and the total. */
export function buildQuoteWhatsAppUrl(quote: {
	phone: string | null | undefined;
	clientName: string;
	orderCode: string;
	total: string | number;
	items: Array<{ name: string; quantity: number; subtotal: string | number }>;
}): string {
	const lines = new Map<string, { quantity: number; subtotal: number }>();
	for (const i of quote.items) {
		const row = lines.get(i.name) ?? { quantity: 0, subtotal: 0 };
		row.quantity += i.quantity;
		row.subtotal += Number(i.subtotal);
		lines.set(i.name, row);
	}
	const msg = [
		`Hola ${quote.clientName}! Te paso el Presupuesto #${quote.orderCode} de Sede de Bebidas:`,
		'',
		...[...lines].map(([name, r]) => `• ${r.quantity} x ${name} — ${formatMoney(r.subtotal)}`),
		'',
		`Total: ${formatMoney(quote.total)}`
	].join('\n');
	return `https://wa.me/${whatsAppPhone(quote.phone) ?? ''}?text=${encodeURIComponent(msg)}`;
}

export interface QuoteDoc {
	id: string;
	status: string;
	quoteName: string | null;
	total: string;
	client: { name: string; businessName: string | null; phone?: string | null };
	items: { quantity: number; subtotal: string; description: string | null; product: { name: string } }[];
}

/** An open quote shows the walk-in name; anything else, the registered client. */
export const orderClientName = (order: Pick<QuoteDoc, 'status' | 'quoteName' | 'client'>): string =>
	order.status === 'QUOTE' && order.quoteName ? order.quoteName : order.client.businessName || order.client.name;

export const quoteWhatsAppUrl = (order: QuoteDoc): string =>
	buildQuoteWhatsAppUrl({
		phone: order.quoteName ? null : order.client.phone,
		clientName: orderClientName(order),
		orderCode: order.id.split('-')[0].toUpperCase(),
		total: order.total,
		items: order.items.map((i) => ({ name: i.product?.name ?? i.description ?? 'Producto', quantity: i.quantity, subtotal: i.subtotal }))
	});
