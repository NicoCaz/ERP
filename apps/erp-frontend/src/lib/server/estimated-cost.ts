import { sql, type SQL } from 'drizzle-orm';
import { db, schema } from './db';
import { RETAIL_MARKUP, WHOLESALE_MARKUP } from '$lib/estimated-cost';

/**
 * SQL twin of `estimateCost`: scalar subquery, NULL when there is no usable price or the product
 * does not manage stock. Pass the outer product id with literal identifiers (`sql\`"Product"."id"\``):
 * Drizzle drops the table prefix of `${column}` in single-table selects.
 */
export const estimatedCostSql = (productId: SQL): SQL<string | null> =>
	sql<string | null>`(select round(coalesce(
		nullif(max(ec_pp."price") filter (where ec_t."name" = 'Mayorista'), 0) / ${sql.raw(String(WHOLESALE_MARKUP))},
		nullif(max(ec_pp."price") filter (where ec_t."isDefault"), 0) / ${sql.raw(String(RETAIL_MARKUP))}
	), 2)
	from "ProductPrice" ec_pp
	join "PriceTier" ec_t on ec_t."id" = ec_pp."priceTierId"
	join "Product" ec_p on ec_p."id" = ec_pp."productId" and ec_p."isStockManaged"
	where ec_pp."productId" = ${productId})`;

/**
 * Per product: today's estimate and since when it has a real cost. A sale line's cost is estimated
 * when it was saved as 0 or before `realSince` (sales keep the estimate used at that moment).
 */
export const costBasis = () =>
	db
		.select({
			productId: schema.products.id,
			estimate: sql<string | null>`${estimatedCostSql(sql`"Product"."id"`)}`.as('estimate'),
			realSince: sql<Date | null>`(select min(ec_m."createdAt") from "StockMovement" ec_m
				where ec_m."productId" = "Product"."id" and ec_m."type" in ('PURCHASE', 'COST_CORRECTION') and ec_m."unitCost" > 0)`
				.mapWith(schema.stockMovements.createdAt)
				.as('realSince'),
		})
		.from(schema.products);
