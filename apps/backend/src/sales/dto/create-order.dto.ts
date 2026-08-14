import { IsUUID, IsOptional, IsArray, ValidateNested, ArrayMinSize, IsString, MaxLength, IsInt, Min, IsNumber, IsPositive, IsEnum, IsBoolean } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { PaymentMethod, OrderStatus } from '@sede/database';

export class CreateOrderItemDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiProperty({ required: false, example: 1200.00 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice?: number;
}

export class CreatePaymentDto {
  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.CASH })
  @IsEnum(PaymentMethod)
  method!: 'CASH' | 'CARD' | 'TRANSFER' | 'ACCOUNT';

  @ApiProperty({ example: 12000.00 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;
}

export class CreateOrderDto {
  @ApiProperty()
  @IsUUID()
  clientId!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsUUID()
  priceTierId?: string;

  @ApiProperty({ type: [CreateOrderItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  @ArrayMinSize(1)
  items!: CreateOrderItemDto[];

  @ApiProperty({ type: [CreatePaymentDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePaymentDto)
  @ArrayMinSize(1)
  payments!: CreatePaymentDto[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiProperty({ required: false, enum: OrderStatus })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: 'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED';

  @ApiProperty({ required: false, description: 'Emitir Factura C automáticamente al crear el pedido' })
  @IsOptional()
  @IsBoolean()
  emitInvoice?: boolean;
}
