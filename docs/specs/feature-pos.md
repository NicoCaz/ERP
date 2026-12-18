# Feature Spec: POS — Caja Local (Minorista)

## Propósito

Venta rápida en mostrador para el local minorista. Inspirado en la UX de
cobrando.app: búsqueda por escáner/nombre, Enter para agregar, F2 para cobrar.
Cada caja física = un usuario cajero con su sesión de caja.

## Implementación

| Qué | Dónde |
|---|---|
| Lógica de venta | `src/lib/server/pos.ts` (`posService`) |
| Sesiones y movimientos de caja | `src/lib/server/cash-session.ts` (`cashSessionService`) |
| Reglas puras (comprobante, día argentino) | `src/lib/pos-invoicing.js` |
| Armado de los CSV de resumen | `src/lib/day-report.js` |
| Pantalla | `src/routes/caja/(local)/+page.svelte` |
| API que consume | `src/routes/caja/api/**` vía `src/lib/services/pos.service.ts` |
| Autochequeos | `scripts/check-pos-invoicing.mjs`, `scripts/check-day-report.mjs` |

---

## Modelos que Posee

- `CashSession` — sesión de caja (apertura/cierre)
- `CashMovement` — retiros y pagos hechos desde la caja

### Modelos que Usa

- `Order` + `OrderItem` + `Payment` — la venta POS genera un `Order` con `channel = LOCAL`
- `Inventory` — descuenta stock vía `inventoryService`
- `Invoice` — Factura C vía `arcaService`
- `Offer` — ofertas que el cajero aplica a mano

---

## Diseño: la venta POS es un Order

La venta POS **no** es un modelo separado. Es un `Order` con:

- `channel = LOCAL`
- `clientId` = **Consumidor Final** (cliente del seed, CUIT `00000000000`)
- `priceTierId` = lista **default** (`Local`), o **Mayorista** si el cajero activó
  el modo mayorista (botón Minorista/Mayorista o F9). Misma sesión y mismo cajón;
  sin ofertas; producto sin precio mayorista cae al de lista. Vuelve a minorista
  después de cada venta. Fiado / cuenta corriente sigue en la Caja Distribuidora.
- `status = CONFIRMED` (no hay borrador en POS)
- `cashSessionId` = la sesión abierta del cajero

Así se reusa `inventoryService.decrementStock`, los reportes y la auditoría de
`StockMovement`.

---

## Acceso HTTP

El POS es una SPA: no usa form actions, va por `fetch` a `/caja/api/*`. Todas las
rutas exigen sesión válida (cookie `jwt`) y rol de caja — lo aplica
`hooks.server.ts`, no cada endpoint.

### Sesiones de caja

| Método | Ruta | Descripción |
|--------|------|-------------|
| action | `?/open` (en `/caja` y `/caja/distribuidora`) | Abrir sesión |
| `POST` | `/caja/api/cash-sessions/close` | Cerrar sesión |
| `GET` | `/caja/api/cash-sessions/summary?channel=` | Resumen del turno (incluye retiros) |
| `GET` | `/caja/api/cash-sessions/movements?channel=` | Retiros/pagos del turno |
| `POST` | `/caja/api/cash-sessions/movements` | Registrar retiro, pago a proveedor o sueldo |
| `POST` | `/caja/api/cash-sessions/movements/[id]/cancel` | Anular movimiento (y su gasto si tenía) |

### Ventas y productos

| Método | Ruta | Descripción |
|--------|------|-------------|
| `POST` | `/caja/api/pos/sales` | Crear venta POS |
| `GET` | `/caja/api/pos/products?q=` | Buscar por barcode/SKU/nombre, con precio y stock |
| `GET` | `/caja/resumen?date=` · `/caja/distribuidora/resumen?date=` · `/ventas/resumen?date=` | Resumen del día en formato ticket de cada caja y del backoffice, por separado (página imprimible) |
| `GET` | `/caja/api/pos/day-report?date=` | CSV del resumen detallado (comprobantes, caja local) |

> `posService.findSalesBySession` existe pero **no tiene endpoint ni pantalla**.
> Listar las ventas del turno sigue pendiente.

