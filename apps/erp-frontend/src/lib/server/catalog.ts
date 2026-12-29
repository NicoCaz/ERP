import { reportHandledError } from './report-error';
import { productSearchText, searchByText } from '$lib/product-search';
import crypto from "node:crypto";
import { env } from "./env";
import { and, asc, eq, ilike, inArray, ne, or, sql, type Column, type SQL } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { db, schema } from './db';
import { barcodeQueryVariants } from '$lib/barcode-query';
import { priceChanged } from './price-changed';
import { offersService } from './offers';

export class BusinessError extends Error {
  constructor(message: string, public status: number, public code: string) {
    super(message);
  }
}

/** Corre fn y convierte un BusinessError en la respuesta HTTP que le corresponde. */
export async function run<T>(fn: () => T | Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof BusinessError) error(err.status, { message: err.message, code: err.code });
    throw err;
  }
}

export const CategoryNotFoundError = () =>
  new BusinessError('Categoría no encontrada.', 404, 'CATEGORY_NOT_FOUND');
export const ProductNotFoundError = () =>
  new BusinessError('Producto no encontrado.', 404, 'PRODUCT_NOT_FOUND');
type SkuLookup = NonNullable<Awaited<ReturnType<typeof findProductBySku>>>;

export const DuplicateSkuError = (existing: SkuLookup, attempted?: string) => {
  const code = attempted ?? existing.sku ?? existing.barcode;
  return new BusinessError(
    existing.isActive === false
      ? `El código "${code}" ya está en "${existing.name}" (producto desactivado).`
      : `El código "${code}" ya está cargado en "${existing.name}".`,
    409,
    'DUPLICATE_SKU',
  );
};
export const PriceTierNotFoundError = () =>
  new BusinessError('Lista de precios no encontrada.', 404, 'PRICE_TIER_NOT_FOUND');

type NewCategory = Partial<typeof schema.categories.$inferInsert> & { name: string };
type NewProduct = Partial<typeof schema.products.$inferInsert> & {
  name: string;
  categoryId: string;
};

function normalizeSku(sku: string | null | undefined): string | null {
  const trimmed = sku?.trim() ?? '';
  return trimmed.length > 0 ? trimmed.toUpperCase() : null;
}

async function findProductBySku(sku: string, excludeId?: string) {
  const skuLower = sku.toLowerCase();
  const match = or(
    sql`lower(${schema.products.sku}) = ${skuLower}`,
    sql`lower(${schema.products.barcode}) = ${skuLower}`,
  );
  return db.query.products.findFirst({
    where: excludeId ? and(match, ne(schema.products.id, excludeId)) : match,
    columns: { id: true, name: true, sku: true, barcode: true, isActive: true },
  });
}

/** Búsqueda de productos (POS, B2B y catálogo): código de barras exacto si parece barcode; si no, ILIKE nombre/SKU/código por palabras. */
export function productSearchWhere(query: string) {
  const trimmed = query.trim();
  const variants = barcodeQueryVariants(trimmed);
  if (variants) {
    return or(
      inArray(schema.products.barcode, variants),
      inArray(schema.products.sku, variants)
    )!;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length === 0) return undefined;
  const wordConditions = words.map((w) =>
    or(
      ilike(schema.products.name, `%${w}%`),
      ilike(schema.products.sku, `%${w}%`),
      ilike(schema.products.barcode, `%${w}%`)
    )!
  );
  return and(...wordConditions);
}

/**
 * Active products for a search box: the word/SKU/barcode match of productSearchWhere, plus what a
 * person would write ("coca litro y medio", "limón"). Empty when nothing is close.
 */
export async function findProductIds(query: string): Promise<string[]> {
  const isActive = eq(schema.products.isActive, true);
  const [exact, rows] = await Promise.all([
    db.select({ id: schema.products.id }).from(schema.products).where(and(isActive, productSearchWhere(query))),
    db.query.products.findMany({ where: isActive, columns: { id: true, name: true }, with: { category: { columns: { name: true } } } }),
  ]);
  return [...new Set([...exact, ...searchByText(rows, query, productSearchText).matches].map((p) => p.id))];
}

