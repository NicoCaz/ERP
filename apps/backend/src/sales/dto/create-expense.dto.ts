import { IsEnum, IsNumber, IsPositive, IsString, MinLength, MaxLength, IsOptional, IsDateString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ExpenseCategory } from '@sede/database';

export class CreateExpenseDto {
  @ApiProperty({ enum: ExpenseCategory, example: ExpenseCategory.FUEL })
  @IsEnum(ExpenseCategory)
  category!: 'FUEL' | 'UTILITIES' | 'RENT' | 'SALARIES' | 'MAINTENANCE' | 'OTHER';

  @ApiProperty({ example: 45000.50 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;

  @ApiProperty({ example: 'Carga de combustible Camión 1' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  description!: string;

  @ApiProperty({ required: false, description: 'Default: hoy' })
  @IsOptional()
  @IsDateString()
  date?: string;
}
