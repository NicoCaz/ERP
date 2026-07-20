import { Controller, Get, Post, Body, Patch, Param, Delete, Query, HttpCode, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CatalogService } from '../catalog.service';
import { CreateCategoryDto } from '../dto/create-category.dto';
import { UpdateCategoryDto } from '../dto/update-category.dto';

@ApiTags('Catálogo - Categorías')
@ApiBearerAuth()
@Controller('categories')
export class CategoryController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  @ApiOperation({ summary: 'Listar categorías activas' })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  @ApiResponse({ status: 200, description: 'Lista de categorías' })
  findAll(@Query('includeInactive') includeInactive?: string) {
    return this.catalogService.findAllCategories(includeInactive === 'true');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de categoría con subcategorías y productos' })
  @ApiResponse({ status: 200, description: 'Categoría encontrada' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.findCategoryById(id);
  }

  @Post()
  @ApiOperation({ summary: 'Crear categoría' })
  @ApiResponse({ status: 201, description: 'Categoría creada exitosamente' })
  create(@Body() dto: CreateCategoryDto) {
    return this.catalogService.createCategory(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar categoría' })
  @ApiResponse({ status: 200, description: 'Categoría actualizada' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCategoryDto) {
    return this.catalogService.updateCategory(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Soft delete (desactivar categoría)' })
  @ApiResponse({ status: 204, description: 'Categoría desactivada' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.softDeleteCategory(id);
  }
}
