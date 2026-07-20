import { Injectable } from '@nestjs/common';
import { Prisma } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from './ledger.service';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { SetSpecialPriceDto } from './dto/set-special-price.dto';
import {
  ClientNotFoundException,
  DuplicateCuitException,
  ClientHasDebtException,
} from './exceptions/client.exceptions';

@Injectable()
export class ClientService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LedgerService,
  ) {}

  async findAll(filters: { search?: string; active?: boolean; page?: number; limit?: number }) {
    const { search, active, page = 1, limit = 50 } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.ClientWhereInput = {};
    if (active !== undefined) where.isActive = active;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { businessName: { contains: search, mode: 'insensitive' } },
        { cuit: { contains: search } },
      ];
    }

    const [data, total] = await Promise.all([
      this.db.client.findMany({
        where,
        skip,
        take: limit,
        orderBy: { name: 'asc' },
      }),
      this.db.client.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async findById(id: string) {
    const client = await this.db.client.findUnique({ where: { id } });
    if (!client) throw new ClientNotFoundException();

    const balance = await this.ledger.getBalance(id);
    return { ...client, balance };
  }

  async create(dto: CreateClientDto) {
    if (dto.cuit) {
      const existing = await this.db.client.findFirst({ where: { cuit: dto.cuit } });
      if (existing) throw new DuplicateCuitException();
    }

    let priceTierId = dto.priceTierId;
    if (!priceTierId) {
      let defaultTier = await this.db.priceTier.findFirst({ where: { isDefault: true, isActive: true } });
      if (!defaultTier) {
        defaultTier = await this.db.priceTier.findFirst({ where: { isActive: true } });
      }
      if (!defaultTier) {
        defaultTier = await this.db.priceTier.create({
          data: {
            name: 'General',
            isDefault: true,
            isActive: true,
          },
        });
      }
      priceTierId = defaultTier.id;
    }

    return this.db.client.create({
      data: {
        name: dto.name,
        businessName: dto.businessName,
        cuit: dto.cuit,
        phone: dto.phone,
        email: dto.email,
        address: dto.address,
        creditLimit: dto.creditLimit,
        unlimitedCredit: dto.unlimitedCredit,
        priceTierId,
      },
    });
  }

  async update(id: string, dto: UpdateClientDto) {
    const client = await this.db.client.findUnique({ where: { id } });
    if (!client) throw new ClientNotFoundException();

    if (dto.cuit && dto.cuit !== client.cuit) {
      const existing = await this.db.client.findFirst({ where: { cuit: dto.cuit } });
      if (existing) throw new DuplicateCuitException();
    }
    return this.db.client.update({ where: { id }, data: dto });
  }

  async softDelete(id: string) {
    const client = await this.db.client.findUnique({ where: { id } });
    if (!client) throw new ClientNotFoundException();

    const balance = await this.ledger.getBalance(id);
    if (balance.gt(0)) {
      throw new ClientHasDebtException();
    }

    await this.db.client.update({
      where: { id },
      data: { isActive: false },
    });
  }

  // ─── Precios especiales ───
  async getSpecialPrices(clientId: string) {
    const client = await this.db.client.findUnique({ where: { id: clientId } });
    if (!client) throw new ClientNotFoundException();

    return this.db.clientSpecialPrice.findMany({
      where: { clientId },
      include: { product: true },
    });
  }

  async setSpecialPrice(clientId: string, dto: SetSpecialPriceDto) {
    const client = await this.db.client.findUnique({ where: { id: clientId } });
    if (!client) throw new ClientNotFoundException();

    return this.db.clientSpecialPrice.upsert({
      where: {
        clientId_productId: {
          clientId,
          productId: dto.productId,
        },
      },
      update: { price: dto.price },
      create: {
        clientId,
        productId: dto.productId,
        price: dto.price,
      },
    });
  }

  async removeSpecialPrice(clientId: string, productId: string) {
    const client = await this.db.client.findUnique({ where: { id: clientId } });
    if (!client) throw new ClientNotFoundException();

    await this.db.clientSpecialPrice.deleteMany({
      where: { clientId, productId },
    });
  }
}
