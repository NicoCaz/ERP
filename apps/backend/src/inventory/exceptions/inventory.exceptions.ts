import { BusinessException } from '../../common/exceptions/business.exception';

export class InsufficientStockException extends BusinessException {
  constructor(productId: string, available: number, requested: number) {
    super(`Stock insuficiente para el producto. Disponible: ${available}, Solicitado: ${requested}`, 409, 'INSUFFICIENT_STOCK');
    // En un escenario real, podríamos pasar un payload más rico en la excepción
    // pero el BusinessException base espera un mensaje string por ahora.
  }
}

export class StockConflictException extends BusinessException {
  constructor(productId: string) {
    super(`Conflicto de concurrencia al actualizar stock del producto ${productId}. Por favor, reintente.`, 409, 'STOCK_CONFLICT');
  }
}

export class ProductNotInInventoryException extends BusinessException {
  constructor(productId: string) {
    super(`El producto ${productId} no tiene registro en el inventario.`, 404, 'PRODUCT_NOT_IN_INVENTORY');
  }
}

export class NotAPurchaseException extends BusinessException {
  constructor(movementId: string) {
    super(`El movimiento ${movementId} no es una compra (PURCHASE), no se puede corregir su costo.`, 400, 'NOT_A_PURCHASE');
  }
}
