/** What the assistant's queries hand to the model: the same names and numbers the screens show. Pure. */
import { formatMoney } from './format-price.ts';
import { PAYMENT_LABELS } from './labels.ts';
import { productSearchText, searchByText } from './product-search.ts';

const cents = (n: number) => Math.round(n * 100) / 100;

/** Money that came in and sales on credit are kept apart: ACCOUNT is a debt, not a payment. */
export function splitPayments(rows: { method: string; total: string | number }[]) {
	const paid = rows.map((r) => ({ method: r.method, total: Number(r.total) })).filter((r) => r.total !== 0);
	const sum = (credit: boolean) => cents(paid.reduce((s, r) => s + ((r.method === 'ACCOUNT') === credit ? r.total : 0), 0));
	return {
		collected: sum(false),
		soldOnCredit: sum(true),
		byPaymentMethod: paid
			.filter((r) => r.method !== 'ACCOUNT')
			.map((r) => ({ method: PAYMENT_LABELS[r.method] ?? r.method, total: cents(r.total) }))
	};
}

const arClock = new Intl.DateTimeFormat('sv-SE', {
	timeZone: 'America/Argentina/Buenos_Aires',
	dateStyle: 'short',
	timeStyle: 'short'
});

type OrderRow = {
	orderNumber: number;
	status: string;
	channel: string;
	cashSessionId: string | null;
	deliveryRouteId: string | null;
	total: string | number;
	createdAt: Date;
	client: { name: string; businessName?: string | null } | null;
};

const STATUS: Record<string, string> = {
	QUOTE: 'Presupuesto',
	PENDING: 'Falta confirmar',
	DELIVERED: 'Entregado',
	CANCELLED: 'Cancelado'
};

export function orderView(o: OrderRow) {
	// A register sale is CONFIRMED but already handed over: only office orders wait for delivery.
	const confirmed =
		o.cashSessionId || o.channel === 'LOCAL' ? 'Vendido' : o.deliveryRouteId ? 'En reparto' : 'Falta entregar';
	return {
		number: `#${o.orderNumber}`,
		client: o.client?.businessName || o.client?.name || 'Consumidor Final',
		status: STATUS[o.status] ?? confirmed,
		soldAt: o.channel === 'LOCAL' ? 'Caja del local' : o.cashSessionId ? 'Caja distribuidora' : 'Oficina',
		total: Number(o.total),
		createdAt: arClock.format(o.createdAt)
	};
}

type OfferRow = {
	name: string;
	discountType: string;
	totalPrice: string | number;
	payQuantity: number | null;
	discountPercent: string | number | null;
	items: { quantity: number; product: { name: string } }[];
};

export function offerText(offer: OfferRow): string {
	const items = offer.items.map((i) => `${i.quantity} x ${i.product.name}`).join(' + ');
	if (offer.discountType === 'PAY_X_GET_Y') return `${offer.name}: llevando ${items} se pagan ${offer.payQuantity}`;
	if (offer.discountType === 'PERCENTAGE') return `${offer.name}: ${items} con ${Number(offer.discountPercent)}% de descuento`;
	return `${offer.name}: ${items} por ${formatMoney(offer.totalPrice)}`;
}

type PurchaseRow = { reference: string | null; items: { name: string; quantity: number; unitCost: number }[] };

/** Purchases of a product or from a supplier. Each keeps only its matching lines, so `spent` is about what was asked. */
export function matchPurchases<T extends PurchaseRow>(purchases: T[], search: string) {
	const lines = purchases.flatMap((p) => p.items.map((item) => ({ p, item })));
	const { matches, unknown } = searchByText(lines, search, (l) => `${l.p.reference ?? ''} ${productSearchText(l.item)}`);
	const found = new Set(matches.map((l) => l.item));
	return {
		purchases: purchases
			.map((p) => ({ ...p, items: p.items.filter((i) => found.has(i)) }))
			.filter((p) => p.items.length > 0),
		spent: cents(matches.reduce((sum, { item }) => sum + item.quantity * item.unitCost, 0)),
		unknown
	};
}
