import { Controller, Get, Post, Body, Patch, Param, Query, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { UserRole } from '@sede/database';
import { OrderService } from './order.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';

@ApiTags('Ventas')
@ApiBearerAuth()
@Controller('orders')
@Roles(UserRole.PROPIETARIO, UserRole.ADMIN, UserRole.CAJERO_DISTRIBUIDORA)
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Post()
  @Roles(UserRole.PROPIETARIO, UserRole.CAJERO_DISTRIBUIDORA)
  @ApiOperation({ summary: 'Crear pedido B2B', description: 'Flujo transaccional que reserva stock e impacta en cuenta corriente si el pago es ACCOUNT.' })
  @ApiResponse({ status: 201, description: 'Pedido creado exitosamente' })
  create(@Body() dto: CreateOrderDto, @CurrentUser() user: { id: string }) {
    return this.orderService.createOrder(dto, user?.id);
  }

  @Get('products/search')
  @Roles(UserRole.PROPIETARIO, UserRole.CAJERO_DISTRIBUIDORA)
  @ApiOperation({ summary: 'Buscar productos con precio Mayorista (sin costo) para la caja B2B' })
  @ApiQuery({ name: 'q', required: false })
  searchProducts(@Query('q') q?: string) {
    return this.orderService.searchProductsForB2B(q ?? '');
  }

  @Get()
  @ApiOperation({ summary: 'Listar pedidos (paginado)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'clientId', required: false })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('clientId') clientId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.orderService.findAll({
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
      status,
      clientId,
      from,
      to,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle completo del pedido' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.orderService.findById(id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Cambiar estado del pedido' })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.orderService.updateStatus(id, dto);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancelar pedido (revierte stock y deuda)' })
  cancelOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.orderService.cancelOrder(id, dto, user?.id);
  }
}
