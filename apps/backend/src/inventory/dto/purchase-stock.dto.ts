import { IsUUID, IsInt, Min, IsNumber, IsArray, ValidateNested, ArrayMinSize, IsOptional, IsString, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

export class PurchaseItemDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: 100 })
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiProperty({ example: 1250.50 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitCost!: number;
}

export class PurchaseStockDto {
  @ApiProperty({ type: [PurchaseItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseItemDto)
  @ArrayMinSize(1)
  items!: PurchaseItemDto[];

  @ApiProperty({ required: false, example: 'Factura A-0001-00001234' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reference?: string;
}
