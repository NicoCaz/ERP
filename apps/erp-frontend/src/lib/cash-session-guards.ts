/**
 * Cash session guards shared by the routes and the server. Pure, no $env/$app imports: runs under `node --test`.
 */
import { hasExactCents, toCents } from './checkout-guards.ts';

export const MAX_CASH_AMOUNT = 9_999_999_999.99;

/** Register number for a channel: DISTRIBUIDORA always uses 1, LOCAL accepts integers 1..4. */
export function parseCajaNumber(raw: unknown, channel: 'LOCAL' | 'DISTRIBUIDORA'): number | null {
	if (channel === 'DISTRIBUIDORA') return 1;
	const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
	return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 4 ? value : null;
}

/** Finite cash amount in whole cents within the numeric(12,2) range; `positive` rejects 0. */
export function isValidCashAmount(value: unknown, positive = false): value is number {
	return (
		typeof value === 'number' &&
		hasExactCents(value) &&
		(positive ? toCents(value) >= 1 : value >= 0) &&
		value <= MAX_CASH_AMOUNT
	);
}

const RECONCILIATION_AMOUNT_RE = /^[+-]?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;

/** Finite signed reconciliation adjustment in whole cents (positive, negative, or 0) within numeric(12,2). */
export function isValidReconciliationAmount(value: unknown): value is number {
	return (
		typeof value === 'number' &&
		Number.isFinite(value) &&
		Math.abs(value) <= MAX_CASH_AMOUNT &&
		Number(value.toFixed(2)) === value
	);
}

/** Parse a reconciliation form amount string without turning blank or sub-cent input into 0. */
export function parseReconciliationAmount(raw: unknown): number | null {
	if (typeof raw === 'number') return isValidReconciliationAmount(raw) ? (raw === 0 ? 0 : raw) : null;
	if (typeof raw !== 'string') return null;
	const trimmed = raw.trim();
	if (!RECONCILIATION_AMOUNT_RE.test(trimmed)) return null;
	const parsed = Number(trimmed);
	return isValidReconciliationAmount(parsed) ? (parsed === 0 ? 0 : parsed) : null;
}

/** True when the expected cash the client confirmed differs from the server's by at least one cent. */
export function hasExpectedCashChanged(serverExpected: number, clientExpected: number): boolean {
	return Math.abs(toCents(serverExpected) - toCents(clientExpected)) >= 1;
}

type PgErrorLike = { code?: unknown; constraint_name?: unknown; constraint?: unknown; message?: unknown };

function matches(err: PgErrorLike | undefined, constraintName: string): boolean {
	if (!err || typeof err !== 'object' || err.code !== '23505') return false;
	return (
		err.constraint_name === constraintName ||
		err.constraint === constraintName ||
		(typeof err.message === 'string' && err.message.includes(`"${constraintName}"`))
	);
}

/** Postgres unique violation (23505) on exactly `constraintName`, on the error or its `cause`. */
export function isUniqueConstraintViolation(err: unknown, constraintName: string): boolean {
	if (!err || typeof err !== 'object') return false;
	return matches(err as PgErrorLike, constraintName) || matches((err as { cause?: PgErrorLike }).cause, constraintName);
}
