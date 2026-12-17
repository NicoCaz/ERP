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
