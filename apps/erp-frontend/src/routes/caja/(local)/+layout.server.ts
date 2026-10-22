import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ cookies, url }) => {
	const cajaParam = url.searchParams.get('caja');
	let cajaNumber = cajaParam ? parseInt(cajaParam, 10) : parseInt(cookies.get('caja_terminal') || '1', 10);
	if (isNaN(cajaNumber) || cajaNumber < 1) cajaNumber = 1;

	if (cajaParam) {
		cookies.set('caja_terminal', String(cajaNumber), {
			path: '/',
			maxAge: 60 * 60 * 24 * 365,
			httpOnly: false,
			sameSite: 'lax'
		});
	}

	return { cajaNumber };
};
