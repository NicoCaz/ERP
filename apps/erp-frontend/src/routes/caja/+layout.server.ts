import { reportHandledError } from '$lib/server/report-error';
import { countPendingPriceSigns } from '$lib/server/price-signs';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => ({
	user: locals.user,
	signAlertCount: locals.user ? await countPendingPriceSigns().catch((err) => (reportHandledError(err), 0)) : 0
});
