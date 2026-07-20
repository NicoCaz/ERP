# Feature Spec: CatalogModule

## Propósito

Administra el catálogo de productos, categorías y listas de precios. Módulo "tonto" — ABM sin lógica de negocio compleja. **Solo productos unitarios** (sin packs ni BOM).

## Modelos que Posee

- `Category`
- `Product`
- `PriceTier`
- `ProductPrice`

## Dependencias

- **Importa:** Ningún módulo de dominio. Solo `@sede/database`.
- **Exporta:** Nada obligatorio. Otros módulos leen catálogo vía Prisma/`tx` cuando hace falta.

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
| `GET` | `/api/products/:id` | Detalle con precios | — | `Product & { prices }` |
| `POST` | `/api/products` | Crear producto | `CreateProductDto` | `Product` |
| `PATCH` | `/api/products/:id` | Actualizar producto | `UpdateProductDto` | `Product` |
| `DELETE` | `/api/products/:id` | Soft delete (`isActive=false`) | — | `204 No Content` |

### Listas de Precios

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/price-tiers` | Listar listas | Query: `?includeInactive=true` | `PriceTier[]` |
| `POST` | `/api/price-tiers` | Crear lista de precios | `CreatePriceTierDto` | `PriceTier` |
| `PATCH` | `/api/price-tiers/:id` | Actualizar (nombre, isDefault) | `UpdatePriceTierDto` | `PriceTier` |
| `DELETE` | `/api/price-tiers/:id` | Soft delete (`isActive=false`) | — | `204 No Content` |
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
  @IsString()
  @MaxLength(30)
  unitLabel?: string; // default "unidad" (botella, cajón, bolsa, etc.)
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
  @IsString()
  @MaxLength(30)
  unitLabel?: string;
}
```

> **Nota:** El `sku` NO es editable después de la creación.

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

  // ─── Precios ───
  findAllPriceTiers(includeInactive?: boolean): Promise<PriceTier[]>;
  createPriceTier(dto: CreatePriceTierDto): Promise<PriceTier>;
  updatePriceTier(id: string, dto: UpdatePriceTierDto): Promise<PriceTier>;
  softDeletePriceTier(id: string): Promise<void>; // isActive=false
  setProductPrice(productId: string, dto: SetProductPriceDto): Promise<ProductPrice>;
  getProductPrices(productId: string): Promise<ProductPrice[]>;
}
```

> SalesModule resuelve precios dentro de su propia transacción (queries Prisma sobre `tx`).

---

## Reglas de Negocio

1. **Categoría con productos:** No se puede soft-delete una categoría con productos activos → `CategoryHasProductsException` (HTTP 409).
2. **SKU inmutable:** El SKU no es editable después de la creación. Si viene en `UpdateProductDto`, se ignora.
3. **SKU único:** SKU duplicado → `DuplicateSkuException` (HTTP 409).
4. **Solo unidades:** No hay packs ni productos compuestos. Cada SKU = una unidad de stock.
5. **PriceTier default único:** Solo un `PriceTier` con `isDefault=true`. Al marcar otro, el anterior pierde el flag.
6. **No desactivar el default:** Soft-delete de la lista default → `CannotDeactivateDefaultTierException` (HTTP 409). Primero asignar otro default.
7. **Precios no negativos:** Todo precio `>= 0`.
8. **Soft delete de producto / lista:** Dejan de aparecer en listados activos; históricos (OrderItems, precios ya usados) intactos.
9. **GET price-tiers:** Por defecto solo `isActive=true`. `?includeInactive=true` muestra todas.

---

## Excepciones Personalizadas

| Excepción | Código HTTP | Cuándo se lanza |
|-----------|------------|-----------------|
| `CategoryHasProductsException` | 409 | Soft delete de categoría con productos activos |
| `CategoryNotFoundException` | 404 | Categoría no encontrada |
| `DuplicateSkuException` | 409 | Crear producto con SKU existente |
| `ProductNotFoundException` | 404 | Producto no encontrado |
| `PriceTierNotFoundException` | 404 | Lista de precios no encontrada |
| `CannotDeactivateDefaultTierException` | 409 | Soft-delete de la lista marcada como default |

---

## Swagger/OpenAPI

- `@ApiTags('Catálogo')` en los controllers
- `@ApiOperation({ summary: '...' })` en cada endpoint
- `@ApiResponse({ status: 200, type: ... })` con los tipos de respuesta
- `@ApiParam()` / `@ApiQuery()` según corresponda
