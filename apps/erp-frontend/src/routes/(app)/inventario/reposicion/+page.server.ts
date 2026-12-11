import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({
	items: await inventoryService.getRestockSuggestions()
});
