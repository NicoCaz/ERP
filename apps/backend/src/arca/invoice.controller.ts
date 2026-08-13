import { Controller, Post, Get, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { UserRole } from '@sede/database';
import { InvoiceService } from './invoice.service';
import { EmitInvoiceDto } from './dto/emit-invoice.dto';
import { Roles } from '../auth/roles.decorator';

@ApiTags('Facturación')
@ApiBearerAuth()
@Controller('invoices')
export class InvoiceController {
  constructor(private readonly invoiceService: InvoiceService) {}

  @Post('emit')
  @ApiOperation({ summary: 'Emitir Factura C para un pedido' })
  @ApiResponse({ status: 201, description: 'Factura emitida o error registrado' })
  @ApiResponse({ status: 409, description: 'Ya existe factura emitida' })
  async emit(@Body() dto: EmitInvoiceDto) {
    return this.invoiceService.emitFacturaC(dto.orderId);
  }

  @Get()
  @Roles(UserRole.PROPIETARIO, UserRole.ADMIN)
  @ApiOperation({ summary: 'Listar comprobantes' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiResponse({ status: 200, description: 'Lista de comprobantes' })
  async findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.invoiceService.findAll({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      status,
      from,
      to,
    });
  }

  @Get(':id')
  @Roles(UserRole.PROPIETARIO, UserRole.ADMIN)
  @ApiOperation({ summary: 'Detalle de comprobante' })
  @ApiResponse({ status: 200, description: 'Comprobante' })
  async findById(@Param('id') id: string) {
    return this.invoiceService.findById(id);
  }
}