---

## Entrada de una venta

`POST /caja/api/pos/sales` → `posService.createSale(userId, input)`:

```ts
{
  items: Array<{
    productId?: string;   // ausente = monto suelto (usa el producto MONTO-AJUSTE)
    quantity: number;
    description?: string; // obligatorio en monto suelto
    unitPrice?: number;   // override; en monto suelto es el importe
  }>;
  payments: Array<{
    method: 'CASH' | 'CARD' | 'QR';
    amount: number;       // base, SIN el recargo de tarjeta
  }>;
  emitInvoice?: boolean;         // solo se mira si el cobro es 100% efectivo
  cardSurchargePercent?: number; // 0-100, aplicado solo a los pagos CARD
}
```

Validación en `assertPosPayments` antes de abrir la transacción: el array no puede
estar vacío, el método tiene que estar en el enum y el monto tiene que ser un
número finito >= 0. El body viene del navegador; no se delega al constraint de
Postgres.

---

## Flujo de venta

```
┌──────────────────────────────────────────────────────────────┐
│                  db.transaction(async (tx) => {               │
│                                                                │
│  1. Verificar CashSession OPEN del usuario, canal LOCAL       │
│  2. Resolver Consumidor Final + PriceTier default             │
│  3. Por cada item: precio del tier (o el override) + avgCost  │
│     └── sin productId → producto MONTO-AJUSTE, sin stock      │
│  4. Crear Order (channel=LOCAL, status=CONFIRMED) + items     │
│  5. inventoryService.decrementStock(tx, ...) — solo los       │
│     productos con isStockManaged                              │
│  6. Validar sum(payments) === total  → si no, PaymentMismatch │
│  7. Crear Payments; a los CARD se les suma el recargo y se    │
│     guarda en Payment.surcharge                               │
│                                                                │
│  ROLLBACK automático si falla cualquier paso                  │
│  })                                                           │
└──────────────────────────────────────────────────────────────┘
   8. FUERA de la transacción: si corresponde, emitir Factura C
```

**El paso 8 va fuera de la transacción a propósito.** Es I/O contra un tercero:
adentro dejaría la transacción abierta durante todo el round-trip, y un timeout
haría rollback de una venta ya cobrada con la mercadería sobre el mostrador.
Afuera, si ARCA falla queda una `Invoice` en `ERROR` y la venta sobrevive.

### Cuándo se emite comprobante

Lo decide el **servidor** con `shouldEmitInvoice(payments, emitInvoice)`
(`src/lib/pos-invoicing.js`):

| Cobro | Comprobante |
|---|---|
| Tarjeta | **siempre**, sin opción |
| QR | **siempre**, sin opción |
| Mixto con tramo de tarjeta > 0 | **siempre**, sin opción |
| Efectivo puro | lo decide el cajero (`emitInvoice`) |
| Transferencia / cuenta corriente | **nunca** (no existen en la caja local; la regla es compartida con distribuidora y backoffice) |

`emitInvoice` solo se mira cuando el cobro es 100% efectivo: un cliente
manipulado no puede saltear el comprobante de una venta con tarjeta.

### Ofuscación en la UI

La caja no nombra a ARCA ni habla de facturar:

- El toggle se llama **"Ticket detallado"** y **solo aparece con efectivo puro**.
  Con tarjeta/QR no se muestra — no hay señal de que exista una decisión.
- Los reportes son **"Resumen del día"** (ticket) y **"Resumen detallado"** (CSV).
- Código interno del equipo: **"detallado" = con comprobante fiscal**.

El ticket impreso **sí** muestra número de comprobante y CAE cuando se emitió: es
el documento del cliente y legalmente tiene que decirlo. Se renderiza desde la
`Invoice` que devolvió el backend, no desde lo que se pidió antes de cobrar, así
que una emisión fallida sale marcada.

---

## Medios de cobro

| Método | Recargo | Comprobante |
|---|---|---|
| `CASH` | no | opcional |
| `CARD` | sí, % fijo global de Settings → `Payment.surcharge` | obligatorio |
| `QR` | no | obligatorio |

