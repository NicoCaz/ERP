# Feature Spec: Catálogo

## Propósito

Administra el catálogo de productos, categorías y listas de precios. Módulo "tonto" — ABM sin lógica de negocio compleja. **Solo productos unitarios** (sin packs ni BOM).

## Implementación

| Qué | Dónde |
|---|---|
| Servicio | `src/lib/server/catalog.ts` (`catalogService`) |
| Ofertas | `src/lib/server/offers.ts` (`offersService`) — ver [combos](feature-combos-peso.md) |
| Pantallas | `src/routes/(app)/catalogo/` (productos, categorías, ofertas) |
| Chequeo de SKU en vivo | `src/routes/(app)/catalogo/productos/sku-lookup/+server.ts` |

> `catalog.ts` define **`BusinessError`**, la clase base de los errores de negocio
> de todo el sistema. Es la raíz del grafo de dependencias: no importa ningún otro servicio.

## Modelos que Posee

- `Category`
- `Product`
- `PriceTier`
- `ProductPrice`

## Dependencias

- **No importa nada.** Solo `db` (Drizzle).
- **Todos** los demás servicios importan `BusinessError` desde acá.

## Acceso

El catálogo vive **entero** en el backoffice: `load` para leer y form actions para
escribir, llamando a `catalogService` directo. **No hay endpoints REST de catálogo.**

| Pantalla | Ruta | Qué hace |
|---|---|---|
| Productos | `/catalogo/productos` | Listado con búsqueda, categoría, stock y estado |
| Nuevo producto | `/catalogo/productos/nuevo` | Alta + precios por lista |
| Detalle | `/catalogo/productos/[id]` | Edición, precios, y ajuste de stock inicial |
| Categorías | `/catalogo/categorias` | ABM |
| Ofertas | `/catalogo/ofertas`, `/catalogo/ofertas/nueva` | ABM de ofertas |

Único endpoint HTTP:

| Método | Ruta | Para qué |
|---|---|---|
| `GET` | `/catalogo/productos/sku-lookup?sku=` | Avisar en vivo que el código ya existe, antes de mandar el form |

El POS busca productos por su propia ruta (`/caja/api/pos/products`), que devuelve
precio de la lista default y stock — ver [feature-pos](feature-pos.md).

## Entradas

No hay DTOs con decoradores: las form actions parsean el `FormData` y llaman al
servicio con objetos planos, tipados contra el schema de Drizzle
(`Partial<typeof schema.products.$inferInsert>`).

```ts
// Categoría
{ name: string; parentId?: string; isActive?: boolean }

// Producto
{
  name: string;            // obligatorio
  categoryId: string;      // obligatorio, tiene que existir
  sku?: string | null;     // se normaliza a MAYÚSCULAS; vacío => null
  barcode?: string | null;
  description?: string;
  imageUrl?: string;       // URL, no hay upload
  unitLabel?: string;      // default 'unidad'
  minStock?: number;       // default 0
  isStockManaged?: boolean;// default true
  isActive?: boolean;
}

// Lista de precios
{ name: string; isDefault?: boolean; isActive?: boolean }

// Precio de un producto en una lista
{ priceTierId: string; price: number }
```

## catalogService

```ts
// Categorías
getCategories(includeInactive?: boolean)
getCategoryById(id)
createCategory(data)
updateCategory(id, data)
deleteCategory(id)                       // soft: isActive = false

// Productos
getProducts(filters)                     // { search, categoryId, active, page, limit }
getProductById(id)
lookupBySku(sku, excludeId?)
createProduct(data)
updateProduct(id, data)
deleteProduct(id)                        // soft: isActive = false

// Precios
getPriceTiers(includeInactive?: boolean)
createPriceTier(data)
updatePriceTier(id, data)
deletePriceTier(id)                      // soft: isActive = false
setProductPrice(productId, { priceTierId, price })
```

> La resolución de precios de una venta **no** pasa por acá: `orderService` y
> `posService` consultan `ProductPrice` dentro de su propia transacción, sobre `tx`.

## Reglas de Negocio

1. **Categoría con productos:** no se puede desactivar una categoría con productos activos → `CategoryHasProductsError` (409).
2. **SKU normalizado:** se hace `trim` y se pasa a **MAYÚSCULAS**. Un string vacío se guarda como `null`, no como `''`.
3. **SKU único, contra dos columnas:** un código nuevo se compara *case-insensitive* contra `Product.sku` **y** `Product.barcode` de todos los productos, activos o no. Duplicado → `DuplicateSkuError` (409), y el mensaje aclara si el producto que lo ocupa está desactivado.
4. **El SKU sí es editable.** La única excepción es `MONTO-AJUSTE`: cambiarlo rompe el POS, así que lo bloquea `SkuLockedError` (409).
5. **SKU y barcode son opcionales.** Las líneas agrupadoras (ej. "SKYY SABORIZADOS") no tienen EAN propio.
6. **Solo unidades.** Cada SKU = una unidad de stock. Los combos se resuelven con `Offer`, no con productos compuestos: ver [combos](feature-combos-peso.md).
7. **Un solo PriceTier default.** Al marcar otro, el anterior pierde el flag.
8. **No desactivar la lista default** → `CannotDeactivateDefaultTierError` (409). Primero asignar otra.
9. **Precios ≥ 0.**
10. **Soft delete:** producto y lista dejan de aparecer en los listados activos; los históricos (`OrderItem`, precios ya usados) quedan intactos.
11. **`isStockManaged=false`** exime al producto del descuento de stock. Hoy solo lo usa `MONTO-AJUSTE`.

## Errores

Todos son `BusinessError`. Las páginas los traducen con `fail()` o `error()`.

| Error | HTTP | Cuándo |
|-----------|------------|-----------------|
| `CategoryNotFoundError` | 404 | Categoría inexistente, o `categoryId` que no existe al crear/editar un producto |
| `CategoryHasProductsError` | 409 | Desactivar una categoría con productos activos |
| `ProductNotFoundError` | 404 | Producto inexistente |
| `DuplicateSkuError` | 409 | El código ya está en otro producto (por `sku` o por `barcode`) |
| `SkuLockedError` | 409 | Intentar cambiarle el SKU a `MONTO-AJUSTE` |
| `PriceTierNotFoundError` | 404 | Lista de precios inexistente |
| `CannotDeactivateDefaultTierError` | 409 | Desactivar la lista marcada como default |
