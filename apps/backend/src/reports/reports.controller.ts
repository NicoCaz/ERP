import { Controller, Get, Query, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { UserRole } from '@sede/database';
import { Roles } from '../auth/roles.decorator';
import { ReportsService } from './reports.service';

@ApiTags('Reportes')
@ApiBearerAuth()
@Controller('reports')
@Roles(UserRole.PROPIETARIO, UserRole.ADMIN)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('sales-summary')
  @ApiOperation({ summary: 'Resumen de ventas por rango de fechas' })
  @ApiQuery({ name: 'from', required: true, description: 'Fecha inicio (ISO)' })
  @ApiQuery({ name: 'to', required: true, description: 'Fecha fin (ISO)' })
  @ApiResponse({ status: 200, description: 'Resumen de ventas' })
  getSalesSummary(@Query('from') from: string, @Query('to') to: string) {
    if (!from || !to) {
      throw new BadRequestException('Los parámetros "from" y "to" son obligatorios.');
    }
    return this.reportsService.getSalesSummary(from, to);
  }
}
