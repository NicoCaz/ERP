import { IsUUID, IsInt, NotEquals, IsString, MinLength, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AdjustStockDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: -5, description: 'Positivo = entrada, negativo = salida' })
  @IsInt()
  @NotEquals(0)
  quantity!: number;

  @ApiProperty({ example: 'Corrección manual por inventario físico' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reference!: string;
}
