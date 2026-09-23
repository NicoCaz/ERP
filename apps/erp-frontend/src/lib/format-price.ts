/** Fecha de última carga/edición de un precio. `updatedAt` de ProductPrice. */
export function formatPriceUpdated(value: Date | string | null | undefined): string | null {
	if (!value) return null;
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	return date.toLocaleString('es-AR', {
		day: '2-digit',
		month: '2-digit',
		year: '2-digit',
		hour: '2-digit',
		minute: '2-digit'
	});
}

const amountFmt = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Num = string | number | null | undefined;

/** 1.234,56 — sin signo (la caja pone el "$" en el markup). */
export const formatAmount = (v: Num) => amountFmt.format(Number(v ?? 0));
/** $1.234,56 */
export const formatMoney = (v: Num) => '$' + formatAmount(v);

/** dd/mm/aaaa. `timeZone: 'UTC'` para valores solo-fecha (no se corren un día). */
export const formatDate = (v: string | Date, timeZone?: string) =>
	new Date(v).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone });
/** dd/mm/aaaa hh:mm */
export const formatDateTime = (v: string | Date) =>
	new Date(v).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** hh:mm */
export const formatTime = (v: string | Date) =>
	new Date(v).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
