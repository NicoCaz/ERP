import { error } from '@sveltejs/kit';
import { loadDaySummary } from '$lib/server/day-summary';
import type { PageServerLoad } from './$types';

const isCaja = (n: number) => Number.isInteger(n) && n >= 1 && n <= 4;

export const load: PageServerLoad = ({ url, cookies }) => {
	const cajaParam = url.searchParams.get('caja');
	// An explicit ?caja= must be valid; a stale terminal cookie falls back to Caja 1.
	if (cajaParam !== null && !isCaja(Number(cajaParam))) error(400, 'Caja invalida.');
	const fromCookie = Number(cookies.get('caja_terminal'));
	const cajaNumber = cajaParam !== null ? Number(cajaParam) : isCaja(fromCookie) ? fromCookie : 1;
	return loadDaySummary(url, `CAJA_${cajaNumber}`, `Caja ${cajaNumber}`);
};
