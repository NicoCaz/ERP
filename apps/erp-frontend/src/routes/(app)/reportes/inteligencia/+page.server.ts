import { requireAdmin } from '$lib/server/auth';
import { getCommercialInsights } from '$lib/server/commercial-insights';
import type { Segment } from '$lib/commercial-model';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	requireAdmin(locals);
	const segment: Segment = url.searchParams.get('segmento') === 'todo' ? 'todo' : 'minorista';

	return {
		segment,
		// Streamed, never awaited: the shell renders without waiting for the DB or Open-Meteo.
		insights: getCommercialInsights(segment).then(
			(data) => ({ ok: true as const, data }),
			(err) => {
				console.error('[inteligencia] insights failed:', err instanceof Error ? err.message : err);
				return {
					ok: false as const,
					error: 'No se pudieron calcular los indicadores en este momento. Reintentá en unos segundos.'
				};
			}
		)
	};
};
