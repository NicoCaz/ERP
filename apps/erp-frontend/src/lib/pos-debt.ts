/**
 * Reglas puras para cobros de deuda (efectivo o QR) desde Caja Local y efectivo esperado
 * de sesion. Sin imports de $env/$app ni DB: corre directo bajo `node --test`.
 */
import { isValidCashAmount } from './cash-session-guards.ts';
import { toCents } from './checkout-guards.ts';

export const CONSUMIDOR_FINAL_CUIT = '00000000000';

export type DebtPaymentMethod = 'CASH' | 'QR';

export function isEligibleDebtClient(client: { isActive: boolean; cuit?: string | null }): boolean {
	return client.isActive && client.cuit !== CONSUMIDOR_FINAL_CUIT;
}

/**
 * Efectivo esperado en caja en centavos exactos:
 * apertura + ventas en efectivo + cobros de deuda en efectivo - retiros/gastos activos.
 */
export function computeSessionExpectedCash(input: {
	openingCash: number;
	totalCash: number;
	totalDebtCollected?: number;
	totalWithdrawn: number;
}): number {
	return (
		(toCents(input.openingCash) +
			toCents(input.totalCash) +
			toCents(input.totalDebtCollected ?? 0) -
			toCents(input.totalWithdrawn)) /
		100
	);
}

export type DebtCollectionValidation =
	| { ok: true; amountCents: number; balanceCents: number; nextBalance: number }
	| {
			ok: false;
			code: 'INVALID_DEBT_PAYMENT_AMOUNT' | 'NO_PENDING_DEBT' | 'DEBT_OVERPAYMENT';
			status: 400 | 409;
			message: string;
	  };

/** Valida importe positivo en centavos exactos y evita cobrar sin deuda o por encima del saldo. */
export function validateDebtCollectionAmount(
	amount: unknown,
	currentBalance: number
): DebtCollectionValidation {
	if (!isValidCashAmount(amount, true)) {
		return {
			ok: false,
			code: 'INVALID_DEBT_PAYMENT_AMOUNT',
			status: 400,
			message: 'El importe debe ser mayor a 0, con hasta 2 decimales.'
		};
	}
	const balanceCents = toCents(currentBalance);
	if (balanceCents <= 0) {
		return {
			ok: false,
			code: 'NO_PENDING_DEBT',
			status: 409,
			message: 'El cliente no tiene deuda pendiente.'
		};
	}
	const amountCents = toCents(amount);
	if (amountCents > balanceCents) {
		return {
			ok: false,
			code: 'DEBT_OVERPAYMENT',
			status: 409,
			message: `El importe ($${(amountCents / 100).toFixed(2)}) supera la deuda pendiente ($${(balanceCents / 100).toFixed(2)}).`
		};
	}
	return {
		ok: true,
		amountCents,
		balanceCents,
		nextBalance: (balanceCents - amountCents) / 100
	};
}

export interface PersistedDebtCollection {
	type: string;
	clientId: string;
	amount: string | number;
	balance: string | number;
	cashSessionId: string | null;
	/** null = efectivo (cobros anteriores a la columna). */
	paymentMethod?: string | null;
	cashSession?: { channel?: string; cajaNumber?: number } | null;
}

export interface DebtCollectionReplayTarget {
	clientId: string;
	amount: number;
	sessionId: string;
	cajaNumber: number;
	method: DebtPaymentMethod;
}

/** Verifica que un reintento por clientRequestId corresponda exactamente al mismo cobro. */
export function matchesDebtCollectionReplay(
	existing: PersistedDebtCollection,
	expected: DebtCollectionReplayTarget
): boolean {
	if (existing.type !== 'PAYMENT') return false;
	if (existing.clientId !== expected.clientId) return false;
	if (existing.cashSessionId !== expected.sessionId) return false;
	if ((existing.paymentMethod ?? 'CASH') !== expected.method) return false;
	if (toCents(Number(existing.amount)) !== -toCents(expected.amount)) return false;
	if (existing.cashSession) {
		if (existing.cashSession.channel !== 'LOCAL') return false;
		if (existing.cashSession.cajaNumber !== expected.cajaNumber) return false;
	}
	return true;
}
