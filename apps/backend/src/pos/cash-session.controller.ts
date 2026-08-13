import { Controller, Post, Get, Body, Param, Request } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { User, UserRole } from '@sede/database';
import { CashSessionService } from './cash-session.service';
import { OpenCashSessionDto } from './dto/open-cash-session.dto';
import { CloseCashSessionDto } from './dto/close-cash-session.dto';
import { Roles } from '../auth/roles.decorator';

@ApiTags('Sesiones de Caja')
@ApiBearerAuth()
@Controller('cash-sessions')
export class CashSessionController {
  constructor(private readonly cashSessionService: CashSessionService) {}

  @Post('open')
  @ApiOperation({ summary: 'Abrir sesión de caja' })
  @ApiResponse({ status: 201, description: 'Sesión abierta' })
  @ApiResponse({ status: 409, description: 'Ya hay una sesión abierta' })
  async open(@Request() req: { user: User }, @Body() dto: OpenCashSessionDto) {
    return this.cashSessionService.open(req.user.id, dto);
  }

  @Post('close')
  @ApiOperation({ summary: 'Cerrar sesión de caja' })
  @ApiResponse({ status: 200, description: 'Sesión cerrada' })
  @ApiResponse({ status: 400, description: 'No hay sesión abierta' })
  async close(@Request() req: { user: User }, @Body() dto: CloseCashSessionDto) {
    return this.cashSessionService.close(req.user.id, dto);
  }

  @Get('active')
  @ApiOperation({ summary: 'Obtener sesión activa del usuario' })
  @ApiResponse({ status: 200, description: 'Sesión activa o null' })
  async getActive(@Request() req: { user: User }) {
    return this.cashSessionService.getActive(req.user.id);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Resumen de la sesión activa (ventas, efectivo esperado)' })
  @ApiResponse({ status: 200, description: 'Resumen o null si no hay sesión' })
  async getSummary(@Request() req: { user: User }) {
    return this.cashSessionService.getSessionSummary(req.user.id);
  }

  @Get(':id')
  @Roles(UserRole.PROPIETARIO, UserRole.ADMIN)
  @ApiOperation({ summary: 'Detalle de sesión de caja' })
  @ApiResponse({ status: 200, description: 'Detalle de la sesión' })
  async findById(@Param('id') id: string) {
    return this.cashSessionService.findById(id);
  }
}
