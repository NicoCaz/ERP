import { loadDaySummary } from '$lib/server/day-summary';
import type { PageServerLoad } from './$types';

// Solo lo cargado desde el backoffice (Ventas → Pedidos); cada caja imprime el suyo.
export const load: PageServerLoad = ({ url }) => loadDaySummary(url, 'BO');
