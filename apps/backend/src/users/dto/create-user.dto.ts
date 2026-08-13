import { IsString, MinLength, MaxLength, IsEnum } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { UserRole } from '@sede/database';

export class CreateUserDto {
  @ApiProperty({ example: 'cajero1', description: 'Nombre de usuario' })
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  username!: string;

  @ApiProperty({ example: 'password123', description: 'Contraseña' })
  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password!: string;

  @ApiProperty({ enum: UserRole, example: UserRole.CAJERO_LOCAL, description: 'Rol del usuario' })
  @IsEnum(UserRole)
  role!: UserRole;
}
