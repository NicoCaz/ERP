/** q / page / limit de un listado paginado server-side (`?q=&page=&limit=`). */
export function listParams(url: URL) {
	return {
		q: url.searchParams.get('q')?.trim() ?? '',
		page: Number(url.searchParams.get('page')) || 1,
		limit: Number(url.searchParams.get('limit')) || 50
	};
}
