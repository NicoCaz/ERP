import { and, eq, ilike, ne, or, count, sql } from 'drizzle-orm';
import { db, schema } from './db';

export class BusinessError extends Error {
  code: string;
  status: number;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const CategoryNotFoundError = () =>
  new BusinessError('Categoría no encontrada.', 404, 'CATEGORY_NOT_FOUND');
export const CategoryHasProductsError = () =>
  new BusinessError(
    'No se puede eliminar una categoría que contiene productos activos.',
    409,
    'CATEGORY_HAS_PRODUCTS',
  );
export const ProductNotFoundError = () =>
  new BusinessError('Producto no encontrado.', 404, 'PRODUCT_NOT_FOUND');
export type SkuLookup = {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  isActive: boolean;
};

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
export const SkuLockedError = () =>
  new BusinessError(
    'El SKU MONTO-AJUSTE es interno de caja y no se puede cambiar.',
    409,
    'SKU_LOCKED',
  );
export const PriceTierNotFoundError = () =>
  new BusinessError('Lista de precios no encontrada.', 404, 'PRICE_TIER_NOT_FOUND');
export const CannotDeactivateDefaultTierError = () =>
  new BusinessError(
    'No se puede eliminar la lista de precios por defecto.',
    409,
    'CANNOT_DEACTIVATE_DEFAULT_TIER',
  );

type NewCategory = Partial<typeof schema.categories.$inferInsert> & { name: string };
type NewProduct = Partial<typeof schema.products.$inferInsert> & {
  name: string;
  categoryId: string;
};

function normalizeSku(sku: string | null | undefined): string | null {
  const trimmed = sku?.trim() ?? '';
  return trimmed.length > 0 ? trimmed.toUpperCase() : null;
}

async function findProductBySku(sku: string, excludeId?: string): Promise<SkuLookup | undefined> {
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

export const catalogService = {
  // ─── CATEGORIES ───
  async getCategories(includeInactive = false) {
    return db.query.categories.findMany({
      where: includeInactive ? undefined : eq(schema.categories.isActive, true),
      orderBy: (c, { asc }) => asc(c.name),
    });
  },

  async getCategoryById(id: string) {
    const category = await db.query.categories.findFirst({
      where: eq(schema.categories.id, id),
    });
    if (!category) throw CategoryNotFoundError();
    const products = await db.query.products.findMany({
      where: and(eq(schema.products.categoryId, id), eq(schema.products.isActive, true)),
    });
    return { ...category, products };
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

  async updateCategory(id: string, data: Partial<NewCategory>) {
    const category = await db.query.categories.findFirst({ where: eq(schema.categories.id, id) });
    if (!category) throw CategoryNotFoundError();

    if (data.parentId) {
      const parent = await db.query.categories.findFirst({
        where: eq(schema.categories.id, data.parentId),
      });
      if (!parent) throw CategoryNotFoundError();
    }
    const [updated] = await db
      .update(schema.categories)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(schema.categories.id, id))
      .returning();
    return updated;
  },

  async deleteCategory(id: string) {
    const category = await db.query.categories.findFirst({ where: eq(schema.categories.id, id) });
    if (!category) throw CategoryNotFoundError();

    const [{ value: activeProducts }] = await db
      .select({ value: count() })
      .from(schema.products)
      .where(and(eq(schema.products.categoryId, id), eq(schema.products.isActive, true)));
    if (activeProducts > 0) throw CategoryHasProductsError();

    await db
      .update(schema.categories)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(schema.categories.id, id));
  },

  // ─── PRODUCTS ───
  async getProducts(filters: {
    search?: string;
    categoryId?: string;
    active?: boolean;
    page?: number;
    limit?: number;
  } = {}) {
    const { search, categoryId, active = true, page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (active) conditions.push(eq(schema.products.isActive, true));
    if (categoryId) conditions.push(eq(schema.products.categoryId, categoryId));
    if (search) {
      conditions.push(
        or(ilike(schema.products.name, `%${search}%`), ilike(schema.products.sku, `%${search}%`)),
      );
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const data = await db.query.products.findMany({
      where,
      with: {
        category: true,
        prices: { with: { priceTier: true } },
        inventory: true,
      },
      orderBy: (p, { asc }) => asc(p.name),
      limit,
      offset,
    });
    const [{ value: total }] = await db.select({ value: count() }).from(schema.products).where(where);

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
      if (product.sku === 'MONTO-AJUSTE' && sku !== 'MONTO-AJUSTE') throw SkuLockedError();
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

  async deleteProduct(id: string) {
    const product = await db.query.products.findFirst({ where: eq(schema.products.id, id) });
    if (!product) throw ProductNotFoundError();
    await db
      .update(schema.products)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(schema.products.id, id));
  },

  // ─── PRICE TIERS ───
  async getPriceTiers(includeInactive = false) {
    return db.query.priceTiers.findMany({
      where: includeInactive ? undefined : eq(schema.priceTiers.isActive, true),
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

  async updatePriceTier(id: string, data: { name?: string; isDefault?: boolean; isActive?: boolean }) {
    const tier = await db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.id, id) });
    if (!tier) throw PriceTierNotFoundError();

    if (data.isDefault === true && !tier.isDefault) {
      await db
        .update(schema.priceTiers)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(eq(schema.priceTiers.isDefault, true));
    }
    const [updated] = await db
      .update(schema.priceTiers)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(schema.priceTiers.id, id))
      .returning();
    return updated;
  },

  async deletePriceTier(id: string) {
    const tier = await db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.id, id) });
    if (!tier) throw PriceTierNotFoundError();
    if (tier.isDefault) throw CannotDeactivateDefaultTierError();
    await db
      .update(schema.priceTiers)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(schema.priceTiers.id, id));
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
    const price = String(data.price);
    if (existing) {
      const [updated] = await db
        .update(schema.productPrices)
        .set({ price, updatedAt: new Date() })
        .where(eq(schema.productPrices.id, existing.id))
        .returning();
      return updated;
    }
    const [created] = await db
      .insert(schema.productPrices)
      .values({ productId, priceTierId: data.priceTierId, price })
      .returning();
    return created;
  },
};
