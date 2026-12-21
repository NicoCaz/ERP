const MAX_PAGE = 1_000_000;

/** Safe integer from a query value, or 0 (`1e309`, `NaN`, `9007199254740993` all give 0). */
function safeInt(raw: string | null): number {
	const n = Math.trunc(Number(raw));
	return Number.isSafeInteger(n) ? n : 0;
}

/** `?page=` as 1..MAX_PAGE; anything else is page 1. Shared by listParams and <Pagination>. */
export function parsePage(raw: string | null): number {
	return Math.min(MAX_PAGE, Math.max(1, safeInt(raw) || 1));
}

/** `?order=` column key; prototype names (`__proto__`, `constructor`…) would slip through `MAP[order]`. */
function orderKey(raw: string | null): string {
	const key = raw?.trim() ?? '';
	return key in Object.prototype ? '' : key;
}

/**
 * q / page / limit / sort of a list (`?q=&page=&limit=&order=<column>&sort=desc`).
 * `order` is the raw column key; each loader maps it through its own whitelist (empty = default column).
 */
export function listParams(url: URL) {
	return {
		q: url.searchParams.get('q')?.trim() ?? '',
		order: orderKey(url.searchParams.get('order')),
		desc: url.searchParams.get('sort') === 'desc',
		sort: (url.searchParams.get('sort') === 'desc' ? 'desc' : 'asc') as 'desc' | 'asc',
		// Clamped: a hand-edited `?page=-3` or `?limit=100000` never reaches SQL as OFFSET/LIMIT.
		page: parsePage(url.searchParams.get('page')),
		limit: Math.min(200, Math.max(1, safeInt(url.searchParams.get('limit')) || 50))
	};
}
