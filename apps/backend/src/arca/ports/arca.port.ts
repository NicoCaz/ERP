export interface SolicitarCAEParams {
  puntoDeVenta: number;
  tipoComprobante: number;
  concepto: number;
  docTipo: number;
  docNro: number;
  importeTotal: number;
  importeNeto: number;
  fechaComprobante: string;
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
