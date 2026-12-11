export type OrderStatus = 'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED';

// Plain status changes are forward-only and carry no side effects: account debt is
// charged at creation for every status, and stock is not touched by status changes.
// CANCELLED is excluded on purpose: it must go through orderService.cancelOrder,
// which returns stock and reverses account debt.
const NEXT: Record<OrderStatus, OrderStatus[]> = {
	PENDING: ['CONFIRMED', 'DELIVERED'],
	CONFIRMED: ['DELIVERED'],
	DELIVERED: [],
	CANCELLED: []
};

export const nextStatuses = (from: OrderStatus): OrderStatus[] => NEXT[from] ?? [];

export const canTransition = (from: OrderStatus, to: OrderStatus): boolean =>
	nextStatuses(from).includes(to);

export interface CancelContext {
	hasIssuedInvoice?: boolean;
	sessionClosed?: boolean;
}

// Returns why an order cannot be cancelled, or null when it can. An issued invoice or a
// closed cash session would need a credit note / reopened cash, which do not exist yet.
export const cancelBlockReason = (from: OrderStatus, ctx: CancelContext = {}): string | null => {
	if (from !== 'PENDING' && from !== 'CONFIRMED')
		return 'El pedido no puede ser cancelado (ya fue entregado o está cancelado)';
	if (ctx.hasIssuedInvoice)
		return 'El pedido no puede ser cancelado: tiene factura emitida; hace falta nota de crédito';
	if (ctx.sessionClosed)
		return 'El pedido no puede ser cancelado: la caja de la venta ya está cerrada';
	return null;
};

export const canCancel = (from: OrderStatus, ctx: CancelContext = {}): boolean =>
	cancelBlockReason(from, ctx) === null;
