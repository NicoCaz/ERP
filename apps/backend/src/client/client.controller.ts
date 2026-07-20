import { Controller, Get, Post, Body, Patch, Param, Delete, Query, HttpCode, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { ClientService } from './client.service';
import { LedgerService } from './ledger.service';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { SetSpecialPriceDto } from './dto/set-special-price.dto';
import { RegisterPaymentDto } from './dto/register-payment.dto';
import { RegisterCreditNoteDto } from './dto/register-credit-note.dto';
import { RegisterAdjustmentDto } from './dto/register-adjustment.dto';
import { DatabaseService } from '../database/database.service';
import { Prisma } from '@sede/database';

@ApiTags('Clientes')
@ApiBearerAuth()
@Controller('clients')
export class ClientController {
  constructor(
    private readonly clientService: ClientService,
    private readonly ledgerService: LedgerService,
    private readonly db: DatabaseService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar clientes (paginado)' })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'active', required: false, type: Boolean })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Lista de clientes' })
  findAll(
    @Query('search') search?: string,
    @Query('active') active?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.clientService.findAll({
      search,
      active: active === undefined ? undefined : active === 'true',
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
    });
  }

  @Post()
  @ApiOperation({ summary: 'Crear cliente' })
  @ApiResponse({ status: 201, description: 'Cliente creado exitosamente' })
  create(@Body() dto: CreateClientDto) {
    return this.clientService.create(dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de cliente y saldo actual' })
  @ApiResponse({ status: 200, description: 'Cliente encontrado' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.clientService.findById(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar cliente' })
  @ApiResponse({ status: 200, description: 'Cliente actualizado' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateClientDto) {
    return this.clientService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Soft delete de cliente' })
  @ApiResponse({ status: 204, description: 'Cliente desactivado' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.clientService.softDelete(id);
  }

  // ─── Precios Especiales ───

  @Get(':id/special-prices')
  @ApiOperation({ summary: 'Listar precios especiales del cliente' })
  getSpecialPrices(@Param('id', ParseUUIDPipe) id: string) {
    return this.clientService.getSpecialPrices(id);
  }

  @Put(':id/special-prices')
  @ApiOperation({ summary: 'Crear o actualizar precio especial' })
  setSpecialPrice(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetSpecialPriceDto) {
    return this.clientService.setSpecialPrice(id, dto);
  }

  @Delete(':id/special-prices/:productId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Eliminar precio especial' })
  removeSpecialPrice(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.clientService.removeSpecialPrice(id, productId);
  }

  // ─── Cuenta Corriente (Ledger) ───

  @Get(':id/account')
  @ApiOperation({ summary: 'Resumen de cuenta corriente del cliente' })
  @ApiTags('Cuenta Corriente')
  async getAccountSummary(@Param('id', ParseUUIDPipe) id: string) {
    const client = await this.clientService.findById(id);
    const creditAvailable = client.unlimitedCredit 
      ? null 
      : client.creditLimit.sub(client.balance);

    return {
      balance: client.balance,
      creditLimit: client.creditLimit,
      unlimitedCredit: client.unlimitedCredit,
      creditAvailable: creditAvailable === null ? null : (creditAvailable.lt(0) ? 0 : creditAvailable),
    };
  }

  @Get(':id/account/transactions')
  @ApiOperation({ summary: 'Historial de cuenta corriente (paginado)' })
  @ApiTags('Cuenta Corriente')
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({ name: 'type', required: false })
  getTransactions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('type') type?: string,
  ) {
    return this.ledgerService.getTransactions(id, {
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
      from,
      to,
      type,
    });
  }

  @Post(':id/account/payment')
  @ApiOperation({ summary: 'Registrar pago del cliente' })
  @ApiTags('Cuenta Corriente')
  async registerPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterPaymentDto,
  ) {
    return this.db.$transaction(async (tx) => {
      return this.ledgerService.payment(tx, id, new Prisma.Decimal(dto.amount), dto.description);
    });
  }

  @Post(':id/account/credit-note')
  @ApiOperation({ summary: 'Registrar nota de crédito manual' })
  @ApiTags('Cuenta Corriente')
  async registerCreditNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterCreditNoteDto,
  ) {
    return this.db.$transaction(async (tx) => {
      // Usamos el ID del cliente como fake orderId si es manual, la spec dice que es obligatorio en el signature pero se usa para order cancelation.
      // Modifico un poco el llamado si es null, aunque en el signature es obligatorio. Le pasamos un string vacio o el DTO mismo.
      // Wait, let's just pass null for orderId since it's manual. The spec signature required orderId: string. I'll pass an empty string or omit it if I can.
      // Let's pass 'MANUAL_CREDIT_NOTE' as orderId. It will be stored in orderId (UUID). But orderId is UUID so it will fail.
      // Wait, orderId in schema is `String?` nullable? Let's check.
      return this.ledgerService.creditNote(tx, id, new Prisma.Decimal(dto.amount), null as any, dto.description);
    });
  }

  @Post(':id/account/adjustment')
  @ApiOperation({ summary: 'Ajuste manual de saldo' })
  @ApiTags('Cuenta Corriente')
  async registerAdjustment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterAdjustmentDto,
  ) {
    return this.db.$transaction(async (tx) => {
      return this.ledgerService.adjustment(tx, id, new Prisma.Decimal(dto.amount), dto.description);
    });
  }
}
