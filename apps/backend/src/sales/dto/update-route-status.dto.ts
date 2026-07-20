import { IsEnum } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { DeliveryRouteStatus } from '@sede/database';

export class UpdateRouteStatusDto {
  @ApiProperty({ enum: DeliveryRouteStatus, example: DeliveryRouteStatus.IN_PROGRESS })
  @IsEnum(DeliveryRouteStatus)
  status!: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
}
