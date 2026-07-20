# Feature Spec: CatalogModule

## Propósito

Módulo de solo lectura para la operatoria diaria. Administra el catálogo de productos, categorías y listas de precios. Es un módulo "tonto" — hace ABM (Alta, Baja, Modificación) sin lógica de negocio compleja.

## Modelos que Posee

- `Category`
- `Product`
- `ProductComponent`
- `PriceTier`
- `ProductPrice`

## Dependencias

- **Importa:** Ningún módulo de dominio. Solo `@sede/database`.
- **Exporta:** `CatalogService` (consumido por `InventoryModule` y `SalesModule` para resolver productos y precios).

---

## API Endpoints

### Categorías

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/categories` | Listar categorías activas | Query: `?includeInactive=true` | `Category[]` |
| `GET` | `/api/categories/:id` | Detalle con subcategorías y productos | — | `Category & { children, products }` |
| `POST` | `/api/categories` | Crear categoría | `CreateCategoryDto` | `Category` |
| `PATCH` | `/api/categories/:id` | Actualizar categoría | `UpdateCategoryDto` | `Category` |
| `DELETE` | `/api/categories/:id` | Soft delete (`isActive=false`) | — | `204 No Content` |

### Productos

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/products` | Listar productos (paginado) | Query: `?page, ?limit, ?search, ?categoryId, ?active` | `{ data: Product[], total, page, limit }` |
| `GET` | `/api/products/:id` | Detalle con precios, componentes | — | `Product & { prices, components }` |
| `POST` | `/api/products` | Crear producto | `CreateProductDto` | `Product` |
| `PATCH` | `/api/products/:id` | Actualizar producto | `UpdateProductDto` | `Product` |
| `DELETE` | `/api/products/:id` | Soft delete (`isActive=false`) | — | `204 No Content` |
| `POST` | `/api/products/:id/components` | Agregar componente a pack | `AddComponentDto` | `ProductComponent` |
| `DELETE` | `/api/products/:id/components/:componentId` | Quitar componente del pack | — | `204 No Content` |

### Listas de Precios

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/price-tiers` | Listar listas de precios | — | `PriceTier[]` |
| `POST` | `/api/price-tiers` | Crear lista de precios | `CreatePriceTierDto` | `PriceTier` |
| `PATCH` | `/api/price-tiers/:id` | Actualizar lista de precios | `UpdatePriceTierDto` | `PriceTier` |
| `PUT` | `/api/products/:id/prices` | Asignar/actualizar precio en un tier | `SetProductPriceDto` | `ProductPrice` |
| `GET` | `/api/products/:id/prices` | Listar precios de un producto en todos los tiers | — | `ProductPrice[]` |

---

## DTOs

### CreateCategoryDto

```typescript
class CreateCategoryDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsUUID()
  parentId?: string;
}
```

### UpdateCategoryDto

```typescript
class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsUUID()
  parentId?: string | null;
}
```

### CreateProductDto

```typescript
class CreateProductDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  sku: string;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsUUID()
  categoryId: string;

  @IsOptional()
  @IsBoolean()
  isReturnable?: boolean; // default false

  @IsOptional()
  @IsBoolean()
  isComposite?: boolean; // default false

  @IsOptional()
  @IsString()
  @MaxLength(30)
  unitLabel?: string; // default "unidad"
}
```

### UpdateProductDto

```typescript
class UpdateProductDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsBoolean()
  isReturnable?: boolean;

  @IsOptional()
  @IsBoolean()
  isComposite?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  unitLabel?: string;
}
```

> **Nota:** El `sku` NO es editable después de la creación.

### AddComponentDto

```typescript
class AddComponentDto {
  @IsUUID()
  childProductId: string;

  @IsInt()
  @Min(1)
  quantity: number;
}
```

### CreatePriceTierDto

```typescript
class CreatePriceTierDto {
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  name: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean; // default false
}
```

### UpdatePriceTierDto

```typescript
class UpdatePriceTierDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
```

### SetProductPriceDto

```typescript
class SetProductPriceDto {
  @IsUUID()
  priceTierId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price: number; // Se convierte a Decimal en el servicio
}
```

---

## Servicios Internos

### CatalogService

```typescript
class CatalogService {
  // ─── Categorías ───
  findAllCategories(includeInactive?: boolean): Promise<Category[]>;
  findCategoryById(id: string): Promise<Category>;
  createCategory(dto: CreateCategoryDto): Promise<Category>;
  updateCategory(id: string, dto: UpdateCategoryDto): Promise<Category>;
  softDeleteCategory(id: string): Promise<void>;

