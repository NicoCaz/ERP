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

export class ClientHasDebtException extends BusinessException {
  constructor() {
    super('No se puede dar de baja al cliente porque tiene saldo pendiente', 409, 'CLIENT_HAS_DEBT');
  }
}
