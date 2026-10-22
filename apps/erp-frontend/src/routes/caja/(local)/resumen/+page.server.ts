import { loadDaySummary } from '$lib/server/day-summary';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url, cookies }) => {
	const cajaParam = url.searchParams.get('caja');
	const cajaNumber = Number(cajaParam || cookies.get('caja_terminal')) || 1;
	return loadDaySummary(url, `CAJA_${cajaNumber}`, `Caja ${cajaNumber}`);
};
