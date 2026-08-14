import { Injectable, Logger } from '@nestjs/common';
import { ArcaPort, SolicitarCAEParams, CAEResponse } from '../ports/arca.port';

/**
 * Adapter falso para desarrollo y tests.
 * Se usa cuando no hay certificados ARCA configurados.
 * Retorna CAEs ficticios con numeración secuencial.
 */
@Injectable()
export class ArcaFakeAdapter implements ArcaPort {
  private readonly logger = new Logger(ArcaFakeAdapter.name);
  private lastNumber = 0;

  async solicitarCAE(params: SolicitarCAEParams): Promise<CAEResponse> {
    this.lastNumber = Math.max(this.lastNumber, params.ultimoNumero ?? 0) + 1;
    const fakeCAE = `99${Date.now()}${String(this.lastNumber).padStart(4, '0')}`;

    this.logger.warn(
      `[FAKE] Emitiendo CAE ficticio para PV ${params.puntoDeVenta}, ` +
      `comprobante #${this.lastNumber}, importe $${params.importeTotal}`,
    );

    return {
      cae: fakeCAE,
      caeVto: this.formatDate(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)),
      numero: this.lastNumber,
      resultado: 'A',
      observaciones: 'CAE generado por adapter fake (desarrollo)',
    };
  }

  async ultimoAutorizado(puntoDeVenta: number, _tipoComprobante: number): Promise<number> {
    this.logger.warn(`[FAKE] Consultando último autorizado para PV ${puntoDeVenta}`);
    return this.lastNumber;
  }

  private formatDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
  }
}
