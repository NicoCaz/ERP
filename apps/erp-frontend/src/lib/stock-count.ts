/** Quick stock count: which products to count first. Pure, runs under `node --test`. */
export const COUNT_GOAL = 100;

/**
 * `stock` is null when the product was never loaded; `sales` = times sold in the restock window;
 * `soldAtZero` = it kept selling after the system reached zero, so the zero is wrong.
 */
type CountRow = { id: string; name: string; stock: number | null; sales: number; soldAtZero: boolean };
export type CountView = 'pendientes' | 'todos';

const bySales = <T extends CountRow>(rows: T[]) =>
	[...rows].sort((a, b) => b.sales - a.sales || a.name.trim().localeCompare(b.name.trim(), 'es'));

/** Best sellers first. Pending = never loaded, or sold after the system reached zero. */
export function countQueue<T extends CountRow>(rows: T[], view: CountView): T[] {
	return bySales(view === 'todos' ? rows : rows.filter((r) => r.stock === null || r.soldAtZero));
}

/** How many of the `goal` best sellers have their stock loaded. */
export function countProgress(rows: CountRow[], goal = COUNT_GOAL) {
	const top = bySales(rows.filter((r) => r.sales > 0)).slice(0, goal);
	return { total: top.length, loaded: top.filter((r) => r.stock !== null).length };
}

/** Whole units typed by hand; null for anything else, so an empty box is never "0 units". */
export function parseCount(raw: unknown): number | null {
	const text = typeof raw === 'string' ? raw.trim() : '';
	return /^\d{1,6}$/.test(text) ? Number(text) : null;
}
