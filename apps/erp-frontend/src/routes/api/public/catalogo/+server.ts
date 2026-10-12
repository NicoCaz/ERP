import { json } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { db, schema } from "$lib/server/db";
import type { RequestHandler } from "./\$types";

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
	const [defaultTier, rawProducts, settings] = await Promise.all([
		db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.isDefault, true) }),
		db.query.products.findMany({
			where: eq(schema.products.isActive, true),
			with: {
				category: true,
				prices: { with: { priceTier: true } },
				inventory: true
			},
			orderBy: (p, { asc }) => asc(p.name)
		}),
		db.query.settings.findFirst()
	]);

	const products = rawProducts
		.map((p) => {
			const priceRow =
				(defaultTier ? p.prices.find((pr) => pr.priceTierId === defaultTier.id) : null) ??
				p.prices.find((pr) => pr.priceTier?.isDefault) ??
				p.prices[0];

			if (!priceRow || Number(priceRow.price) <= 0) return null;

			return {
				id: p.id,
				name: p.name,
				sku: p.sku,
				category: p.category?.name ?? "Otros",
				unitLabel: p.unitLabel,
				imageUrl: p.imageUrl,
				price: Number(priceRow.price),
				inStock: (p.inventory?.quantity ?? 0) > 0
			};
		})
		.filter((p) => Boolean(p));

	return json(
		{
			businessName: settings?.businessName ?? "Sede de Bebidas",
			phone: settings?.phone ?? "",
			whatsappNumber: settings?.whatsappNumber ?? settings?.phone ?? "",
			total: products.length,
			products
		},
		{ headers: corsHeaders }
	);
};
