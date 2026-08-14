import { json } from '@sveltejs/kit';
import { settingsService } from '$lib/server/settings';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const settings = await settingsService.getSettings();
	return json(settings);
};

export const PATCH: RequestHandler = async ({ request }) => {
	const body = await request.json();
	const settings = await settingsService.updateSettings(body);
	return json(settings);
};
