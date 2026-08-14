import { IsString, MinLength, MaxLength, IsOptional, IsUUID, IsInt, Min, IsBoolean } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ example: '7790895000782' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  barcode?: string;

  @ApiPropertyOptional({ example: 'https://example.com/img.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  unitLabel?: string;

  @ApiPropertyOptional({ example: 10, description: 'Stock mínimo para alertas' })
  @IsOptional()
  @IsInt()
  @Min(0)
  minStock?: number;

  @ApiPropertyOptional({ example: true, description: 'Si el producto gestiona stock' })
  @IsOptional()
  @IsBoolean()
  isStockManaged?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Activar/desactivar producto' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
