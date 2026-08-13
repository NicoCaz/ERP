# Feature Spec: Combos y Venta por Peso

## Propósito

Extender el catálogo para soportar dos patrones adicionales de venta relevantes para una distribuidora de bebidas:

1. **Combos / Packs**: Un producto compuesto (ej: "Pack 6 Coca Cola 500ml") que al venderse descuenta stock de sus componentes.
2. **Venta por peso**: Productos que se venden por kg/litro con cantidad decimal (ej: hielo por kg).

## Estado: Spec definido / Implementación parcial

### Decisión de diseño: venta por peso

Se implementa como primer paso por ser el más simple y útil para el negocio (hielo por kg):

- `Product.unitLabel` ya existe (`"unidad"` por defecto). Para peso: `"kg"`, `"litro"`.
- `OrderItem.quantity` e `Inventory.quantity` pasan de `Int` a `Decimal(10,3)` para soportar fracciones.
- El POS permite ingresar cantidad decimal cuando `unitLabel` no es `"unidad"`.
- Stock se decrementa con la cantidad decimal (0.5 kg → decrementa 0.500).

### Decisión de diseño: combos

Se modela como un producto con componentes:

```prisma
model ComboComponent {
  id          String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  comboId     String  @db.Uuid
  combo       Product @relation("ComboComponents", fields: [comboId], references: [id])
  componentId String  @db.Uuid
  component   Product @relation("ComponentOf", fields: [componentId], references: [id])
  quantity    Int     @default(1)
}
```

- Al vender un combo, se descuenta stock de cada componente (no del combo mismo).
- El combo tiene su propio precio (puede ser < suma de componentes).
- `Product.isCombo: Boolean @default(false)` — flag para distinguir.
- En el admin: UI para crear combo seleccionando componentes y cantidades.
- En POS: se muestra como un producto normal. El stock mostrado es el mínimo de (stock_componente / qty_componente).

### Regla de dos listas (Local + Mayorista)

Los combos y productos por peso siguen la misma regla de precios: precio Local y precio Mayorista. No se agregan listas extra.

## Impacto en Inventory

- **Peso**: `Inventory.quantity` y `StockMovement.quantity` deben soportar decimales para kg/litro.
- **Combos**: `Inventory` del combo NO se usa; se lee el stock de los componentes.
- **Optimistic locking**: sin cambios, el `version` sigue protegiendo.

## No incluido

- BOM complejo (multi-nivel, producción)
- Conversión de unidades (1 caja = 12 unidades)
- Balanza integrada

## Plan de implementación

1. **Venta por peso** (esta iteración): cambiar `quantity` a Decimal donde sea necesario, POS soporta qty decimal si unitLabel != "unidad".
2. **Combos** (próxima iteración): modelo ComboComponent, lógica de stock por componentes, UI admin para armar combos.
