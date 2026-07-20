import { IsUUID, IsInt, Min, IsNumber, IsArray, ValidateNested, ArrayMinSize, IsOptional, IsString, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

export class ProductionItemDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: 50 })
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiProperty({ required: false, example: 200.00 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitCost?: number;
}

export class ProductionStockDto {
  @ApiProperty({ type: [ProductionItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductionItemDto)
  @ArrayMinSize(1)
  items!: ProductionItemDto[];

  @ApiProperty({ required: false, example: 'Lote 101 - Turno Mañana' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reference?: string;
}
