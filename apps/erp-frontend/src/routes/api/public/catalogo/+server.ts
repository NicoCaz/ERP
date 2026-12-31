import { json } from "@sveltejs/kit";
import { and, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "$lib/server/db";
import { offersService } from "$lib/server/offers";
import { reportEvent } from "$lib/server/observability";
import { extractSafeErrorCode } from "$lib/observability-sanitize";
import type { RequestHandler } from "./$types";

const corsHeaders = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type",
	"Cache-Control": "public, max-age=180, stale-while-revalidate=600"
};

// The public list shows only what the shop really sells.
const RECENT_SALES_MONTHS = 2;
// Law 26.687 bans tobacco advertising, so these never reach the public site.
const HIDDEN_CATEGORIES = ["Cigarrillos y accesorios"];

export const OPTIONS: RequestHandler = async () => {
	return new Response(null, { headers: corsHeaders });
};

export const GET: RequestHandler = async ({ locals, route }) => {
	try {
		const soldSince = new Date();
		soldSince.setMonth(soldSince.getMonth() - RECENT_SALES_MONTHS);

		// Tiers, products and recent sales are essential: their failure is a 503, never a cached empty catalog.
		// Offers and settings degrade to defaults.
		const [defaultTier, mayoristaTier, rawProducts, recentSales, rawOffers, settings] = await Promise.all([
			db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.isDefault, true) }),
			db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.name, "Mayorista") }),
			db.query.products.findMany({
				where: eq(schema.products.isActive, true),
				with: {
					category: true,
					prices: { with: { priceTier: true } },
					inventory: true
				},
				orderBy: (p, { asc }) => asc(p.name)
			}),
			db
				.selectDistinct({ productId: schema.orderItems.productId })
				.from(schema.orderItems)
				.innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
				.where(and(inArray(schema.orders.status, ["CONFIRMED", "DELIVERED"]), gte(schema.orders.createdAt, soldSince))),
			offersService.getOffers().catch(() => []),
			db.query.settings.findFirst().catch(() => null)
		]);

		const soldIds = new Set(recentSales.map((r) => r.productId));
		const visibleProducts = rawProducts.filter(
			(p) => soldIds.has(p.id) && !HIDDEN_CATEGORIES.includes(p.category?.name ?? "")
		);
		const visibleIds = new Set(visibleProducts.map((p) => p.id));

		const products = visibleProducts.map((p) => {
			const pricesList = p.prices || [];
			// Retail (default tier) only: a product with just a wholesale price has no public price.
			const retailPriceRow = defaultTier
				? pricesList.find((pr) => pr.priceTierId === defaultTier.id)
				: pricesList.find((pr) => pr.priceTier?.isDefault);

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

		const visibleOffers = rawOffers.filter((o) => o.items.every((it) => visibleIds.has(it.productId)));
		const offers = visibleOffers.map((o) => ({
			id: o.id,
			name: o.name || "Promo",
			type: o.type,
			totalPrice: o.totalPrice && Number(o.totalPrice) > 0 ? Number(o.totalPrice) : null,
			discountType: o.discountType,
			discountPercent: o.discountPercent ? Number(o.discountPercent) : null,
			payQuantity: o.payQuantity,
			items: (o.items || []).map((it) => ({
				productId: it.productId,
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
		console.error("Public catalog unavailable:", err);
		reportEvent({
			level: "error",
			source: "db",
			event: "public_catalog_unavailable",
			requestId: locals.requestId,
			routePattern: route.id,
			status: 503,
			errorCode: extractSafeErrorCode(err)
		});
		return json(
			{ message: "Catálogo no disponible. Probá de nuevo en unos minutos." },
			{ status: 503, headers: { ...corsHeaders, "Cache-Control": "no-store" } }
		);
	}
};
