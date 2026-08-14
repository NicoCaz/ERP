import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ cookies }) => {
	cookies.delete('jwt', { path: '/' });
	throw redirect(303, '/caja/login');
};
