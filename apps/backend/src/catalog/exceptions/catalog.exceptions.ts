import { BusinessException } from '../../common/exceptions/business.exception';

export class CategoryHasProductsException extends BusinessException {
  constructor() {
    super('No se puede eliminar una categoría que contiene productos activos.', 409, 'CATEGORY_HAS_PRODUCTS');
  }
}

export class CategoryNotFoundException extends BusinessException {
  constructor() {
    super('Categoría no encontrada.', 404, 'CATEGORY_NOT_FOUND');
  }
}

export class DuplicateSkuException extends BusinessException {
  constructor() {
    super('Ya existe un producto con el mismo SKU.', 409, 'DUPLICATE_SKU');
  }
}

export class ProductNotFoundException extends BusinessException {
  constructor() {
    super('Producto no encontrado.', 404, 'PRODUCT_NOT_FOUND');
  }
}

export class PriceTierNotFoundException extends BusinessException {
  constructor() {
    super('Lista de precios no encontrada.', 404, 'PRICE_TIER_NOT_FOUND');
  }
}

export class CannotDeactivateDefaultTierException extends BusinessException {
  constructor() {
    super('No se puede eliminar la lista de precios por defecto.', 409, 'CANNOT_DEACTIVATE_DEFAULT_TIER');
  }
}
