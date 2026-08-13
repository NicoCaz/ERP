import { Controller, Post, Get, Body, Query, Request } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { User, UserRole } from '@sede/database';
import { PosService } from './pos.service';
import { CashSessionService } from './cash-session.service';
import { CreatePosSaleDto } from './dto/create-pos-sale.dto';
import { Roles } from '../auth/roles.decorator';

@ApiTags('POS')
@ApiBearerAuth()
@Controller('pos')
@Roles(UserRole.PROPIETARIO, UserRole.ADMIN, UserRole.CAJERO_LOCAL)
export class PosController {
  constructor(
    private readonly posService: PosService,
    private readonly cashSessionService: CashSessionService,
  ) {}

  @Post('sales')
  @ApiOperation({ summary: 'Crear venta POS (caja local)' })
  @ApiResponse({ status: 201, description: 'Venta creada' })
  @ApiResponse({ status: 400, description: 'Sin sesión de caja o stock insuficiente' })
  async createSale(@Request() req: { user: User }, @Body() dto: CreatePosSaleDto) {
    return this.posService.createSale(req.user.id, dto);
  }

  @Get('products')
  @ApiOperation({ summary: 'Buscar productos para POS (barcode/nombre)' })
  @ApiQuery({ name: 'q', required: true, description: 'Barcode o nombre del producto' })
  @ApiResponse({ status: 200, description: 'Productos encontrados' })
  async searchProducts(@Query('q') query: string) {
    return this.posService.searchProducts(query || '');
  }

  @Get('sales')
  @ApiOperation({ summary: 'Listar ventas de la sesión activa' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiResponse({ status: 200, description: 'Ventas de la sesión' })
  async listSales(
    @Request() req: { user: User },
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const session = await this.cashSessionService.getActive(req.user.id);
    if (!session) return { data: [], total: 0, page: 1, limit: 50 };
    return this.posService.findSalesBySession(session.id, {
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }
}
