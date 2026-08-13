import { IsString, MinLength, MaxLength, IsOptional, IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateProductDto {
  @ApiProperty({ example: 'CER-QUIL-1L' })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  sku!: string;

  @ApiProperty({ example: 'Cerveza Quilmes Cristal 1L' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ required: false, example: '7790895000782' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  barcode?: string;

  @ApiProperty()
  @IsUUID()
  categoryId!: string;

  @ApiProperty({ required: false, example: 'botella' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  unitLabel?: string;
}
