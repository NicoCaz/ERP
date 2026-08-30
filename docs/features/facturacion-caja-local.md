# Comprobantes automáticos en Caja Local + resúmenes del día

Tipo: `feature`
Prioridad: `high`
Status: implementado — **facturación MOCKEADA** (falta delegación de claves ARCA)

## Contexto

La caja minorista tenía un checkbox "Emitir Factura C" que el cajero podía dejar
sin marcar en cualquier venta. Ahora la regla es:

| Cobro | Comprobante |
| --- | --- |
| Tarjeta | **siempre**, sin opción |
| QR | **siempre**, sin opción |
| Mixto con tramo de tarjeta > 0 | **siempre**, sin opción |
| Efectivo puro | lo decide el cajero |

La regla se evalúa **en el servidor** (`shouldEmitInvoice` en
`src/lib/pos-invoicing.js`, llamada desde `posService.createSale`). El flag que
manda el navegador solo se mira cuando el cobro es 100% efectivo: un cliente
alterado no puede saltear el comprobante de una venta con tarjeta.

## Ofuscación de la UI

Nada en la caja nombra a ARCA ni habla de facturar:

- El toggle se llama **"Ticket detallado"** y **solo aparece cuando el cobro es
  todo en efectivo**. Con tarjeta/QR directamente no se muestra: no hay señal de
  que exista una decisión.
- Los reportes se llaman **"Resumen del día"** y **"Resumen detallado"**.
- La URL de descarga usa `?scope=todas|detallado` — tampoco menciona ARCA.

Código interno del equipo: **"detallado" = con comprobante fiscal**.

El ticket impreso sí muestra el número de comprobante y el CAE cuando se emitió:
es el documento que se lleva el cliente y legalmente tiene que decirlo. Cuando no
se emitió, mantiene el "Documento no fiscal" que ya tenía.

## Resúmenes del día (F7, o el botón de hoja al lado de cerrar caja)

Dos CSV, mismo universo (ventas de la Caja Local del día, sin canceladas), así
que reconcilian entre sí:

| Archivo | Contenido |
| --- | --- |
| `resumen-dia-YYYY-MM-DD.csv` | TODAS las ventas: ticket, hora, items, efectivo/tarjeta/QR, recargo, total, cobrado y número de comprobante si lo hubo |
| `resumen-detallado-YYYY-MM-DD.csv` | SOLO las que generaron comprobante emitido: punto de venta, número, CAE, vencimiento, total, origen. Más una sección de pendientes con el motivo del fallo |

El día se corta en **hora argentina** (UTC−3 fijo, no hay DST desde 2009), no en
UTC: una venta de las 22:00 cae en el día que corresponde y no en el siguiente.

## Estado ARCA: mockeado

Todavía no hay delegación de claves, así que corre `arcaFakeAdapter` y los CAE
son ficticios. Para que eso no se confunda nunca con un comprobante real:

- `Invoice.isMock` (columna nueva, **default `true`**) marca el origen de cada
  comprobante. El default falla hacia el lado seguro: sin origen declarado, se
  asume simulado.
- El ticket impreso avisa **"COMPROBANTE SIMULADO — SIN VALIDEZ FISCAL"**.
- El `resumen-detallado` arranca con una línea `ATENCION` y trae una columna
  `Origen` con `SIMULADO` / `REAL`.

### Qué hay que hacer cuando lleguen las claves

1. Implementar `arcaSoapAdapter` en `src/lib/server/arca.ts` (WSAA + WSFEv1 +
   firma CMS). Hoy tira un error a propósito.
2. Setear `ARCA_CERT_PATH` y `ARCA_KEY_PATH` en el entorno. Con las dos
   presentes, `getArcaPort()` ya devuelve el adapter real e `isMock` pasa a
   `false` solo. Los avisos de "SIMULADO" desaparecen sin tocar código.
3. Verificar `ARCA_CUIT` y `ARCA_PUNTO_DE_VENTA`.
4. Los comprobantes viejos quedan marcados `isMock = true` — no hay que
   depurarlos, pero **no se declaran**.

## Efecto colateral en el reporte diario

`/reportes` reparte el día en cuatro grupos, y el primero — **Facturado
(Gobierno)** — se decidía con "¿tiene factura?". Eso funcionaba mientras facturar
era la excepción y solo pasaba cuando el cliente lo pedía.

Con la regla nueva, toda venta con tarjeta o QR tiene comprobante, así que el
criterio viejo habría mandado **todo el mostrador electrónico a "Facturado
(Gobierno)"** y dejado **POSNET en cero**.

Arreglado en `reportsService.getDailySalesBreakdown`: una venta LOCAL con cobro
electrónico se considera facturada *automáticamente* y ya no cuenta como
Gobierno. Además ahora solo cuentan las `Invoice` en `ISSUED` — una emisión
fallida no es una venta facturada.

```ts
const autoInvoiced = order.channel === 'LOCAL' && hasElectronicPayment(order.payments);
const issuedInvoice = order.invoices.some((i) => i.status === 'ISSUED');
if (issuedInvoice && !autoInvoiced) segment = 'GOBIERNO';
```

**Queda sin resolver:** un cliente de gobierno que paga con tarjeta en el
mostrador cae en POSNET, no en Gobierno. Distinguirlo necesita marcar al cliente
o persistir quién pidió el comprobante — hoy no existe ninguna de las dos cosas.
Si el dueño usa ese número para algo, hay que decidirlo.

## Notas técnicas

- Migración: `packages/database/prisma/migrations/20260830140000_pos_qr_and_invoice_origin/`
  — agrega el valor `QR` al enum `PaymentMethod` y la columna `Invoice.isMock`.
  Correr **antes** de pushear (la app no migra sola).
- `QR` es un medio de cobro propio, no un alias de `CARD`: se concilia contra
  otro proveedor. Aparece en el arqueo de cierre de caja y en los resúmenes.
- El recargo por tarjeta sigue aplicando solo a `CARD`. QR va sin recargo.
- Si ARCA falla, la venta **no se pierde**: queda cobrada, con una `Invoice` en
  `ERROR`. El ticket lo avisa y el resumen detallado la lista como pendiente.
- El desglose diario de `/reportes` cambió de criterio: ver arriba.
- Chequeos sin base ni framework:
  - `node scripts/check-pos-invoicing.mjs` — la regla del comprobante y el corte del día
  - `node scripts/check-day-report.mjs` — armado de los dos CSV

## Pendiente

- Reintento manual de un comprobante en `ERROR` desde el backoffice. Hoy hay que
  hacerlo por base. No bloquea el uso diario.
