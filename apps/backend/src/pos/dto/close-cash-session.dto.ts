import { IsNumber, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CloseCashSessionDto {
  @ApiProperty({ example: 15000, description: 'Efectivo contado al cierre' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  closingCash!: number;
}
