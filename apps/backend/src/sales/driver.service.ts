import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CreateDriverDto } from './dto/create-driver.dto';
import { UpdateDriverDto } from './dto/update-driver.dto';

@Injectable()
export class DriverService {
  constructor(private readonly db: DatabaseService) {}

  async findAll(activeOnly = true) {
    return this.db.driver.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: { name: 'asc' },
    });
  }

  async create(dto: CreateDriverDto) {
    return this.db.driver.create({ data: dto });
  }

  async update(id: string, dto: UpdateDriverDto) {
    return this.db.driver.update({
      where: { id },
      data: dto,
    });
  }
}
