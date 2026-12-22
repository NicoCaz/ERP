import { argentineDayRangeUtc, todayInArgentina } from './pos-invoicing.js';

const HOUR = 60 * 60 * 1000;
const WEEK = 7 * 24 * HOUR;

/** Tills are normally closed the next morning (about 24 h): past this, someone forgot. */
const LEFT_OPEN_HOURS = 36;
/** Days of stock left, at the pace of the last 30 days, to call a product "running out". */
const RUNNING_OUT_DAYS = 3;

/** Same weekday, only up to the same time: a half day never looks like a bad day. */
export function sameTimeLastWeek(now = new Date()): { from: Date; to: Date } {
	const { from } = argentineDayRangeUtc(todayInArgentina(now));
	return { from: new Date(from.getTime() - WEEK), to: new Date(now.getTime() - WEEK) };
}

export const isLeftOpen = (openedAt: Date, now = new Date()): boolean =>
	now.getTime() - openedAt.getTime() > LEFT_OPEN_HOURS * HOUR;

type StockRow = { counted: boolean; soldAtZero: boolean; sold: number; coverageDays: number | null };

/** Only products that sell. A stock that is not real (never loaded, or sold after zero) needs a count, not a purchase. */
export function stockAlerts<T extends StockRow>(rows: T[]): { runningOut: T[]; uncounted: number } {
	const selling = rows.filter((r) => r.sold > 0);
	const isReal = (r: T) => r.counted && !r.soldAtZero;
	return {
		runningOut: selling
			.filter((r) => isReal(r) && (r.coverageDays ?? Infinity) <= RUNNING_OUT_DAYS)
			.sort((a, b) => (a.coverageDays ?? 0) - (b.coverageDays ?? 0) || b.sold - a.sold),
		uncounted: selling.filter((r) => !isReal(r)).length
	};
}
