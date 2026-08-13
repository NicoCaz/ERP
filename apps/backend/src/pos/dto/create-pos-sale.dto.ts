import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
  ArrayMinSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PosSaleItemDto {
  @ApiPropertyOptional({ description: 'ID del producto (opcional para monto suelto)' })
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiProperty({ example: 1, description: 'Cantidad' })
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiPropertyOptional({ description: 'Descripción para monto suelto' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: 100.00, description: 'Precio unitario (requerido para monto suelto)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  unitPrice?: number;
}

export class PosPaymentDto {
  @ApiProperty({ enum: ['CASH', 'CARD'], description: 'Método de pago' })
  @IsEnum(['CASH', 'CARD'])
  method!: 'CASH' | 'CARD';

  @ApiProperty({ example: 2500.0, description: 'Monto del pago' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;
}

export class CreatePosSaleDto {
  @ApiProperty({ type: [PosSaleItemDto], description: 'Items de la venta' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PosSaleItemDto)
  @ArrayMinSize(1)
  items!: PosSaleItemDto[];

  @ApiProperty({ type: [PosPaymentDto], description: 'Pagos de la venta' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PosPaymentDto)
  @ArrayMinSize(1)
  payments!: PosPaymentDto[];

  @ApiPropertyOptional({ example: false, description: 'Emitir Factura C via ARCA' })
  @IsOptional()
  @IsBoolean()
  emitInvoice?: boolean;
}
