import { loadDaySummary } from '$lib/server/day-summary';
import type { PageServerLoad } from './$types';

// Desde el backoffice se ve cualquier caja; sin `?caja=` abre la Caja 2, donde se vende (la 1 fue de prueba).
// An unknown `?caja=` is rejected by loadDaySummary instead of silently showing another register.
export const load: PageServerLoad = ({ url }) => {
	const caja = url.searchParams.get('caja') || 'CAJA_2';
	return loadDaySummary(url, caja);
};
