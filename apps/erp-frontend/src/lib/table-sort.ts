// Client-side search and sort for lists the loader returns whole (no server pagination).
// URL-driven like the server lists: <SearchForm> sets ?q=, <SortHeader key=…> sets ?order=&sort=.

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

function comparable(v: unknown): number | string | null {
	if (v === null || v === undefined || v === '') return null;
	if (v instanceof Date) return v.getTime();
	if (typeof v === 'number' || typeof v === 'boolean') return Number(v);
	const s = String(v);
	// Drizzle returns numeric/decimal columns as strings.
	return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s;
}

/** Sorted copy; empty values go last in both directions. No getter = original order. */
export function sortRows<T>(rows: T[], get: ((row: T) => unknown) | undefined, dir: 'asc' | 'desc'): T[] {
	if (!get) return rows;
	const sign = dir === 'desc' ? -1 : 1;
	return rows
		.map((row) => ({ row, key: comparable(get(row)) }))
		.sort((a, b) => {
			if (a.key === null || b.key === null) return a.key === b.key ? 0 : a.key === null ? 1 : -1;
			if (typeof a.key === 'number' && typeof b.key === 'number') return sign * (a.key - b.key);
			return sign * collator.compare(String(a.key), String(b.key));
		})
		.map((x) => x.row);
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** True when every word of `q` appears in some field (case- and accent-insensitive). */
export function matchesQuery(q: string, ...fields: unknown[]): boolean {
	const words = fold(q).split(/\s+/).filter(Boolean);
	if (!words.length) return true;
	const text = fold(fields.filter((f) => f !== null && f !== undefined).join(' '));
	return words.every((w) => text.includes(w));
}

export type ItemSort = 'added' | 'name';

/**
 * View of a list being built (order or purchase lines): filtered by name and sorted by load
 * order or name, without touching the list itself. `index` points into `items`, so edits and
 * removals keep using it. Rows without a name yet are still being filled in: always shown.
 */
export function viewItems<T>(items: T[], name: (item: T) => string, q: string, sort: ItemSort, dir: 'asc' | 'desc') {
	const rows = items
		.map((item, index) => ({ item, index }))
		.filter((r) => !name(r.item) || matchesQuery(q, name(r.item)));
	return sortRows(rows, sort === 'name' ? (r) => name(r.item) : (r) => r.index, dir);
}
