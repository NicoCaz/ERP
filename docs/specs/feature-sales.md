# Feature Spec: Ventas B2B, Logística y Gastos

## Propósito

El **orquestador** del sistema. Maneja el ciclo de vida completo de las ventas B2B de la distribuidora, las hojas de ruta de distribución, repartidores y gastos operativos.

Es el único módulo que coordina varias escrituras en **una sola transacción**, pasando el contexto transaccional (`tx`) a los servicios de inventario y clientes.

## Implementación

| Qué | Dónde |
|---|---|
| Pedidos B2B | `src/lib/server/orders.ts` (`orderService`) |
| Repartidores y hojas de ruta | `src/lib/server/logistics.ts` (`driverService`, `deliveryRouteService`) |
| Gastos operativos | `src/lib/server/expenses.ts` (`expenseService`) |
| Pantallas | `src/routes/(app)/ventas/`, `/logistica/`, `/gastos/` |
| Caja distribuidora | `src/routes/caja/distribuidora/` → `/caja/api/orders` |

> El diseño original hablaba de un "SalesModule" único. En el código son **tres
> archivos separados** que no se importan entre sí; lo único compartido es que las
> tres pantallas viven en el backoffice.

## Modelos que Posee

- `Order`
- `OrderItem`
- `Payment`
- `DeliveryRoute`
- `Driver`
- `Expense`

## Dependencias

- `orders.ts` **importa:** `inventory.ts`, `ledger.ts`, `arca.ts`, `catalog.ts` (por `BusinessError`).
- `logistics.ts` y `expenses.ts` solo usan `db` y `BusinessError`.
- **Nadie importa `orders.ts`.** Es un orquestador terminal.

## Acceso

Pedidos, logística y gastos viven en el backoffice por `load` + form actions.

| Pantalla | Ruta |
|---|---|
| Pedidos | `/ventas/pedidos` |
| Nuevo pedido | `/ventas/pedidos/nuevo` |
| Detalle / cambio de estado / cancelación | `/ventas/pedidos/[id]` |
| Hojas de ruta | `/logistica`, `/logistica/hojas/[id]` |
| Gastos operativos | `/gastos` |
| Pagos a empleados | `/gastos/empleados` (lectura de los `SALARY` de caja) |

Único endpoint HTTP, para la caja distribuidora:

| Método | Ruta | Para qué |
|---|---|---|
| `POST` | `/caja/api/orders` | Crear el pedido desde la caja mayorista |
| `GET` | `/caja/api/orders/products/search?q=` | Buscar productos con precio mayorista |

La caja distribuidora usa **el mismo `orderService.createOrder`** que el
backoffice, con `channel = 'DISTRIBUIDORA'` y `cashSessionId`.

## Entradas

```ts
// orderService.createOrder(input, userId?)
{
  clientId: string;                 // obligatorio, tiene que estar activo
  items: Array<{ productId, quantity, unitPrice? }>;  // unitPrice = override del vendedor
  payments: Array<{ method: 'CASH'|'CARD'|'QR'|'TRANSFER'|'ACCOUNT', amount }>;
  priceTierId?: string;             // si no viene, ver la cascada
  notes?: string;
  status?: 'PENDING' | 'CONFIRMED' | 'DELIVERED';   // default PENDING
  channel?: 'LOCAL' | 'DISTRIBUIDORA';
  cashSessionId?: string;
  emitInvoice?: boolean;            // opt-in explícito de Factura C
}

// logistics
deliveryRouteService.create({ date, driverId, vehiclePlate?, notes? })
deliveryRouteService.assignOrders(routeId, orderIds)
deliveryRouteService.updateStatus(id, status)
driverService.create({ name, phone? })

// expenses
expenseService.create({ category, amount, description, date? })
expenseService.cancel(id)
```

## Servicios

