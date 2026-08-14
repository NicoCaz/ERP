import { Injectable, Inject, Logger } from '@nestjs/common';
import { Prisma, OrderStatus, InvoiceStatus, InvoiceType } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import type { ArcaPort } from './ports/arca.port';
import { ARCA_PORT } from './ports/arca.port';
import {
  InvoiceAlreadyExistsException,
  OrderNotInvoiceableException,
  ArcaRequestFailedException,
} from './exceptions/arca.exceptions';

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

const TIPO_COMPROBANTE_FACTURA_C = 11;
const DOC_TIPO_CONSUMIDOR_FINAL = 99;
const DOC_TIPO_CUIT = 80;
const CONCEPTO_PRODUCTOS = 1;

@Injectable()
export class InvoiceService {
  private readonly logger = new Logger(InvoiceService.name);

  constructor(
    private readonly db: DatabaseService,
    @Inject(ARCA_PORT) private readonly arca: ArcaPort,
  ) {}

  async emitFacturaC(orderId: string) {
    const order = await this.db.order.findUnique({
      where: { id: orderId },
      include: { client: true },
    });

    if (!order) {
      throw new OrderNotInvoiceableException(orderId);
    }

    if (order.status === OrderStatus.CANCELLED) {
      throw new OrderNotInvoiceableException(orderId);
    }

    const existingIssued = await this.db.invoice.findFirst({
      where: { orderId, status: InvoiceStatus.ISSUED },
    });
    if (existingIssued) {
      throw new InvoiceAlreadyExistsException(orderId);
    }

    const puntoDeVenta = parseInt(process.env.ARCA_PUNTO_DE_VENTA || '1', 10);
    const cuit = process.env.ARCA_CUIT || '00000000000';

    const docTipo = order.client.cuit && order.client.cuit !== '00000000000'
      ? DOC_TIPO_CUIT
      : DOC_TIPO_CONSUMIDOR_FINAL;
    const docNro = docTipo === DOC_TIPO_CUIT
      ? parseInt(order.client.cuit!, 10)
      : 0;

    const importeTotal = order.total.toNumber();
    const fechaComprobante = this.formatDate(new Date());

    let requestPayload: string | undefined;
    let responsePayload: string | undefined;

    const lastInvoice = await this.db.invoice.aggregate({
      where: { puntoDeVenta, type: InvoiceType.FACTURA_C, status: InvoiceStatus.ISSUED },
      _max: { numero: true },
    });

    try {
      const params = {
        puntoDeVenta,
        tipoComprobante: TIPO_COMPROBANTE_FACTURA_C,
        concepto: CONCEPTO_PRODUCTOS,
        docTipo,
        docNro,
        importeTotal,
        importeNeto: importeTotal,
        fechaComprobante,
        ultimoNumero: lastInvoice._max.numero ?? 0,
      };
      requestPayload = JSON.stringify(params);

      const result = await this.arca.solicitarCAE(params);
      responsePayload = JSON.stringify(result);

      const status = result.resultado === 'A' ? InvoiceStatus.ISSUED : InvoiceStatus.ERROR;

      return this.db.invoice.create({
        data: {
          orderId,
          type: InvoiceType.FACTURA_C,
          status,
          puntoDeVenta,
          numero: result.numero,
          cae: result.cae,
          caeVto: result.caeVto ? new Date(
            parseInt(result.caeVto.substring(0, 4), 10),
            parseInt(result.caeVto.substring(4, 6), 10) - 1,
            parseInt(result.caeVto.substring(6, 8), 10),
          ) : null,
          cuit,
          importeTotal: new Prisma.Decimal(importeTotal),
          arcaRequest: requestPayload,
          arcaResponse: responsePayload,
          arcaErrorMsg: result.resultado === 'R' ? result.observaciones : null,
        },
      });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Error desconocido';
      this.logger.error(`Error al solicitar CAE para order ${orderId}: ${errorMsg}`);

      return this.db.invoice.create({
        data: {
          orderId,
          type: InvoiceType.FACTURA_C,
          status: InvoiceStatus.ERROR,
          puntoDeVenta,
          cuit,
          importeTotal: new Prisma.Decimal(importeTotal),
          arcaRequest: requestPayload,
          arcaResponse: responsePayload,
          arcaErrorMsg: errorMsg,
        },
      });
    }
  }

  async findAll(filters: { page?: number; limit?: number; status?: string; from?: string; to?: string }) {
    const { page = 1, limit = 50, status, from, to } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.InvoiceWhereInput = {};
    if (status) where.status = status as InvoiceStatus;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) where.createdAt.lte = endOfDay(to);
    }

    const [data, total] = await Promise.all([
      this.db.invoice.findMany({
        where,
        include: { order: { include: { client: true } } },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.invoice.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async findById(id: string) {
    return this.db.invoice.findUnique({
      where: { id },
      include: { order: { include: { client: true, items: true } } },
    });
  }

  private formatDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
  }
}
