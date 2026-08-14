import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ cookies, locals }) => {
	return {
		token: cookies.get('jwt') ?? null,
		user: locals.user
	};
};
