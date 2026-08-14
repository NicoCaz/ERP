import { IsString, IsOptional, IsNumber, Min, Max, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateSettingsDto {
  @ApiPropertyOptional({ example: 'Sede de Bebidas', description: 'Nombre del negocio' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  businessName?: string;

  @ApiPropertyOptional({ example: 'Av. Rivadavia 1234', description: 'Dirección' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({ example: '011-4444-5555', description: 'Teléfono' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @ApiPropertyOptional({ example: 'Gracias por su compra', description: 'Pie del ticket' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  ticketFooter?: string;

  @ApiPropertyOptional({ example: '+5491155556666', description: 'Número de WhatsApp' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  whatsappNumber?: string;

  @ApiPropertyOptional({ example: 5, description: 'Recargo % por pago con tarjeta' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  cardSurchargePercent?: number;
}
