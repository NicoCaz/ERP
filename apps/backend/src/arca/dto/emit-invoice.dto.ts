import { IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class EmitInvoiceDto {
  @ApiProperty({ description: 'ID del pedido a facturar' })
  @IsUUID()
  orderId!: string;
}
