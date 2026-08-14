export interface SolicitarCAEParams {
  puntoDeVenta: number;
  tipoComprobante: number;
  concepto: number;
  docTipo: number;
  docNro: number;
  importeTotal: number;
  importeNeto: number;
  fechaComprobante: string;
  /**
   * Último número de comprobante emitido según nuestra DB (para este puntoDeVenta+tipo).
   * Solo lo usa el adapter fake para no colisionar con `Invoice.numero` tras un restart
   * (su contador es en memoria). El adapter real ignora este campo — consulta AFIP directo.
   */
  ultimoNumero?: number;
}

export interface CAEResponse {
  cae: string;
  caeVto: string;
  numero: number;
  resultado: 'A' | 'R';
  observaciones?: string;
}

export interface ArcaPort {
  solicitarCAE(params: SolicitarCAEParams): Promise<CAEResponse>;
  ultimoAutorizado(puntoDeVenta: number, tipoComprobante: number): Promise<number>;
}

export const ARCA_PORT = 'ARCA_PORT';
