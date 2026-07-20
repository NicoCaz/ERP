import { BusinessException } from './business.exception';

export class InvalidCredentialsException extends BusinessException {
  constructor() {
    super('Credenciales inválidas.', 401, 'INVALID_CREDENTIALS');
  }
}
