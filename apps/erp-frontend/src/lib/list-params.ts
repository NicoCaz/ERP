/** q / page / limit / sort de un listado paginado server-side (`?q=&page=&limit=&sort=desc`). */
export function listParams(url: URL) {
	return {
		q: url.searchParams.get('q')?.trim() ?? '',
		desc: url.searchParams.get('sort') === 'desc',
		page: Number(url.searchParams.get('page')) || 1,
		limit: Number(url.searchParams.get('limit')) || 50
	};
}
