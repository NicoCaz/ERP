import { IsUUID, IsNumber, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SetSpecialPriceDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: 1100.50 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price!: number;
}