`QR` es un medio propio, no un alias de `CARD`: se concilia contra otro proveedor
y aparece separado en el arqueo de cierre y en los resúmenes.

El recargo de tarjeta es **fijo global** configurado en `Settings.cardSurchargePercent`
y no puede modificarse desde la caja. `Payment.amount` guarda base + recargo,
`Payment.surcharge` guarda el recargo solo, y `Order.total` queda en la base.
Por eso el TOTAL del resumen del día es lo **cobrado** (suma de medios) y aclara el recargo incluido.

`ACCOUNT` y `TRANSFER` **no** existen en la caja local: no hay cuenta corriente en
mostrador. Sí en la caja distribuidora.

---

## Ofertas y Combos

`Offer` define precios especiales cuando el carrito cumple las cantidades de sus `OfferItem`.
Soporta tres modalidades:
1. `PAY_X_GET_Y` (Promos estilo 3x2 / Llevá X Pagá Y): atadas al precio de lista vigente del producto en el catálogo (`payQuantity * unitPrice`).
2. `PERCENTAGE` (Combos con % de descuento): atados a la suma de precios de lista vigentes de sus productos (`listTotal * (1 - discountPercent / 100)`).
3. `FIXED`: precio total fijo en pesos (escalas por volumen o combos cerrados).

**Las aplica el cajero a mano**: la pantalla de caja muestra las ofertas aplicables según el carrito, calcula el precio dinámico vigente y con el botón "Aplicar" distribuye el importe proporcionalmente entre las líneas correspondientes, etiquetando la descripción con `(oferta: ...)`.

> Discrepancia conocida: la pantalla exige cantidad **exacta** por producto,
> mientras `offersService.getApplicableOffers` usa `>=`. Esa función no la llama
> nadie — la pantalla hace su propio match. Si se usa alguna vez, unificar el criterio.

---

## Resúmenes del día

Universo: ventas de ese día sin canceladas (`posService.findSalesByDay`), separadas
por origen con `saleSource`: cada caja por su canal (`Order.cashSessionId` no nulo),
y **Backoffice** lo que no pasó por caja (Ventas → Pedidos). Cada origen tiene su
propio resumen; no se suman entre sí.

| Reporte | Ruta | Contenido |
|---|---|---|
| Resumen del día | `/caja/resumen` (F7, caja local) · `/caja/distribuidora/resumen` · `/ventas/resumen` (BO, botón en Pedidos) | Ticket imprimible (`day-summary-ticket.svelte`, load `loadDaySummary`), mismo molde que el ticket de venta (sale por la impresora del posnet). Cantidad de ventas, Efectivo / Tarjeta / QR (Transferencia y Cuenta Corriente solo si hubo), TOTAL cobrado y recargo incluido. `summarizeDay` |
| Resumen detallado | `/caja/api/pos/day-report?date=` → `resumen-detallado-<fecha>.csv` | Solo caja local, solo comprobantes `ISSUED`: punto de venta, número, fecha, CAE, vencimiento, total, **Origen** (`SIMULADO`/`REAL`). Sección aparte con las emisiones fallidas y su motivo. BOM UTF-8 (sin él, Excel en Windows abre en latin-1) |

### Corte del día

El día se corta en **hora argentina** (UTC−3 fijo; no hay DST desde 2009), no en
UTC. Los timestamps se guardan naive en UTC, así que un día local va de las 03:00
UTC a las 03:00 UTC del día siguiente. Sin esto, toda venta después de las 21:00
caería en el día siguiente. Helpers: `argentineDayRangeUtc` y `todayInArgentina`.

`caeVto` es una **fecha calendaria**, no un instante: se formatea sin corregir por
huso (`plainDate`), o el vencimiento se correría un día para atrás.

---

## Sesión de caja

### Reglas

1. Un usuario tiene **una sola sesión abierta por canal** a la vez.
2. Al abrir se registra `openingCash`; al cerrar, `closingCash` contado.
3. La diferencia contra el esperado es informativa: no bloquea el cierre.
4. Sin sesión abierta no se puede vender.

