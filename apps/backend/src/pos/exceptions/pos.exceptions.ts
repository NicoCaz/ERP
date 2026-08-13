import { BusinessException } from '../../common/exceptions/business.exception';

export class NoCashSessionOpenException extends BusinessException {
  constructor() {
    super('No hay una sesión de caja abierta. Abrí una sesión antes de vender.', 400, 'NO_CASH_SESSION_OPEN');
  }
}

export class CashSessionAlreadyOpenException extends BusinessException {
  constructor() {
    super('Ya tenés una sesión de caja abierta. Cerrala antes de abrir otra.', 409, 'CASH_SESSION_ALREADY_OPEN');
  }
}

export class CashSessionAlreadyClosedException extends BusinessException {
  constructor() {
    super('La sesión de caja ya está cerrada.', 409, 'CASH_SESSION_ALREADY_CLOSED');
  }
}

export class ConsumidorFinalNotFoundException extends BusinessException {
  constructor() {
    super('No se encontró el cliente Consumidor Final. Ejecutá el seed.', 500, 'CONSUMIDOR_FINAL_NOT_FOUND');
  }
}
