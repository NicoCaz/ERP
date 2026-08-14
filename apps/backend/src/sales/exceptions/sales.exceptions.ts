import { BusinessException } from '../../common/exceptions/business.exception';

export class OrderRequiresClientException extends BusinessException {
  constructor() {
    super('El pedido requiere un cliente válido y activo', 400, 'ORDER_REQUIRES_CLIENT');
  }
}

export class PaymentMismatchException extends BusinessException {
  constructor(expected: any, received: any) {
    super(`La suma de los pagos ($${received}) no coincide con el total del pedido ($${expected})`, 400, 'PAYMENT_MISMATCH');
  }
}

export class OrderNotCancellableException extends BusinessException {
  constructor() {
    super('El pedido no puede ser cancelado (ya fue entregado o está cancelado)', 409, 'ORDER_NOT_CANCELLABLE');
  }
}

export class OrderNotFoundException extends BusinessException {
  constructor() {
    super('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
  }
}

export class PriceNotFoundException extends BusinessException {
  constructor(productId: string, tierId: string) {
    super(`No se encontró precio para el producto ${productId} en la lista de precios seleccionada`, 404, 'PRICE_NOT_FOUND');
  }
}

export class RouteNotModifiableException extends BusinessException {
  constructor() {
    super('La hoja de ruta ya fue completada o cancelada y no admite cambios', 409, 'ROUTE_NOT_MODIFIABLE');
  }
}

export class OrderAlreadyInRouteException extends BusinessException {
  constructor(orderId: string) {
    super(`El pedido ${orderId} ya está asignado a otra hoja de ruta`, 409, 'ORDER_ALREADY_IN_ROUTE');
  }
}

export class ExpenseNotFoundException extends BusinessException {
  constructor() {
    super('Gasto operativo no encontrado', 404, 'EXPENSE_NOT_FOUND');
  }
}

export class ExpenseNotCancellableException extends BusinessException {
  constructor() {
    super('El gasto operativo ya se encuentra anulado', 409, 'EXPENSE_NOT_CANCELLABLE');
  }
}

export class RouteNotFoundException extends BusinessException {
  constructor() {
    super('Hoja de ruta no encontrada', 404, 'ROUTE_NOT_FOUND');
  }
}

export class OrderNotConfirmedException extends BusinessException {
  constructor(orderId: string) {
    super(`El pedido ${orderId} no está confirmado y no puede asignarse a una hoja de ruta`, 409, 'ORDER_NOT_CONFIRMED');
  }
}
