import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsUUID,
  Min,
  ValidateNested,
  ArrayMinSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PosSaleItemDto {
  @ApiProperty({ description: 'ID del producto' })
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: 1, description: 'Cantidad' })
  @IsInt()
  @Min(1)
  quantity!: number;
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
