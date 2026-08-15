/** Empleados que cobran por día desde la caja. Lista corta a propósito. */
export const CASH_EMPLOYEES = ['Maxi', 'Nico', 'Gero'] as const;

export type CashEmployee = (typeof CASH_EMPLOYEES)[number];

export function isCashEmployee(value: string): value is CashEmployee {
	return (CASH_EMPLOYEES as readonly string[]).includes(value);
}
