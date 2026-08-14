import { usersService } from '$lib/server/users';
import type { PageServerLoad } from './$types';

export interface User {
	id: string;
	username: string;
	role: string;
	isActive: boolean;
	createdAt: string;
}

export const load: PageServerLoad = async () => {
	try {
		const users = await usersService.findAll();
		return { users };
	} catch (e) {
		console.error('Error cargando usuarios:', e);
		return { users: [] };
	}
};
