import { CONSUMIDOR_FINAL_CUIT } from './pos-debt.ts';

type DeliveryRecipient = {
	quoteName: string | null;
	client: { cuit: string | null; address: string | null; phone: string | null };
};

export function isWalkIn(order: DeliveryRecipient) {
	return !!order.quoteName || order.client.cuit === CONSUMIDOR_FINAL_CUIT;
}

/** Never put a shared client's contact details on individual deliveries. */
export function forDelivery<T extends DeliveryRecipient>(order: T) {
	if (!isWalkIn(order)) return order;
	return { ...order, client: { ...order.client, address: null, phone: null } };
}

type LoadItem = { productId: string; quantity: number; product?: { name: string } | null; description?: string | null };
type RouteOrder = { items: LoadItem[]; payments: { method: string; amount: string | number }[] };

/** What has to go in the vehicle: units of each product across all the orders. */
export function vehicleLoad(orders: Pick<RouteOrder, 'items'>[]) {
	const load = new Map<string, { productId: string; name: string; quantity: number }>();
	for (const { productId, quantity, product, description } of orders.flatMap((o) => o.items)) {
		const line = load.get(productId) ?? { productId, name: product?.name ?? description ?? 'Producto', quantity: 0 };
		line.quantity += quantity;
		load.set(productId, line);
	}
	return [...load.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export function paymentTotals(orders: Pick<RouteOrder, 'payments'>[]) {
	const cents = new Map<string, number>();
	for (const { method, amount } of orders.flatMap((o) => o.payments))
		cents.set(method, (cents.get(method) ?? 0) + Math.round(Number(amount) * 100));
	return [...cents].map(([method, total]) => ({ method, amount: total / 100 }));
}

/** A bare street is searched in the city of the store; "street, city" is searched as typed. */
export function mapsUrl(address: string): string {
	const query = /,|mar del plata/i.test(address) ? address : `${address}, Mar del Plata`;
	return `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query })}`;
}
