/**
 * Name search for what people say out loud: ignores accents, reads sizes in any form
 * ("litro y medio" = "1.5L" = "1.500") and tolerates misheard brands. Pure, runs in memory.
 */
const NUMBER_WORDS: Record<string, string> = { un: '1', uno: '1', una: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5' };

const STOP_WORDS = new Set(
	('de del el la los las un una unos unas y en para con por favor precio precios costo stock cuanto cuanta cuantos cuantas ' +
		'sale cuesta traeme dame tene tenes tenemos hay queda quedan solo quiero informacion disponible disponibles que me').split(' ')
);

const fold = (text: string) =>
	text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');

const thousandths = (n: string) => ` ${Math.round(Number(n.replace(',', '.')) * 1000)} `;

/** Words to compare. Litres and kilos become ml and g, so every spelling of a size is the same number. */
export function searchTokens(text: string): string[] {
	const UNIT = '(?:litros?|ltros?|ltrs?|lts?|l|kilos?|kg)';
	const s = fold(text)
		.replace(/\btres cuartos?\b/g, ' 750 ')
		.replace(/\bmedio (?:litro|kilo)\b/g, ' 500 ')
		.replace(new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join('|')})(?= (?:${UNIT}\\b|y (?:medio|cuarto)|(?:y |con )?veinticinco))`, 'g'), (w) => NUMBER_WORDS[w])
		.replace(/\bveinticinco\b/g, '25')
		.replace(new RegExp(`(?<!\\d ?)\\b${UNIT} y (medio|cuarto)\\b`, 'g'), '1 y $1')
		.replace(new RegExp(`\\b(\\d) ?(?:${UNIT} )?y medio\\b`, 'g'), '$1.5')
		.replace(new RegExp(`\\b(\\d) ?(?:${UNIT} )?y cuarto\\b`, 'g'), '$1.25')
		.replace(/\b([1-9]) (?:y |con )?25\b/g, '$1.25')
		.replace(/\bde litro\b/g, ' 1000 ')
		// "1.5L", "2 litros", "2.L"
		.replace(new RegExp(`(?<![\\d.,])(\\d+(?:[.,]\\d+)?)[.,]? ?${UNIT}\\b`, 'g'), (_m, n) => thousandths(n))
		// "1.500", "2,25": a bare decimal is a size in litres
		.replace(/(?<![\d.,])(\d[.,]\d{1,3})(?![\d.,])/g, (_m, n) => thousandths(n))
		.replace(/(\d) ?(?:ml|cc|cm|grs?|g)\b/g, '$1 ');
	return s.split(/[^a-z0-9]+/).filter((t) => t && !STOP_WORDS.has(t) && (t.length > 1 || /\d/.test(t)));
}

/** Text a product is searched by. The Branca bottles are named without "fernet". */
export const productSearchText = (p: { name: string; category?: { name: string } | null }) =>
	`${p.name} ${p.category?.name ?? ''} ${/branca/i.test(p.name) ? 'fernet' : ''}`;

/** True when `a` and `b` are at most `max` single-letter edits apart. */
function within(a: string, b: string, max: number): boolean {
	if (Math.abs(a.length - b.length) > max) return false;
	let row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const next = [i];
		for (let j = 1; j <= b.length; j++)
			next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		row = next;
	}
	return row[b.length] <= max;
}

const isNumber = (t: string) => /^\d+$/.test(t);

/** 0 = no match, 1 = same word. */
function similarity(query: string, word: string): number {
	if (query === word) return 1;
	if (isNumber(query) || isNumber(word)) return 0;
	const q = query.length > 4 ? query.replace(/s$/, '') : query;
	const w = word.length > 4 ? word.replace(/s$/, '') : word;
	if (q === w) return 1;
	if (q.length >= 3 && w.startsWith(q)) return 0.9;
	if (q.length >= 5 && within(q, w, q.length >= 8 ? 2 : 1)) return 0.85;
	return 0;
}

/**
 * Best matches first. Rare words weigh more than common ones, and words no row has are
 * returned in `unknown` instead of emptying the result. When no row has every word, the
 * nearest ones are returned.
 * ponytail: scans every row per search, fine for a few thousand products.
 */
export function searchByText<T>(rows: T[], query: string, textOf: (row: T) => string): { matches: T[]; unknown: string[] } {
	const tokens = [...new Set(searchTokens(query))];
	const words = rows.map((row) => {
		const ws = searchTokens(textOf(row));
		// "cocacola", "7up", "redbull": also compare neighbours written together.
		return [...ws, ...ws.slice(1).flatMap((w, i) => (isNumber(ws[i] + w) ? [] : [ws[i] + w]))];
	});
	const scores = tokens.map((t) => {
		const perRow = words.map((ws) => Math.max(0, ...ws.map((w) => similarity(t, w))));
		// A word spelled right in the catalogue is not a misheard version of another one.
		return perRow.some((s) => s >= 0.9) ? perRow.map((s) => (s >= 0.9 ? s : 0)) : perRow;
	});
	const known = scores.flatMap((perRow, i) => {
		const found = perRow.filter((s) => s > 0).length;
		// Sizes only refine: "quilmes 710" must fall back to other Quilmes, not to other 710s.
		return found ? [{ perRow, weight: Math.log(1 + rows.length / found) * (isNumber(tokens[i]) ? 0.2 : 1) }] : [];
	});
	const ranked = rows
		.map((row, i) => ({
			row,
			hits: known.filter((k) => k.perRow[i] > 0).length,
			score: known.reduce((sum, k) => sum + k.perRow[i] * k.weight, 0),
			length: words[i].length
		}))
		.filter((r) => r.score > 0)
		.sort((a, b) => b.score - a.score || a.length - b.length);
	const complete = ranked.filter((r) => r.hits === known.length);
	const best = ranked[0]?.score ?? 0;
	return {
		matches: (complete.length ? complete : ranked.filter((r) => r.score >= best * 0.8)).map((r) => r.row),
		unknown: tokens.filter((_t, i) => !scores[i].some((s) => s > 0))
	};
}
