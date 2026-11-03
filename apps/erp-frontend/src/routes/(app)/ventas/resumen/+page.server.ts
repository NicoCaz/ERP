import { loadDaySummary } from '$lib/server/day-summary';
import type { PageServerLoad } from './$types';

const SOURCES = ['BO', 'CAJA_1', 'CAJA_2', 'DISTRIBUIDORA'];

// Desde el backoffice se ve cualquier caja; por defecto la Caja 2, donde se vende (la 1 fue de prueba).
export const load: PageServerLoad = ({ url }) => {
	const caja = url.searchParams.get('caja') ?? '';
	return loadDaySummary(url, SOURCES.includes(caja) ? caja : 'CAJA_2');
};
