import { Controller, Get, Post, Body, Patch, Param, Delete, Query, HttpCode, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CatalogService } from '../catalog.service';
import { CreatePriceTierDto } from '../dto/create-price-tier.dto';
import { UpdatePriceTierDto } from '../dto/update-price-tier.dto';

@ApiTags('Catálogo - Listas de Precios')
@ApiBearerAuth()
@Controller('price-tiers')
export class PriceTierController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  @ApiOperation({ summary: 'Listar listas de precios' })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  @ApiResponse({ status: 200, description: 'Listas de precios' })
  findAll(@Query('includeInactive') includeInactive?: string) {
    return this.catalogService.findAllPriceTiers(includeInactive === 'true');
  }

  @Post()
  @ApiOperation({ summary: 'Crear lista de precios' })
  @ApiResponse({ status: 201, description: 'Lista creada' })
  create(@Body() dto: CreatePriceTierDto) {
    return this.catalogService.createPriceTier(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar lista de precios' })
  @ApiResponse({ status: 200, description: 'Lista actualizada' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePriceTierDto) {
    return this.catalogService.updatePriceTier(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Soft delete (desactivar lista)' })
  @ApiResponse({ status: 204, description: 'Lista desactivada' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.softDeletePriceTier(id);
  }
}
