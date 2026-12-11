import { json } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { db, schema } from "$lib/server/db";
import { offersService } from "$lib/server/offers";
import type { RequestHandler } from "./$types";

const corsHeaders = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type",
	"Cache-Control": "public, max-age=180, stale-while-revalidate=600"
};

export const OPTIONS: RequestHandler = async () => {
	return new Response(null, { headers: corsHeaders });
};

export const GET: RequestHandler = async () => {
	try {
		const [defaultTier, mayoristaTier, rawProducts, rawOffers, settings] = await Promise.all([
			db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.isDefault, true) }).catch(() => null),
			db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.name, "Mayorista") }).catch(() => null),
			db.query.products.findMany({
				where: eq(schema.products.isActive, true),
				with: {
					category: true,
					prices: { with: { priceTier: true } },
					inventory: true
				},
				orderBy: (p, { asc }) => asc(p.name)
			}).catch(() => []),
			offersService.getOffers().catch(() => []),
			db.query.settings.findFirst().catch(() => null)
		]);

		const products = (rawProducts || []).map((p) => {
			const pricesList = p.prices || [];
			const retailPriceRow =
				(defaultTier ? pricesList.find((pr) => pr.priceTierId === defaultTier.id) : null) ??
				pricesList.find((pr) => pr.priceTier?.isDefault) ??
				pricesList[0];

			const wholesalePriceRow =
				(mayoristaTier ? pricesList.find((pr) => pr.priceTierId === mayoristaTier.id) : null) ??
				pricesList.find((pr) => pr.priceTier && !pr.priceTier.isDefault);

			const retailPrice = retailPriceRow && Number(retailPriceRow.price) > 0 ? Number(retailPriceRow.price) : null;
			const wholesalePrice = wholesalePriceRow && Number(wholesalePriceRow.price) > 0 ? Number(wholesalePriceRow.price) : null;

			return {
				id: p.id,
				name: p.name || "Sin nombre",
				sku: p.sku || null,
				category: p.category?.name || "General",
				unitLabel: p.unitLabel || "unidad",
				imageUrl: p.imageUrl || null,
				price: retailPrice,
				// Wholesale prices are private (see /mayorista). The public site only checks
				// `wholesalePrice > 0` to filter its wholesale mode, so send a flag-like value.
				wholesalePrice: wholesalePrice ? 1 : null,
				inStock: (p.inventory?.quantity ?? 0) > 0
			};
		});

		const offers = (rawOffers || []).map((o) => ({
			id: o.id,
			name: o.name || "Promo",
			type: o.type,
			totalPrice: o.totalPrice && Number(o.totalPrice) > 0 ? Number(o.totalPrice) : null,
			discountType: o.discountType,
			discountPercent: o.discountPercent ? Number(o.discountPercent) : null,
			payQuantity: o.payQuantity,
			items: (o.items || []).map((it) => ({
				productName: it.product?.name || "Producto",
				quantity: it.quantity || 1
			}))
		}));

		return json(
			{
				businessName: settings?.businessName ?? "Sede de Bebidas",
				phone: settings?.phone ?? "",
				whatsappNumber: settings?.whatsappNumber ?? settings?.phone ?? "",
				total: products.length,
				products,
				offers
			},
			{ headers: corsHeaders }
		);
	} catch (err) {
		return json(
			{
				businessName: "Sede de Bebidas",
				phone: "",
				whatsappNumber: "",
				total: 0,
				products: [],
				offers: []
			},
			{ headers: corsHeaders }
		);
	}
};
