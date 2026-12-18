/** q / page / limit / sort de un listado paginado server-side (`?q=&page=&limit=&sort=desc`). */
export function listParams(url: URL) {
	const int = (key: string) => Math.trunc(Number(url.searchParams.get(key))) || 0;
	return {
		q: url.searchParams.get('q')?.trim() ?? '',
		desc: url.searchParams.get('sort') === 'desc',
		sort: (url.searchParams.get('sort') === 'desc' ? 'desc' : 'asc') as 'desc' | 'asc',
		// Clamped: a hand-edited `?page=-3` or `?limit=100000` never reaches SQL as OFFSET/LIMIT.
		page: Math.max(1, int('page') || 1),
		limit: Math.min(200, Math.max(1, int('limit') || 50))
	};
}
