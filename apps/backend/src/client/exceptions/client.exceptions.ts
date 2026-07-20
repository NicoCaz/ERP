import { BusinessException } from '../../common/exceptions/business.exception';

export class ClientNotFoundException extends BusinessException {
  constructor() {
    super('Cliente no encontrado', 404, 'CLIENT_NOT_FOUND');
  }
}

export class DuplicateCuitException extends BusinessException {
  constructor() {
    super('Ya existe un cliente registrado con ese CUIT', 409, 'DUPLICATE_CUIT');
  }
}

export class CreditLimitExceededException extends BusinessException {
  constructor(clientId: string, limit: any, resultingDebt: any) {
    super(`El cargo supera el límite de crédito del cliente. Límite: $${limit}, Deuda resultante: $${resultingDebt}`, 409, 'CREDIT_LIMIT_EXCEEDED');
  }
}

export class ClientHasNoCreditException extends BusinessException {
  constructor() {
    super('El pago resulta en saldo a favor (balance < 0) pero el cliente no tiene cuenta corriente habilitada', 400, 'CLIENT_HAS_NO_CREDIT');
  }
}

export class ClientHasDebtException extends BusinessException {
  constructor() {
    super('No se puede dar de baja al cliente porque tiene saldo pendiente', 409, 'CLIENT_HAS_DEBT');
  }
}
