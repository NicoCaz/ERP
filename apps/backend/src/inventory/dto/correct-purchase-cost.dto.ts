import { IsNumber, Min, IsString, MinLength, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CorrectPurchaseCostDto {
  @ApiProperty({ example: 1350.50 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitCost!: number;

  @ApiProperty({ example: 'Error de tipeo en la factura original' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}
