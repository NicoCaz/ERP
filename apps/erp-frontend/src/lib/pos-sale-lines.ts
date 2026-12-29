/**
 * POS line rules shared by the register route and the server. Pure: runs under `node --test`.
 * Prices are still re-checked against the catalog inside the sale transaction.
 */
import { isValidCashAmount } from './cash-session-guards.ts';

/** Stable non-stock products sold by entered amount, one line per portion. */
export const VARIABLE_SKUS = ['QUESO-SUELTO', 'SALAME-SUELTO', 'ENVASE'] as const;
export type VariableSku = (typeof VARIABLE_SKUS)[number];

export const isVariableSku = (sku: string | null | undefined): sku is VariableSku =>
	(VARIABLE_SKUS as readonly string[]).includes(sku ?? '');

export type PosLineInput = {
	productId?: string;
	variableSku?: string;
	quantity: number;
	unitPrice?: number;
	unitSurcharge?: number;
	surchargeReason?: string;
};

const positiveCents = (n: number | undefined): n is number => isValidCashAmount(n, true);

/** Spanish error for a malformed line, or null when its shape is valid. */
export function posLineError(i: PosLineInput): string | null {
	if (i.variableSku !== undefined) {
		if (!isVariableSku(i.variableSku)) return 'Producto variable inválido.';
		if (i.productId) return 'Un producto variable no lleva productId.';
		if (i.quantity !== 1) return 'Cada porción variable se cobra en su propia línea con cantidad 1.';
		if (!positiveCents(i.unitPrice)) return 'Ingresá el monto de la porción, mayor a 0 y en centavos exactos.';
	}
	if (i.unitSurcharge !== undefined) {
		if (!i.productId) return 'El recargo solo aplica a productos del catálogo.';
		if (!positiveCents(i.unitSurcharge)) return 'El recargo por unidad debe ser mayor a 0 y en centavos exactos.';
		if (!i.surchargeReason?.trim()) return 'Indicá el motivo del recargo.';
	}
	return null;
}
