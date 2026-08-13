import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';

@Injectable()
export class SettingsService {
  constructor(private readonly db: DatabaseService) {}

  async getSettings() {
    const settings = await this.db.settings.findFirst();
    if (settings) return settings;

    return this.db.settings.create({ data: {} });
  }

  async updateSettings(dto: UpdateSettingsDto) {
    const current = await this.getSettings();
    return this.db.settings.update({
      where: { id: current.id },
      data: dto,
    });
  }
}
