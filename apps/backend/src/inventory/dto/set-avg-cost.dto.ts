import { IsNumber, Min, IsString, MinLength, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SetAvgCostDto {
  @ApiProperty({ example: 1250.50 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  avgCost!: number;

  @ApiProperty({ example: 'Costo actualizado manualmente por inflación' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}
