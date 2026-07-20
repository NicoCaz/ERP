import { Controller, Get, Post, Body, Patch, Param, Delete, Query, HttpCode, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CatalogService } from '../catalog.service';
import { CreateProductDto } from '../dto/create-product.dto';
import { UpdateProductDto } from '../dto/update-product.dto';
import { SetProductPriceDto } from '../dto/set-product-price.dto';

@ApiTags('Catálogo - Productos')
@ApiBearerAuth()
@Controller('products')
export class ProductController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  @ApiOperation({ summary: 'Listar productos (paginado)' })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiQuery({ name: 'active', required: false, type: Boolean })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Paginado de productos' })
  findAll(
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('active') active?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.catalogService.findAllProducts({
      search,
      categoryId,
      active: active === undefined ? true : active === 'true',
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de producto con precios' })
  @ApiResponse({ status: 200, description: 'Producto encontrado' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.findProductById(id);
  }

  @Post()
  @ApiOperation({ summary: 'Crear producto' })
  @ApiResponse({ status: 201, description: 'Producto creado' })
  create(@Body() dto: CreateProductDto) {
    return this.catalogService.createProduct(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar producto' })
  @ApiResponse({ status: 200, description: 'Producto actualizado' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto) {
    return this.catalogService.updateProduct(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Soft delete (desactivar producto)' })
  @ApiResponse({ status: 204, description: 'Producto desactivado' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.softDeleteProduct(id);
  }

  @Put(':id/prices')
  @ApiOperation({ summary: 'Asignar o actualizar precio en un PriceTier' })
  @ApiResponse({ status: 200, description: 'Precio asignado' })
  setPrice(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetProductPriceDto) {
    return this.catalogService.setProductPrice(id, dto);
  }

  @Get(':id/prices')
  @ApiOperation({ summary: 'Listar precios de un producto' })
  @ApiResponse({ status: 200, description: 'Precios del producto' })
  getPrices(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.getProductPrices(id);
  }
}
