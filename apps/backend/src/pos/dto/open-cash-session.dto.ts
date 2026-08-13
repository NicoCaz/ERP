import { IsEnum, IsNumber, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class OpenCashSessionDto {
  @ApiProperty({ example: 5000, description: 'Efectivo inicial en caja' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  openingCash!: number;

  @ApiProperty({ example: 'LOCAL', enum: ['LOCAL', 'DISTRIBUIDORA'], description: 'Canal de venta' })
  @IsEnum(['LOCAL', 'DISTRIBUIDORA'])
  channel!: 'LOCAL' | 'DISTRIBUIDORA';
}
