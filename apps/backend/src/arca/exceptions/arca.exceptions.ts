import { BusinessException } from '../../common/exceptions/business.exception';

export class ArcaNotConfiguredException extends BusinessException {
  constructor() {
    super(
      'ARCA no está configurado. Configurá ARCA_CERT_PATH y ARCA_KEY_PATH para emitir facturas.',
      503,
      'ARCA_NOT_CONFIGURED',
    );
  }
}

export class InvoiceAlreadyExistsException extends BusinessException {
  constructor(orderId: string) {
    super(
      `Ya existe una factura emitida (ISSUED) para el pedido ${orderId}.`,
      409,
      'INVOICE_ALREADY_EXISTS',
    );
  }
}

export class ArcaRequestFailedException extends BusinessException {
  constructor(message: string) {
    super(
      `Error al comunicarse con ARCA: ${message}`,
      502,
      'ARCA_REQUEST_FAILED',
    );
  }
}

export class OrderNotInvoiceableException extends BusinessException {
  constructor(orderId: string) {
    super(
      `El pedido ${orderId} no puede facturarse (estado inválido).`,
      400,
      'ORDER_NOT_INVOICEABLE',
    );
  }
}
