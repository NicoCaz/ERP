import { IsNumber, NotEquals, IsString, MinLength, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class RegisterAdjustmentDto {
  @ApiProperty({ example: 1000, description: 'Positivo = incrementa deuda, negativo = saldo a favor' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @NotEquals(0)
  amount!: number;

  @ApiProperty({ example: 'Ajuste manual por redondeo en facturación anterior' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  description!: string;
}
