import { Controller, Get, Post, Body, Patch, Param, Delete, Query, HttpCode, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { DeliveryRouteService } from './delivery-route.service';
import { CreateDeliveryRouteDto } from './dto/create-delivery-route.dto';
import { UpdateRouteStatusDto } from './dto/update-route-status.dto';
import { AssignOrdersDto } from './dto/assign-orders.dto';

@ApiTags('Hojas de Ruta')
@ApiBearerAuth()
@Controller('delivery-routes')
export class DeliveryRouteController {
  constructor(private readonly deliveryRouteService: DeliveryRouteService) {}

  @Post()
  @ApiOperation({ summary: 'Crear hoja de ruta' })
  create(@Body() dto: CreateDeliveryRouteDto) {
    return this.deliveryRouteService.create(dto);
  }

  @Get()
  @ApiOperation({ summary: 'Listar rutas (paginado)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({ name: 'driverId', required: false })
  findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('driverId') driverId?: string,
  ) {
    return this.deliveryRouteService.findAll({
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
      status,
      from,
      to,
      driverId,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de hoja de ruta con pedidos asignados' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.deliveryRouteService.findById(id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Cambiar estado de la ruta' })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRouteStatusDto,
  ) {
    return this.deliveryRouteService.updateStatus(id, dto);
  }

  @Post(':id/orders')
  @ApiOperation({ summary: 'Asignar pedidos a la hoja de ruta' })
  assignOrders(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignOrdersDto,
  ) {
    return this.deliveryRouteService.assignOrders(id, dto);
  }

  @Delete(':id/orders/:orderId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Quitar pedido de la hoja de ruta' })
  removeOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.deliveryRouteService.removeOrder(id, orderId);
  }
}
