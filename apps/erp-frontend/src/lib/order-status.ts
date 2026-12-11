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

export const canCancel = (from: OrderStatus): boolean => from === 'PENDING' || from === 'CONFIRMED';
