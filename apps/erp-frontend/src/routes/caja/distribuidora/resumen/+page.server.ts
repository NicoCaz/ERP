import { loadDaySummary } from '$lib/server/day-summary';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => loadDaySummary(url, 'DISTRIBUIDORA');
