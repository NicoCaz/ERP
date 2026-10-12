import { catalogService } from "$lib/server/catalog";
import type { PageServerLoad } from "./\$types";

export const load: PageServerLoad = async () => {
	const data = await catalogService.getWholesalePriceList();
	return {
		items: data.items,
		settings: {
			businessName: data.settings?.businessName ?? "Sede de Bebidas",
			phone: data.settings?.phone ?? "",
			whatsappNumber: data.settings?.whatsappNumber ?? data.settings?.phone ?? "",
			address: data.settings?.address ?? ""
		}
	};
};