  // ─── Productos ───
  findAllProducts(filters: ProductFilterParams): Promise<PaginatedResult<Product>>;
  findProductById(id: string): Promise<Product>;
  createProduct(dto: CreateProductDto): Promise<Product>;
  updateProduct(id: string, dto: UpdateProductDto): Promise<Product>;
  softDeleteProduct(id: string): Promise<void>;

  // ─── Componentes de Pack ───
  addComponent(productId: string, dto: AddComponentDto): Promise<ProductComponent>;
  removeComponent(productId: string, componentId: string): Promise<void>;
  getComponents(productId: string): Promise<ProductComponent[]>;

  // ─── Precios ───
  findAllPriceTiers(): Promise<PriceTier[]>;
  createPriceTier(dto: CreatePriceTierDto): Promise<PriceTier>;
  updatePriceTier(id: string, dto: UpdatePriceTierDto): Promise<PriceTier>;
  setProductPrice(productId: string, dto: SetProductPriceDto): Promise<ProductPrice>;
  getProductPrices(productId: string): Promise<ProductPrice[]>;

  // ─── Métodos consumidos por otros módulos ───
  /**
   * Resuelve el precio de un producto para un tier específico.
   * Usado por SalesModule para calcular totales.
   */
  resolvePrice(productId: string, priceTierId: string): Promise<Decimal | null>;
}
```

---

## Reglas de Negocio

1. **Categoría con productos:** No se puede hacer soft delete de una categoría que tenga productos activos → `CategoryHasProductsException` (HTTP 409).
2. **SKU inmutable:** El SKU no es editable después de la creación. Si viene en un `UpdateProductDto`, se ignora.
3. **SKU único:** No se puede crear un producto con un SKU que ya existe → `DuplicateSkuException` (HTTP 409).
4. **Pack válido:** Un producto marcado como `isComposite=true` debe tener al menos un `ProductComponent`. El sistema no fuerza esto al crear (se puede crear vacío y agregar después), pero sí al intentar vender.
5. **Sin auto-referencia:** Un producto no puede ser componente de sí mismo → `SelfReferenceComponentException` (HTTP 400).
6. **Circularidad:** Un componente no puede ser a su vez compuesto del padre (A contiene B, B contiene A) → `CircularComponentException` (HTTP 400).
7. **PriceTier default único:** Solo puede existir un `PriceTier` con `isDefault=true`. Al marcar uno como default, el anterior pierde el flag.
8. **Precios no negativos:** Todo precio debe ser `>= 0` (puede haber productos bonificados a $0).
9. **Soft delete de producto:** Al hacer soft delete, el producto deja de aparecer en búsquedas pero sus registros históricos (OrderItems, StockMovements) permanecen intactos.

---

## Excepciones Personalizadas

| Excepción | Código HTTP | Cuándo se lanza |
|-----------|------------|-----------------|
| `CategoryHasProductsException` | 409 | Soft delete de categoría con productos activos |
| `CategoryNotFoundException` | 404 | Categoría no encontrada |
| `DuplicateSkuException` | 409 | Crear producto con SKU existente |
| `ProductNotFoundException` | 404 | Producto no encontrado |
| `SelfReferenceComponentException` | 400 | Producto como componente de sí mismo |
| `CircularComponentException` | 400 | Referencia circular en componentes |
| `PriceTierNotFoundException` | 404 | Lista de precios no encontrada |

---

## Swagger/OpenAPI

Todos los endpoints deben documentarse con los siguientes decoradores:

- `@ApiTags('Catálogo')` en los controllers
- `@ApiOperation({ summary: '...' })` en cada endpoint
- `@ApiResponse({ status: 200, type: ... })` con los tipos de respuesta
- `@ApiParam()` para parámetros de ruta
- `@ApiQuery()` para filtros opcionales
