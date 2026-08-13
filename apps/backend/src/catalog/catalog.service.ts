import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { CreatePriceTierDto } from './dto/create-price-tier.dto';
import { UpdatePriceTierDto } from './dto/update-price-tier.dto';
import { SetProductPriceDto } from './dto/set-product-price.dto';
import {
  CategoryHasProductsException,
  CategoryNotFoundException,
  DuplicateSkuException,
  ProductNotFoundException,
  PriceTierNotFoundException,
  CannotDeactivateDefaultTierException,
} from './exceptions/catalog.exceptions';

@Injectable()
export class CatalogService {
  constructor(private readonly db: DatabaseService) {}

  // ─── CATEGORIES ───
  async findAllCategories(includeInactive = false) {
    return this.db.category.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async findCategoryById(id: string) {
    const category = await this.db.category.findUnique({
      where: { id },
      include: {
        children: { where: { isActive: true } },
        products: { where: { isActive: true } },
      },
    });
    if (!category) throw new CategoryNotFoundException();
    return category;
  }

  async createCategory(dto: CreateCategoryDto) {
    if (dto.parentId) {
      const parent = await this.db.category.findUnique({ where: { id: dto.parentId } });
      if (!parent) throw new CategoryNotFoundException();
    }
    return this.db.category.create({ data: dto });
  }

  async updateCategory(id: string, dto: UpdateCategoryDto) {
    const category = await this.db.category.findUnique({ where: { id } });
    if (!category) throw new CategoryNotFoundException();

    if (dto.parentId) {
      const parent = await this.db.category.findUnique({ where: { id: dto.parentId } });
      if (!parent) throw new CategoryNotFoundException();
    }
    return this.db.category.update({ where: { id }, data: dto });
  }

  async softDeleteCategory(id: string) {
    const category = await this.db.category.findUnique({
      where: { id },
      include: {
        products: { where: { isActive: true }, take: 1 },
      },
    });
    if (!category) throw new CategoryNotFoundException();
    if (category.products.length > 0) throw new CategoryHasProductsException();

    await this.db.category.update({
      where: { id },
      data: { isActive: false },
    });
  }

  // ─── PRODUCTS ───
  async findAllProducts(filters: { search?: string; categoryId?: string; active?: boolean; page?: number; limit?: number }) {
    const { search, categoryId, active = true, page = 1, limit = 50 } = filters;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (active) where.isActive = true;
    if (categoryId) where.categoryId = categoryId;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.db.product.findMany({
        where,
        include: { 
          category: true,
          prices: {
            include: {
              priceTier: true
            }
          },
          inventory: true
        },
        skip,
        take: limit,
        orderBy: { name: 'asc' },
      }),
      this.db.product.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async findProductById(id: string) {
    const product = await this.db.product.findUnique({
      where: { id },
      include: {
        prices: {
          include: { priceTier: true },
        },
      },
    });
    if (!product) throw new ProductNotFoundException();
    return product;
  }

  async createProduct(dto: CreateProductDto) {
    const existing = await this.db.product.findUnique({ where: { sku: dto.sku } });
    if (existing) throw new DuplicateSkuException();

    const category = await this.db.category.findUnique({ where: { id: dto.categoryId } });
    if (!category) throw new CategoryNotFoundException();

    return this.db.product.create({ data: dto });
  }

  async updateProduct(id: string, dto: UpdateProductDto) {
    const product = await this.db.product.findUnique({ where: { id } });
    if (!product) throw new ProductNotFoundException();

    if (dto.categoryId) {
      const category = await this.db.category.findUnique({ where: { id: dto.categoryId } });
      if (!category) throw new CategoryNotFoundException();
    }
    return this.db.product.update({ where: { id }, data: dto });
  }

  async softDeleteProduct(id: string) {
    const product = await this.db.product.findUnique({ where: { id } });
    if (!product) throw new ProductNotFoundException();

    await this.db.product.update({
      where: { id },
      data: { isActive: false },
    });
  }

  // ─── PRICE TIERS ───
  async findAllPriceTiers(includeInactive = false) {
    return this.db.priceTier.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async createPriceTier(dto: CreatePriceTierDto) {
    if (dto.isDefault) {
      await this.db.priceTier.updateMany({
        where: { isDefault: true },
        data: { isDefault: false },
      });
    }
    return this.db.priceTier.create({ data: dto });
  }

  async updatePriceTier(id: string, dto: UpdatePriceTierDto) {
    const tier = await this.db.priceTier.findUnique({ where: { id } });
    if (!tier) throw new PriceTierNotFoundException();

    if (dto.isDefault === true && !tier.isDefault) {
      await this.db.priceTier.updateMany({
        where: { isDefault: true },
        data: { isDefault: false },
      });
    }

    return this.db.priceTier.update({ where: { id }, data: dto });
  }

  async softDeletePriceTier(id: string) {
    const tier = await this.db.priceTier.findUnique({ where: { id } });
    if (!tier) throw new PriceTierNotFoundException();
    if (tier.isDefault) throw new CannotDeactivateDefaultTierException();

    await this.db.priceTier.update({
      where: { id },
      data: { isActive: false },
    });
  }

  async setProductPrice(productId: string, dto: SetProductPriceDto) {
    const product = await this.db.product.findUnique({ where: { id: productId } });
    if (!product) throw new ProductNotFoundException();

    const tier = await this.db.priceTier.findUnique({ where: { id: dto.priceTierId } });
    if (!tier) throw new PriceTierNotFoundException();

    return this.db.productPrice.upsert({
      where: {
        productId_priceTierId: {
          productId,
          priceTierId: dto.priceTierId,
        },
      },
      update: { price: dto.price },
      create: {
        productId,
        priceTierId: dto.priceTierId,
        price: dto.price,
      },
    });
  }

  async getProductPrices(productId: string) {
    const product = await this.db.product.findUnique({ where: { id: productId } });
    if (!product) throw new ProductNotFoundException();

    return this.db.productPrice.findMany({
      where: { productId },
      include: { priceTier: true },
    });
  }

  calculateSuggestedPrice(cost: number, marginPercent: number): number {
    return Math.round((cost / (1 - marginPercent / 100)) * 100) / 100;
  }
}
