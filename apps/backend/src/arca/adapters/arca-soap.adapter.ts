import { Injectable, Logger } from '@nestjs/common';
import { ArcaPort, SolicitarCAEParams, CAEResponse } from '../ports/arca.port';

/**
 * Adapter real para ARCA (WSAA + WSFEv1) via SOAP.
 * Requiere certificado y clave privada del contribuyente.
 * 
 * TODO: implementar firma CMS, login WSAA, y llamadas WSFEv1.
 * Por ahora, lanza error indicando que no está implementado.
 * La implementación completa requiere:
 * - Lectura de cert y key desde ARCA_CERT_PATH / ARCA_KEY_PATH
 * - Firma CMS del LoginTicketRequest
 * - POST SOAP a WSAA para obtener Token + Sign
 * - Cache de Token/Sign hasta expiración
 * - POST SOAP a WSFEv1 FECAESolicitar con Token/Sign
 */
@Injectable()
export class ArcaSoapAdapter implements ArcaPort {
  private readonly logger = new Logger(ArcaSoapAdapter.name);

  private readonly wsaaUrl: string;
  private readonly wsfev1Url: string;

  constructor() {
    const env = process.env.ARCA_ENV || 'homologacion';
    if (env === 'produccion') {
      this.wsaaUrl = 'https://wsaa.afip.gov.ar/ws/services/LoginCms';
      this.wsfev1Url = 'https://servicios1.afip.gov.ar/wsfev1/service.asmx';
    } else {
      this.wsaaUrl = 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms';
      this.wsfev1Url = 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx';
    }
    this.logger.log(`ARCA SOAP adapter iniciado (env: ${env})`);
  }

  async solicitarCAE(_params: SolicitarCAEParams): Promise<CAEResponse> {
    // TODO: implementar llamada real a WSFEv1.FECAESolicitar
    throw new Error(
      'ArcaSoapAdapter.solicitarCAE no está implementado. ' +
      'Requiere certificados ARCA reales y firma CMS.',
    );
  }

  async ultimoAutorizado(_puntoDeVenta: number, _tipoComprobante: number): Promise<number> {
    // TODO: implementar llamada real a WSFEv1.FECompUltimoAutorizado
    throw new Error(
      'ArcaSoapAdapter.ultimoAutorizado no está implementado. ' +
      'Requiere certificados ARCA reales y firma CMS.',
    );
  }
}