export const catalogService = {
  async getCategories() {
    return db.query.categories.findMany({
      where: eq(schema.categories.isActive, true),
      orderBy: (c, { asc }) => asc(c.name),
    });
  },

  async createCategory(data: NewCategory) {
    if (data.parentId) {
      const parent = await db.query.categories.findFirst({
        where: eq(schema.categories.id, data.parentId),
      });
      if (!parent) throw CategoryNotFoundError();
    }
    const [category] = await db.insert(schema.categories).values(data).returning();
    return category;
  },

  async deleteCategory(id: string) {
    const category = await db.query.categories.findFirst({ where: eq(schema.categories.id, id) });
    if (!category) throw CategoryNotFoundError();

    const activeProducts = await db.$count(
      schema.products,
      and(eq(schema.products.categoryId, id), eq(schema.products.isActive, true)),
    );
    if (activeProducts > 0) throw new BusinessError(
      'No se puede eliminar una categoría que contiene productos activos.',
      409,
      'CATEGORY_HAS_PRODUCTS',
    );

    await db
      .update(schema.categories)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(schema.categories.id, id));
  },

  async getProducts(filters: { search?: string; page?: number; limit?: number; order?: string; desc?: boolean } = {}) {
    const { search, page = 1, limit = 50, order = '', desc = false } = filters;
    const offset = (page - 1) * limit;

    const searchCondition = search ? productSearchWhere(search) : undefined;
    const where = searchCondition
      ? and(eq(schema.products.isActive, true), searchCondition)
      : eq(schema.products.isActive, true);

    const data = await db.query.products.findMany({
      where,
      with: {
        category: true,
        prices: { with: { priceTier: true } },
        inventory: true,
      },
      orderBy: (p, o) => {
        // Relational orderBy re-aliases every Column to the root table, so the correlated
        // subqueries name their inner tables with raw SQL and only reference the outer `p.id`.
        const price = (isDefault: boolean) =>
          sql`(select min(pp."price") from "ProductPrice" pp join "PriceTier" t on t."id" = pp."priceTierId" where pp."productId" = ${p.id} and t."isDefault" = ${isDefault})`;
        const sorts: Record<string, SQL | Column> = {
          sku: p.sku,
          category: sql`(select c."name" from "Category" c where c."id" = ${p.categoryId})`,
          retail: price(true),
          wholesale: price(false),
          stock: sql`coalesce((select i."quantity" from "Inventory" i where i."productId" = ${p.id}), 0)`,
          active: p.isActive,
        };
        const key = Object.hasOwn(sorts, order) ? sorts[order] : p.name;
        return [sql`${key} ${sql.raw(desc ? 'desc' : 'asc')} nulls last`, o.asc(p.id)];
      },
      limit,
      offset,
    });
    const total = await db.$count(schema.products, where);

    return { data, total, page, limit };
  },

  async lookupBySku(sku: string, excludeId?: string) {
    const normalized = normalizeSku(sku);
    if (!normalized) return null;
    return (await findProductBySku(normalized, excludeId)) ?? null;
  },

  async getProductById(id: string) {
    const product = await db.query.products.findFirst({
      where: eq(schema.products.id, id),
      with: { prices: { with: { priceTier: true } } },
    });
    if (!product) throw ProductNotFoundError();
    return product;
  },

  async createProduct(data: NewProduct) {
    const sku = normalizeSku(data.sku);
    if (sku) {
      const existing = await findProductBySku(sku);
      if (existing) throw DuplicateSkuError(existing, sku);
    }

    const category = await db.query.categories.findFirst({
      where: eq(schema.categories.id, data.categoryId),
    });
    if (!category) throw CategoryNotFoundError();

    const [product] = await db
      .insert(schema.products)
      .values({ ...data, sku })
      .returning();
    return product;
  },

  async updateProduct(id: string, data: Partial<NewProduct>) {
    const product = await db.query.products.findFirst({ where: eq(schema.products.id, id) });
    if (!product) throw ProductNotFoundError();

    const patch: Partial<NewProduct> = { ...data };
    if ('sku' in data) {
      const sku = normalizeSku(data.sku);
      if (product.sku === 'MONTO-AJUSTE' && sku !== 'MONTO-AJUSTE') throw new BusinessError(
        'El SKU MONTO-AJUSTE es interno de caja y no se puede cambiar.',
        409,
        'SKU_LOCKED',
      );
      if (sku && sku !== product.sku) {
        const existing = await findProductBySku(sku, id);
        if (existing) throw DuplicateSkuError(existing, sku);
      }
      patch.sku = sku;
    }

    if (patch.categoryId) {
      const category = await db.query.categories.findFirst({
        where: eq(schema.categories.id, patch.categoryId),
      });
      if (!category) throw CategoryNotFoundError();
    }
    const [updated] = await db
      .update(schema.products)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.products.id, id))
      .returning();
    return updated;
  },

  async getPriceTiers() {
    return db.query.priceTiers.findMany({
      where: eq(schema.priceTiers.isActive, true),
      orderBy: (t, { asc }) => asc(t.name),
    });
  },

  async createPriceTier(data: { name: string; isDefault?: boolean; isActive?: boolean }) {
    if (data.isDefault) {
      await db
        .update(schema.priceTiers)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(eq(schema.priceTiers.isDefault, true));
    }
    const [tier] = await db.insert(schema.priceTiers).values(data).returning();
    return tier;
  },

  async setProductPrice(productId: string, data: { priceTierId: string; price: number }) {
    const product = await db.query.products.findFirst({ where: eq(schema.products.id, productId) });
    if (!product) throw ProductNotFoundError();
    const tier = await db.query.priceTiers.findFirst({
      where: eq(schema.priceTiers.id, data.priceTierId),
    });
    if (!tier) throw PriceTierNotFoundError();

    const existing = await db.query.productPrices.findFirst({
      where: and(
        eq(schema.productPrices.productId, productId),
        eq(schema.productPrices.priceTierId, data.priceTierId),
      ),
    });

    // Unique index "ProductPrice_productId_priceTierId_key" (migración init).
    const price = String(data.price);
    if (priceChanged(existing?.price, price)) {
      await db.insert(schema.priceSignAlerts).values({
        productId,
        productName: product.name,
        tierName: tier.isDefault ? 'Minorista' : tier.name,
        oldPrice: existing!.price,
        newPrice: price,
      });
    }
    const [row] = await db
      .insert(schema.productPrices)
      .values({ productId, priceTierId: data.priceTierId, price })
      .onConflictDoUpdate({
        target: [schema.productPrices.productId, schema.productPrices.priceTierId],
        set: { price, updatedAt: new Date() },
      })
      .returning();
    return row;
  },
  async getWholesalePriceList() {
    const [mayoristaTier, rawProducts, rawOffers, settings] = await Promise.all([
      db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.name, "Mayorista") }),
      db.query.products.findMany({
        where: eq(schema.products.isActive, true),
        with: {
          category: true,
          prices: { with: { priceTier: true } },
        },
        orderBy: (p, { asc }) => asc(p.name),
      }),
      offersService.getOffers().catch((err) => (reportHandledError(err), [])),
      db.query.settings.findFirst(),
    ]);

    const items = rawProducts
      .map((p) => {
        // No retail fallback: a product without a wholesale price must not be listed at the retail one.
        const wholesalePriceRow = p.prices.find((pr) => pr.priceTierId === mayoristaTier?.id);

        if (!wholesalePriceRow || Number(wholesalePriceRow.price) <= 0) return null;

        return {
          id: p.id,
          name: p.name,
          sku: p.sku,
          unitLabel: p.unitLabel,
          category: p.category?.name ?? "General",
          price: Number(wholesalePriceRow.price),
          updatedAt: wholesalePriceRow.updatedAt,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    // Offers are priced for retail: list only those that beat buying the same items at wholesale.
    const wholesalePrices = new Map(items.map((item) => [item.id, item.price]));
    const beatsWholesale = (o: (typeof rawOffers)[number]) => {
      if (o.discountType !== "FIXED" || !(Number(o.totalPrice) > 0)) return false;
      const total = o.items.reduce((sum, it) => sum + (wholesalePrices.get(it.productId) ?? NaN) * it.quantity, 0);
      return Number(o.totalPrice) < total - 0.005;
    };

    const offers = rawOffers.filter(beatsWholesale).map((o) => ({
      id: o.id,
      name: o.name || "Promo",
      type: o.type,
      totalPrice: o.totalPrice && Number(o.totalPrice) > 0 ? Number(o.totalPrice) : null,
      discountType: o.discountType,
      discountPercent: o.discountPercent ? Number(o.discountPercent) : null,
      payQuantity: o.payQuantity,
      items: (o.items || []).map((it) => ({
        productName: it.product?.name || "Producto",
        quantity: it.quantity || 1,
      })),
    }));

    return { items, offers, settings };
  },
};

export function getWholesaleShareKey(): string {
  return crypto.createHash("sha256").update(env.JWT_SECRET + "wholesale-access").digest("hex").slice(0, 16);
}
