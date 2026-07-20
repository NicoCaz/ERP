import { Module } from '@nestjs/common';
import { CatalogService } from './catalog.service';
import { CategoryController } from './controllers/category.controller';
import { ProductController } from './controllers/product.controller';
import { PriceTierController } from './controllers/price-tier.controller';

@Module({
  controllers: [
    CategoryController,
    ProductController,
    PriceTierController,
  ],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
