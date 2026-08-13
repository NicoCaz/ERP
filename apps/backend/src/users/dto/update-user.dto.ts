import { IsString, MinLength, MaxLength, IsEnum, IsOptional, IsBoolean } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { UserRole } from '@sede/database';

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'newPassword123', description: 'Nueva contraseña' })
  @IsOptional()
  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password?: string;

  @ApiPropertyOptional({ enum: UserRole, description: 'Nuevo rol' })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiPropertyOptional({ example: true, description: 'Activo/Inactivo' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
