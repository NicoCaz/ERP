import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CancelOrderDto {
  @ApiProperty({ required: false, example: 'El cliente canceló la compra por teléfono' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
