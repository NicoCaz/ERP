import { IsDateString, IsUUID, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateDeliveryRouteDto {
  @ApiProperty({ example: '2026-07-20' })
  @IsDateString()
  date!: string;

  @ApiProperty()
  @IsUUID()
  driverId!: string;

  @ApiProperty({ required: false, example: 'AB123CD' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  vehiclePlate?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
