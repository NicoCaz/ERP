export type VoucherMovementType = 'WITHDRAWAL' | 'SUPPLIER' | 'SALARY';

export interface MovementCashSnapshot {
	expectedCashBefore: number;
	expectedCashAfter: number;
}

export interface MovementVoucher {
	id: string;
	type: VoucherMovementType;
	amount: number;
	description: string;
	payee: string | null;
	createdAt: string | Date;
	channel: 'LOCAL' | 'DISTRIBUIDORA';
	cajaNumber: number;
	registeredBy: string | null;
	/** Exact balance immediately before this movement (present when printed on creation). */
	expectedCashBefore: number | null;
	/** Exact balance expected in the drawer right after this movement (present on creation). */
	expectedCashAfter: number | null;
	/** Current session expected cash when reprinting an older movement. */
	currentExpectedCash: number | null;
	isReprint: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeMovementCashSnapshot(input: {
	openingCash: number;
	totalCash: number;
	totalActiveWithdrawnAfter: number;
	movementAmount: number;
}): MovementCashSnapshot {
	const expectedCashAfter = round2(
		input.openingCash + input.totalCash - input.totalActiveWithdrawnAfter
	);
	const expectedCashBefore = round2(expectedCashAfter + input.movementAmount);
	return { expectedCashBefore, expectedCashAfter };
}

const TITLES: Record<VoucherMovementType, string> = {
	WITHDRAWAL: 'VALE DE RETIRO',
	SUPPLIER: 'VALE PAGO PROVEEDOR',
	SALARY: 'VALE PAGO SUELDO'
};

export function voucherTitle(type: VoucherMovementType): string {
	return TITLES[type];
}

export function voucherCode(id: string): string {
	return `#${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

// ponytail: el createdAt de CashMovement sale del DEFAULT now() de la DB, que en prod
// corre en hora AR: el valor naive ya es hora argentina, se muestra sin corrimiento (UTC).
// Si se aplica fix/utc-timestamp-defaults, pasar a timeZone America/Argentina/Buenos_Aires.
export function formatMovementWallClock(value: string | Date): string {
	const d = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(d.getTime())) return '';
	return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}
