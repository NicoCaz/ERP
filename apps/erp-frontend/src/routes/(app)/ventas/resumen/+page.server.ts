import { loadDaySummary } from '$lib/server/day-summary';
import type { PageServerLoad } from './$types';

const SOURCES = ['BO', 'CAJA_1', 'CAJA_2', 'DISTRIBUIDORA'];

// Desde el backoffice se ve cualquier caja; por defecto lo cargado en Ventas → Pedidos.
export const load: PageServerLoad = ({ url }) => {
	const caja = url.searchParams.get('caja') ?? '';
	return loadDaySummary(url, SOURCES.includes(caja) ? caja : 'BO');
};
