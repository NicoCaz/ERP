# Feature Spec: Ofertas, Combos y Venta por Peso

## Estado

| Patrón | Estado | Cómo |
|---|---|---|
| **Combos / descuento por cantidad** | ✅ **Implementado**, con otro diseño | `Offer` + `OfferItem` |
| **Venta por peso (cantidad decimal)** | ❌ **No implementado** | `quantity` sigue siendo entero |

> El diseño original proponía `ComboComponent` + `Product.isCombo` (un producto
> compuesto que descuenta stock de sus componentes). **Se descartó.** Lo que se
> implementó es `Offer`: un precio total fijo sobre productos que siguen siendo
> normales. Más abajo, por qué.

---

## Lo implementado: `Offer`

### Modelo

```prisma
enum OfferType {
  QTY_BREAK   // descuento por cantidad del mismo producto
  COMBO       // combinación de productos distintos
}

model Offer {
  id         String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  name       String
  type       OfferType
  totalPrice Decimal   @db.Decimal(12, 2)   // precio final de todo el combo
  isActive   Boolean   @default(true)
  items      OfferItem[]
}

model OfferItem {
  id        String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  offerId   String  @db.Uuid
  productId String  @db.Uuid
  quantity  Int                             // entero: no hay peso

  @@unique([offerId, productId])
}
```

### Cómo funciona

Una `Offer` define un **precio total fijo** que aplica cuando el carrito cumple
las cantidades de todos sus `OfferItem`.

- El producto **no cambia**: no hay `isCombo`, no hay producto compuesto, no hay
  fila de `Inventory` fantasma.
- El stock se descuenta de los productos reales, como en cualquier venta.
- **La aplica el cajero a mano**: el POS muestra las ofertas aplicables con un
  botón "Aplicar", que reparte el `totalPrice` entre las líneas del carrito
  proporcionalmente y les cambia el `unitPrice`.
- Como `unitPrice` baja pero `listPrice` queda congelado, el descuento de la
  oferta queda medible igual que cualquier otro.

### Por qué se descartó `ComboComponent`

| `ComboComponent` (descartado) | `Offer` (implementado) |
|---|---|
| Producto nuevo por combo, con SKU y precio propios | Ningún producto nuevo |
| Stock del combo = mín(stock componente / qty) — hay que calcularlo en cada búsqueda | Stock real, sin cálculo |
| Descuenta stock de componentes: rama aparte en `decrementStock` | Usa el camino de siempre |
| El catálogo se llena de productos que no existen físicamente | El catálogo sigue siendo lo que hay en el depósito |

El negocio no vende "packs" como unidad: arma promociones sobre lo que ya tiene.
`Offer` modela eso; `ComboComponent` modelaba otra cosa.

### Dónde está

| Qué | Dónde |
|---|---|
| Servicio | `src/lib/server/offers.ts` (`offersService`) |
| ABM | `src/routes/(app)/catalogo/ofertas/` |
| Aplicación en el POS | `src/routes/caja/(local)/+page.svelte` (`applicableOffers`, `applyOffer`) |

### Limitaciones actuales

1. **No se aplica sola.** El cajero tiene que verla y tocar "Aplicar". Si no lo
   hace, el cliente paga precio de lista.
2. **La pantalla exige cantidad exacta.** `offerAppliesToCart` compara con `===`,
   así que 7 unidades **no** disparan una oferta de 6. `offersService.getApplicableOffers`
   usa `>=`, pero **no la llama nadie**: la pantalla hace su propio match. Si
   alguna vez se usa, hay que unificar el criterio.
3. **Solo en la caja local.** La caja distribuidora y los pedidos B2B no las miran.
4. **Sin vigencia.** No hay fecha desde/hasta: se prende y apaga con `isActive`.

---

## Lo NO implementado: venta por peso

Sigue siendo un spec. Hoy `quantity` es **entero** en toda la cadena:
`OrderItem.quantity`, `Inventory.quantity`, `StockMovement.quantity` y
`OfferItem.quantity`.

`Product.unitLabel` **sí existe** (default `"unidad"`), así que un producto puede
decir "kg" — pero solo se vende de a números enteros de kg.

### Qué haría falta

1. `Inventory.quantity`, `StockMovement.quantity` y `OrderItem.quantity` a
   `Decimal(10,3)` — con migración y espejo en Drizzle.
2. Revisar toda la aritmética de stock: el optimistic locking no cambia, pero las
   comparaciones y sumas pasan a decimales (y `Number` en JS deja de ser exacto:
   hay que decidir si se redondea a 3 decimales en cada paso).
3. El POS acepta cantidad decimal cuando `unitLabel !== 'unidad'`.
4. Los CSV de resumen y los reportes ya formatean cantidades como enteros:
   habría que revisarlos.

Es un cambio transversal, no un feature aislado. Mientras el hielo se venda por
bolsa y no por kg, no hace falta.

### Regla de dos listas

Vale igual: ofertas y productos por peso siguen usando **Local** y **Mayorista**.
No se agregan listas extra.

---

## Fuera de alcance

- BOM multi-nivel y producción real
- Conversión de unidades (1 caja = 12 unidades)
- Balanza integrada
- Ofertas con vigencia por fecha
- Aplicación automática de ofertas
