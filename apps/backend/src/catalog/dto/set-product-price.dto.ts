import { IsUUID, IsNumber, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SetProductPriceDto {
  @ApiProperty()
  @IsUUID()
  priceTierId!: string;

  @ApiProperty({ example: 1500.50 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price!: number;
}
