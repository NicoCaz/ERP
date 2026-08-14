import { Controller, Get, Post, Body, Patch, Param, Query, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { InventoryService } from './inventory.service';
import { AdjustStockDto } from './dto/adjust-stock.dto';
import { PurchaseStockDto } from './dto/purchase-stock.dto';
import { ProductionStockDto } from './dto/production-stock.dto';
import { SetAvgCostDto } from './dto/set-avg-cost.dto';
import { CorrectPurchaseCostDto } from './dto/correct-purchase-cost.dto';
import { CurrentUser } from '../auth/current-user.decorator';

@ApiTags('Inventario')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @ApiOperation({ summary: 'Listar stock actual (paginado)' })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiQuery({ name: 'lowStock', required: false, type: Boolean })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Lista de inventario' })
  findAll(
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('lowStock') lowStock?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventoryService.findAll({
      search,
      categoryId,
      lowStock: lowStock === 'true',
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
    });
  }

  @Get('low-stock')
  @ApiOperation({ summary: 'Productos con stock bajo' })
  @ApiResponse({ status: 200, description: 'Lista de inventario con stock bajo' })
  findLowStock() {
    return this.inventoryService.findAll({ lowStock: true, limit: 100 });
  }

  @Get('movements')
  @ApiOperation({ summary: 'Listar movimientos de stock (paginado)' })
  @ApiQuery({ name: 'productId', required: false })
  @ApiQuery({ name: 'type', required: false })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Lista de movimientos' })
  findMovements(
    @Query('productId') productId?: string,
    @Query('type') type?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventoryService.findMovements({
      productId,
      type,
      from,
      to,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
    });
  }

  @Get('movements/summary')
  @ApiOperation({ summary: 'Resumen de movimientos de un producto' })
  @ApiQuery({ name: 'productId', required: true })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiResponse({ status: 200, description: 'Resumen de movimientos' })
  getMovementsSummary(
    @Query('productId') productId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.inventoryService.getMovementsSummary({ productId, from, to });
  }

  @Get('valued')
  @ApiOperation({ summary: 'Inventario valorizado' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Inventario con costos y valores' })
  getValuedInventory(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventoryService.getValuedInventory({
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
    });
  }

  @Get('purchases')
  @ApiOperation({ summary: 'Historial de compras (paginado)' })
  @ApiQuery({ name: 'productId', required: false })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Historial de compras' })
  findPurchases(
    @Query('productId') productId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventoryService.findPurchases({
      productId,
      from,
      to,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
    });
  }

  @Post('adjust')
  @ApiOperation({ summary: 'Ajuste manual de stock' })
  @ApiResponse({ status: 201, description: 'Ajuste realizado' })
  @ApiResponse({ status: 409, description: 'Conflicto de stock' })
  adjustStock(@Body() dto: AdjustStockDto, @CurrentUser() user: { id: string }) {
    return this.inventoryService.adjustStock(dto, user?.id);
  }

  @Post('purchase')
  @ApiOperation({ summary: 'Ingreso por compra (bulk)' })
  @ApiResponse({ status: 201, description: 'Compra registrada' })
  @ApiResponse({ status: 409, description: 'Conflicto de stock' })
  purchaseStock(@Body() dto: PurchaseStockDto, @CurrentUser() user: { id: string }) {
    return this.inventoryService.purchaseStock(dto, user?.id);
  }

  @Post('production')
  @ApiOperation({ summary: 'Ingreso por producción' })
  @ApiResponse({ status: 201, description: 'Producción registrada' })
  @ApiResponse({ status: 409, description: 'Conflicto de stock' })
  productionStock(@Body() dto: ProductionStockDto, @CurrentUser() user: { id: string }) {
    return this.inventoryService.productionStock(dto, user?.id);
  }

  @Patch('products/:productId/cost')
  @ApiOperation({ summary: 'Corregir avgCost manualmente' })
  @ApiResponse({ status: 200, description: 'Costo actualizado' })
  @ApiResponse({ status: 404, description: 'Producto no encontrado' })
  setAvgCost(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: SetAvgCostDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.inventoryService.setAvgCost(productId, dto, user?.id);
  }

  @Patch('purchases/:movementId')
  @ApiOperation({ summary: 'Corregir el unitCost de una compra mal cargada' })
  @ApiResponse({ status: 200, description: 'Costo de compra actualizado' })
  @ApiResponse({ status: 400, description: 'El movimiento no es una compra' })
  correctPurchaseCost(
    @Param('movementId', ParseUUIDPipe) movementId: string,
    @Body() dto: CorrectPurchaseCostDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.inventoryService.correctPurchaseCost(movementId, dto, user?.id);
  }
}