```ts
// orders.ts
orderService.createOrder(input, userId?)
orderService.cancelOrder(id, reason?, userId?)
orderService.updateStatus(id, status)
orderService.findAll(filters)
orderService.findById(id)

// logistics.ts
driverService.findAll(activeOnly?) / create / update
deliveryRouteService.create / findAll / findById / updateStatus / assignOrders / removeOrder

// expenses.ts
expenseService.create / findAll / cancel
```

## Flujo Transaccional — Crear Pedido

```
┌─────────────────────────────────────────────────────────┐
│                  db.transaction(async (tx) => {          │
│  1. Cargar el Client y verificar que esté activo        │
│     └── si no → OrderRequiresClientError                 │
│  2. Resolver la lista de precios (cascada, abajo)        │
│  3. Por cada item: listPrice, unitPrice y unitCost       │
│  4. Crear Order + OrderItems                             │
│  5. inventoryService.decrementStock(tx, items)           │
│  6. Crear Payments                                       │
│  7. Por cada pago con method='ACCOUNT':                  │
│     └── ledgerService.charge(tx, clientId, monto, id)    │
│                                                          │
│  ROLLBACK automático si falla cualquier paso             │
│  })                                                      │
└─────────────────────────────────────────────────────────┘
   8. FUERA de la transacción: si emitInvoice → arcaService
```