`expectedCash = openingCash + cobros en efectivo − retiros activos`

El resumen (`getSessionSummary`) devuelve además `totalCard`, `totalQr`,
`totalTransfer` y `totalAccount` — los dos últimos siempre en 0 en la caja local,
se usan en la distribuidora.

### Movimientos de caja (F6)

| Tipo | Crea `Expense` | Para qué |
|---|---|---|
| `WITHDRAWAL` | no | Sacar plata del cajón. Solo mueve efectivo, no es gasto operativo |
| `SUPPLIER` | sí, categoría `SUPPLIERS` | Pago a proveedor desde la caja |
| `SALARY` | sí, categoría `SALARIES` | Pago diario a un empleado |

`SUPPLIER` y `SALARY` crean el `Expense` para que ganancia = ventas − COGS −
gastos. **No volver a cargarlos** en Gastos del backoffice: quedarían duplicados.

`SALARY` exige un `payee` activo en la tabla `CashEmployee` (administrable desde
`/gastos/empleados`). Todo movimiento exige un motivo de al menos 3 caracteres.

Anular un movimiento lo pasa a `CANCELLED` y cancela también su `Expense`. Solo
se puede anular con la caja todavía abierta.

---

## UX

### Pantalla

- **Buscador** a la izquierda: acepta barcode del escáner o texto (nombre/SKU).
  Es donde vive el foco. Si el query parece un barcode y hay un único resultado,
  se agrega solo.
- **Ticket** a la derecha, con cantidades editables y el total abajo.
- **Cobrar** abre el modal de pago.

### Atajos

| Tecla | Acción |
|---|---|
| `Enter` | Agregar el producto buscado |
| `F1` | Ver atajos |
| `F2` | Cobrar |
| `F3` | Modo consultar precio (no agrega al ticket) |
| `F4` | Monto suelto |
| `F6` | Retiro / pago desde caja |
| `F7` | Resúmenes del día |
| `F8` | Limpiar el carrito |
| `Esc` | Cerrar el modal / limpiar la búsqueda |

---

## Errores

Todos son `BusinessError` (definida en `catalog.ts`). Los endpoints los traducen
a su `status` HTTP.

| Error | HTTP | Cuándo |
|-------|------|--------|
| `NoCashSessionOpenError` | 400 | Vender sin sesión abierta |
| `CashSessionAlreadyOpenError` | 409 | Abrir sesión teniendo una abierta |
| `CashSessionAlreadyClosedError` | 409 | Cerrar una sesión ya cerrada |
| `ConsumidorFinalNotFoundError` | 500 | Falta el cliente del seed |
| `InvalidPaymentMethodError` | 400 | Método fuera de `CASH`/`CARD`/`QR` |
| `InvalidCardSurchargeError` | 400 | Recargo fuera de 0-100 |
| `PaymentMismatchError` | 400 | `sum(payments) !== total` |
| `PriceNotFoundError` | 404 | El producto no tiene precio en la lista default |
| `InsufficientStockError` | 409 | Stock insuficiente |
| `InvalidCashMovementError` | 400 | Monto <= 0, motivo corto, o `payee` inválido |
| `CashMovementNotFoundError` | 404 | Anular un movimiento inexistente |
| `CashMovementNotCancellableError` | 409 | Anular uno ya anulado o con la caja cerrada |

---

## Reglas

1. **Sin cuenta corriente en mostrador.** Solo `CASH`, `CARD` y `QR`.
2. **Consumidor Final automático.** La pantalla no pide cliente; lo asigna el servidor.
3. **Stock obligatorio.** Sin stock suficiente, la venta falla entera.
4. **Sesión requerida.** Toda venta POS necesita una `CashSession` abierta.
5. **Precio de la lista default.** Con override manual solo en montos sueltos.
6. **El comprobante lo decide el servidor.** Ver [Cuándo se emite comprobante](#cuándo-se-emite-comprobante).
7. **Retiros del turno.** `WITHDRAWAL` solo mueve efectivo; `SUPPLIER` y `SALARY` también crean `Expense`.
8. **Los cortes por día son a UTC−3.** Nunca a UTC.
