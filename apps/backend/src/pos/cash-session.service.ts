import { Injectable } from '@nestjs/common';
import { Prisma, CashSessionStatus, SalesChannel } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import { OpenCashSessionDto } from './dto/open-cash-session.dto';
import { CloseCashSessionDto } from './dto/close-cash-session.dto';
import {
  CashSessionAlreadyOpenException,
  CashSessionAlreadyClosedException,
  NoCashSessionOpenException,
} from './exceptions/pos.exceptions';

@Injectable()
export class CashSessionService {
  constructor(private readonly db: DatabaseService) {}

  async open(userId: string, dto: OpenCashSessionDto) {
    const existing = await this.db.cashSession.findFirst({
      where: { userId, status: CashSessionStatus.OPEN },
    });

    if (existing) {
      throw new CashSessionAlreadyOpenException();
    }

    return this.db.cashSession.create({
      data: {
        userId,
        channel: dto.channel as SalesChannel,
        openingCash: new Prisma.Decimal(dto.openingCash),
        status: CashSessionStatus.OPEN,
      },
    });
  }

  async close(userId: string, dto: CloseCashSessionDto) {
    const session = await this.db.cashSession.findFirst({
      where: { userId, status: CashSessionStatus.OPEN },
    });

    if (!session) {
      throw new NoCashSessionOpenException();
    }

    if (session.status === CashSessionStatus.CLOSED) {
      throw new CashSessionAlreadyClosedException();
    }

    return this.db.cashSession.update({
      where: { id: session.id },
      data: {
        status: CashSessionStatus.CLOSED,
        closingCash: new Prisma.Decimal(dto.closingCash),
        closedAt: new Date(),
      },
    });
  }

  async getActive(userId: string) {
    return this.db.cashSession.findFirst({
      where: { userId, status: CashSessionStatus.OPEN },
    });
  }

  async findById(id: string) {
    return this.db.cashSession.findUnique({
      where: { id },
      include: { orders: true, user: { select: { id: true, username: true, role: true } } },
    });
  }
}
