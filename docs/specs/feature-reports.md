# Feature Spec: Reportes

## Propósito

Módulo de **solo lectura** para el dueño: qué se vende, cuánto se gana de verdad,
y cómo se reparte la facturación del día. No posee modelos ni escribe nada.

Montos siempre en **pesos ARS**.

## Implementación

| Qué | Dónde |
|---|---|
| Servicio | `src/lib/server/reports.ts` (`reportsService`) |
| Pantalla | `src/routes/(app)/reportes/` |
| Dashboard | `src/routes/(app)/+page.server.ts` |

> El spec original planeaba dos fases con una decena de reportes (P&L completo,
> cuentas por cobrar, aging, rotación de stock, desempeño de repartidores). **Lo
> implementado son dos consultas.** Abajo está lo que existe, y después lo que no.

---

## Modelos que Posee

Ninguno. Lee `Order`, `OrderItem`, `Payment`, `PriceTier` e `Invoice` directo por
Drizzle, sin pasar por otros servicios.

---

## Lo que existe

### 1. `getSalesSummary(from, to)`

Alimenta `/reportes` con un rango **Desde / Hasta** (default: últimos 30 días).

Toma los `Order` en estado `CONFIRMED` o `DELIVERED` del rango — **los dos
canales juntos**, local y distribuidora — y devuelve:

| Campo | Qué es |
|---|---|
| `totalRevenue` | Suma de `OrderItem.subtotal` |
| `totalCost` | Suma de `unitCost × quantity` (COGS según WAC congelado) |
| `grossProfit` | `totalRevenue − totalCost` |
| `marginPercent` | `grossProfit / totalRevenue × 100` |
| `averageTicket` | `totalRevenue / salesCount` |
| `salesCount` | Cantidad de pedidos |
| `byPaymentMethod[]` | Total y cantidad por `PaymentMethod` |
| `topProducts[]` | Por producto: unidades, ingreso, costo y margen |

> **Es margen bruto, no ganancia.** No resta `Expense`: el P&L real (ventas −
> COGS − gastos) sigue sin implementarse. Ver [Lo que no existe](#lo-que-no-existe).

### 2. `getDailySalesBreakdown(date)`

Reparte la facturación de **un** día en cuatro segmentos excluyentes, evaluados en
este orden:

| Segmento | Etiqueta en pantalla | Condición |
|---|---|---|
| `GOBIERNO` | Facturado (Gobierno) | Tiene una `Invoice` en `ISSUED` **y no fue facturada automáticamente** |
| `MAYORISTA` | Mayorista | La lista de precios del pedido no es la default |
| `EFECTIVO` | Efectivo | Algún pago en `CASH` |
| `POSNET` | Posnet (QR/Tarjeta) | Todo lo demás |

**La salvedad del primer segmento importa.** El segmento nació para marcar la
venta que se facturó *porque el cliente lo pidió*. Desde que la caja local
factura sola todo cobro electrónico, la sola presencia de un comprobante ya no
alcanza: sin excluir las automáticas, cada venta con tarjeta o QR caería en
"Facturado (Gobierno)" y POSNET quedaría en cero.

```ts
const autoInvoiced = order.channel === 'LOCAL' && hasElectronicPayment(order.payments);
const issuedInvoice = order.invoices.some((i) => i.status === 'ISSUED');
if (issuedInvoice && !autoInvoiced) segment = 'GOBIERNO';
```

Solo cuentan las `Invoice` en `ISSUED`: una emisión fallida no es una venta facturada.

> **Limitación:** un cliente de gobierno que paga con tarjeta en el mostrador cae
> en POSNET, no en GOBIERNO. Distinguirlo necesitaría marcar el cliente o
> persistir quién pidió el comprobante. Hoy no existe ninguna de las dos cosas.

---

## Export CSV

`/reportes` exporta a CSV **del lado del cliente** (`Blob` + `<a download>`), con
el resumen, el desglose diario, los medios de pago y los productos más vendidos.

Es distinto de los resúmenes de caja (`/caja/api/pos/day-report`), que se arman en
el servidor y cubren solo la caja local. Ver [feature-pos](feature-pos.md#resúmenes-del-día).

---

## Dashboard

`/` muestra tres números del día: total vendido, pedidos activos y cobros.

> **Bug conocido:** el loader llama a `orderService.findAll({})`, que pagina con
> **`limit = 50` por default**, y recién después filtra por fecha en JavaScript.
> Un día con más de 50 pedidos queda subcontado, sin ningún aviso. El arreglo es
> filtrar por fecha en la consulta (`findAll` ya acepta `from`/`to`), no traer
> una página y recortarla.

---

## Notas de implementación

- **Solo lectura.** `reports.ts` no importa ningún servicio: va directo a `db`.
  Nunca muta nada.
- **Los montos se devuelven como string** (`.toFixed(2)`); la página los pasa a
  número. Es para no perder precisión en el borde.
- **Agregación en JavaScript**, no en SQL: `getSalesSummary` trae los pedidos del
  rango con sus items y suma en memoria. Alcanza para el volumen actual; con años
  de historial hay que pasarlo a `SUM`/`GROUP BY`.
- **`endOfDay(date)`** extiende el `to` hasta las 23:59:59.999 **UTC**. Ojo: los
  reportes cortan en UTC, mientras los resúmenes de caja cortan a UTC−3. Los
  totales de un mismo día pueden no coincidir entre las dos pantallas.

---

## Lo que no existe

Especificado en su momento, **no implementado**:

| Reporte | Estado |
|---|---|
| P&L real (ventas − COGS − **gastos**) | ❌ `Expense` no entra en ningún reporte |
| Cuentas por cobrar / aging de deuda | ❌ El saldo se ve por cliente, no agregado |
| Valorización de stock | ⚠️ Existe como pantalla (`/inventario/valorizado`), no en `reports.ts` |
| Desempeño por repartidor | ❌ |
| Rotación de stock / productos parados | ❌ |
| Análisis de descuentos (`listPrice` vs `unitPrice`) | ❌ El dato se congela pero nadie lo lee |
| Ventas por canal (local vs distribuidora) | ❌ `getSalesSummary` los suma juntos |
| Pagos a empleados | ⚠️ Pantalla propia en `/gastos/empleados`, no un reporte |
