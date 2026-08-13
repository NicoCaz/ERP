import { posService } from '$lib/services/pos.service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const session = await posService.getActiveSession(options);
		return { session };
	} catch {
		return { session: null };
	}
};