El paso 8 va afuera por lo mismo que en el POS: es I/O contra un tercero y un
timeout haría rollback de un pedido ya cargado. Ver
[feature-arca](feature-arca.md#fuera-de-la-transacción-siempre).

> A diferencia del POS, acá **no** se valida que `sum(payments) === total`. Un
> pedido B2B puede quedar parcialmente pago, y el saldo va a la cuenta corriente.

## Flujo de Cancelación

`orderService.cancelOrder(id, reason?, userId?)`, todo en una transacción:

1. Solo se cancela en `PENDING` o `CONFIRMED` → si no, `OrderNotCancellableError` (409).
2. **Devuelve el stock** con `incrementStock(..., 'RETURN')`. Sin `unitCost`, así
   que el WAC no se mueve: la mercadería vuelve al costo que ya tenía.
3. **Revierte la deuda:** por cada pago con `method='ACCOUNT'`, un
   `ledgerService.creditNote` por ese monto.
4. `status = 'CANCELLED'` y `deliveryRouteId = null` (sale de la hoja de ruta).

Los pedidos **no se borran**: se cancelan.

> **Pendiente conocido:** cancelar un pedido **no toca su `Invoice`**. Si ya se
> emitió Factura C, el comprobante queda vivo. Falta la nota de crédito ante ARCA.

## Resolución de Precios — Cascada

Solo hay dos listas: **Local** (default, POS) y **Mayorista** (B2B). Para cada
item, `createOrder` resuelve el `listPrice` así:

1. `ProductPrice` de la lista **Mayorista** → precio mayorista
2. Si no hay, `ProductPrice` de la lista **default** (Local) → fallback
3. Si tampoco hay → `PriceNotFoundError` (404): la venta entera falla

Después:

```
unitPrice = input.unitPrice ?? listPrice
```

`listPrice` se congela **siempre**, aunque el vendedor pise el precio: es lo que
permite medir cuánto se descontó y a quién.

El `priceTierId` que queda en el `Order` es
`input.priceTierId ?? tierMayorista.id ?? client.priceTierId`.

> **Acoplamiento frágil:** la lista mayorista se busca **por el nombre literal
> `'Mayorista'`**. Si alguien la renombra desde el ABM de listas, la cascada cae
> al precio Local y el B2B empieza a vender a precio minorista, sin ningún error.

Sin precio especial por cliente: se descartó.

## Reglas de Negocio

### Pedidos
1. **Cliente obligatorio y activo** → `OrderRequiresClientError`.
2. **Precio congelado doble:** `listPrice` (lista) y `unitPrice` (cobrado), siempre los dos.
3. **`unitCost` congelado** con el `avgCost` del momento, para el margen histórico.
4. **Stock al confirmar:** `createOrder` descuenta siempre, en cualquier estado inicial.
5. **Sin validación de pago completo.** El pedido puede quedar parcialmente pago; el resto es cuenta corriente. (En el POS **sí** se valida.)
6. **Solo `ACCOUNT` toca el ledger.** Los demás medios no generan deuda.
7. **No se borran:** se cancelan, y la cancelación devuelve stock y emite nota de crédito interna.
8. **Solo los `CONFIRMED`** se pueden asignar a una hoja de ruta.

### Presupuestos

- Un presupuesto (`QUOTE`) no registra pago, deuda, factura ni stock. Confirmarlo abre el formulario
  ya cargado y crea un pedido nuevo; el presupuesto se borra en la misma transacción.
- Se confirman **los precios que se le pasaron al cliente** (`agreed` en `src/lib/order-cart.ts`): ni la
  lista de hoy ni las promos los cambian. "Usar precio de hoy" los actualiza de a uno.
- `Order.quotePaymentMethod` y `Order.quoteSurchargePct` guardan la forma de pago y el recargo de
  reparto que ya está dentro de los precios. En un presupuesto anterior a esas columnas son null, y el
  formulario obliga a elegir la forma de pago en vez de suponer efectivo.
- La caja ve los presupuestos guardados en `/caja/presupuestos?ver=anteriores` (todos los operadores) y puede
  imprimirlos, mandarlos por WhatsApp y modificarlos, nunca confirmarlos ni cobrarlos. Modificar crea uno nuevo,
  con otro número, y borra el anterior. Uno confirmado o eliminado ya no existe, así que no aparece.

### Hojas de Ruta
9. Una hoja en `COMPLETED` o `CANCELLED` no se modifica → `RouteNotModifiableError`.
10. Un pedido no puede estar en dos hojas → `OrderAlreadyInRouteError`.
11. Solo se asignan pedidos `CONFIRMED` → `OrderNotConfirmedError`.
12. Cancelar un pedido lo saca de su hoja (`deliveryRouteId = null`).
13. Para repartir solo se ofrecen pedidos de oficina (`findAll({ toDeliver: true })`): confirmados, canal
    `DISTRIBUIDORA`, sin sesión de caja y sin hoja. Un ticket de mostrador ya se entregó.
14. Completar la hoja marca entregados todos sus pedidos. El que no se entregó se saca antes y vuelve a la lista.
15. La hoja muestra dirección, teléfono, productos, forma de pago y la carga total del vehículo
    (`src/lib/delivery.ts`). La dirección y el teléfono que falten se cargan desde ahí al cliente.

### Gastos
13. **Se anulan, no se borran:** `status = 'CANCELLED'`.
14. **Los gastos de caja se crean solos.** Un `CashMovement` de tipo `SUPPLIER` o `SALARY` crea su `Expense`. **No volver a cargarlos** a mano: quedarían duplicados y la ganancia daría de menos.
15. Anular el `CashMovement` anula también su `Expense`.

## Errores

| Error | HTTP | Cuándo |
|-----------|------------|-----------------|
| `OrderRequiresClientError` | 400 | Cliente ausente o inactivo |
| `OrderNotFoundError` | 404 | Pedido inexistente |
| `OrderNotCancellableError` | 409 | Cancelar uno que no está `PENDING`/`CONFIRMED` |
| `PriceNotFoundError` | 404 | El producto no tiene precio en Mayorista ni en Local |
| `PaymentMismatchError` | 400 | Solo lo usa el POS (`sum(payments) !== total`) |
| `InsufficientStockError` | 409 | Sin stock (viene de `inventory.ts`) |
| `RouteNotFoundError` | 404 | Hoja de ruta inexistente |
| `RouteNotModifiableError` | 409 | Modificar una hoja completada o cancelada |
| `OrderAlreadyInRouteError` | 409 | El pedido ya está en otra hoja |
| `OrderNotConfirmedError` | 400 | Asignar un pedido que no está `CONFIRMED` |
| `ExpenseNotFoundError` | 404 | Gasto inexistente |
| `ExpenseNotCancellableError` | 409 | Anular un gasto ya anulado |
