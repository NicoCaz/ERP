import { api } from '$lib/services/api';
import type { PageServerLoad } from './$types';

export interface User {
	id: string;
	username: string;
	role: string;
	isActive: boolean;
	createdAt: string;
}

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const users = await api.get<User[]>('/users', options);
		return { users, token };
	} catch (e) {
		console.error('Error cargando usuarios:', e);
		return { users: [], token };
	}
};
