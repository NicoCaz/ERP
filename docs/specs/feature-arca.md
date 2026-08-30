# Feature Spec: Facturación Electrónica (ARCA / ex-AFIP)

## Propósito

Emitir **Factura C** (comprobante tipo 11) para monotributistas ante ARCA usando
los web services WSAA (autenticación) y WSFEv1 (factura electrónica).

> ## ⚠️ Estado: MOCKEADA
>
> Todavía no hay delegación de claves. El adapter real está declarado pero **sin
> implementar**: hoy corre el fake y **todos los CAE son ficticios**.
> Ver [Estado actual](#estado-actual-mockeada) y
> [`docs/features/facturacion-caja-local.md`](../features/facturacion-caja-local.md).

**Alcance:**
- Solo Factura C (monotributista). No Factura A ni B.
- No hay IVA discriminado.
- Certificados por variable de entorno; nunca se commitean.
- Port/adapter: adapter SOAP real + adapter fake para dev y test.

## Implementación

| Qué | Dónde |
|---|---|
| Servicio y adapters | `src/lib/server/arca.ts` (`arcaService`) |
| Config | `src/lib/server/env.ts` (`ARCA_*`) |
| Modelo | `Invoice` en `schema.prisma` / `db/schema.ts` |
| Quién lo llama | `posService.createSale` y `orderService.createOrder` |

**No tiene pantalla propia.** `arcaService.findAll` y `findById` existen pero no
los usa nadie: no hay listado de comprobantes en el backoffice. Es la pieza que
más falta para poder reintentar una emisión fallida sin entrar a la base.

---

## Modelo: Invoice

```prisma
enum InvoiceType   { FACTURA_C }
enum InvoiceStatus { PENDING, ISSUED, ERROR }

model Invoice {
  id           String        @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  orderId      String        @db.Uuid
  order        Order         @relation(fields: [orderId], references: [id])
  type         InvoiceType   @default(FACTURA_C)
  status       InvoiceStatus @default(PENDING)
  puntoDeVenta Int
  numero       Int?
  cae          String?
  caeVto       DateTime?
  cuit         String
  importeTotal Decimal       @db.Decimal(12, 2)

  arcaRequest  String? @db.Text
  arcaResponse String? @db.Text
  arcaErrorMsg String?

  /// true = CAE simulado por el adapter fake
  isMock Boolean @default(true)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([puntoDeVenta, numero, type])
  @@index([orderId])
  @@index([status])
}
```

### `isMock`

Marca si el CAE lo generó el adapter fake. **Default `true`**, a propósito: si
alguna vez se inserta un comprobante sin declarar origen, se asume simulado y no
real. Falla hacia el lado seguro.

Sin esta columna, el día que lleguen los certificados los CAE ficticios de hoy
serían indistinguibles de los válidos dentro de la misma tabla.

Se propaga a:
- El **ticket impreso**: `COMPROBANTE SIMULADO — SIN VALIDEZ FISCAL`.
- El **resumen detallado** de caja: línea `ATENCION` arriba y columna `Origen`
  con `SIMULADO` / `REAL` por fila.

### `@@unique([puntoDeVenta, numero, type])`

Impide dos comprobantes con el mismo número en el mismo punto de venta. Bajo
concurrencia, dos emisiones simultáneas pueden calcular el mismo `numero`: la
segunda choca contra este índice, cae al `catch` y queda como `ERROR` con
`numero = null`. Ruidoso y sin duplicar — que es lo que se busca. `numero` es
nullable, así que varios `ERROR` conviven sin problema.

---

## Port / Adapter

```ts
interface ArcaPort {
  solicitarCAE(params: SolicitarCAEParams): Promise<CAEResponse>;
}
```

`getArcaPort()` devuelve `{ adapter, isMock }` según el entorno:

| Condición | Adapter | `isMock` |
|---|---|---|
| `ARCA_CERT_PATH` **y** `ARCA_KEY_PATH` presentes | `arcaSoapAdapter` | `false` |
| Cualquier otro caso (**hoy**) | `arcaFakeAdapter` | `true` |

### `arcaFakeAdapter`

Devuelve un CAE ficticio con prefijo `99`, vencimiento a 10 días y
`resultado: 'A'`. El número sale de `max(numero)` en la base, así que la
numeración es consistente entre reinicios. Loguea cada emisión con `[ARCA FAKE]`.

### `arcaSoapAdapter`

**Sin implementar: tira un error a propósito.** Falta:

1. **WSAA** — armar el Login Ticket Request (XML), firmarlo en CMS con el
   certificado + clave privada, mandarlo a `LoginCms` y cachear el token+sign
   (valen 12 h).
2. **WSFEv1** — `FECAESolicitar` con el token, más `FECompUltimoAutorizado` para
   la numeración.
3. Mapear el `Resultado` (`A` aprobado / `R` rechazado) y las observaciones.

Endpoints según `ARCA_ENV`: `homologacion` (wswhomo) o `produccion`.

---

## Flujo de emisión

`arcaService.emitFacturaC(orderId)`:

```
1. Cargar el Order con su Client
   └── no existe o está CANCELLED → OrderNotInvoiceableError
2. ¿Ya tiene una Invoice ISSUED? → InvoiceAlreadyExistsError
3. Resolver docTipo / docNro:
   └── Client.cuit válido y != '00000000000' → CUIT (80)
   └── si no                                 → Consumidor Final (99), docNro 0
4. Leer max(numero) de las ISSUED de ese punto de venta
5. adapter.solicitarCAE(...)
6. Guardar Invoice:
   └── resultado 'A' → ISSUED con cae, caeVto, numero
   └── resultado 'R' → ERROR con las observaciones
   └── excepción    → ERROR con el mensaje, numero = null
```

`emitFacturaC` **nunca propaga la excepción**: siempre devuelve una `Invoice`,
aunque sea en `ERROR`, con el request y la respuesta crudos en `arcaRequest` /
`arcaResponse` para poder auditar después.

### Fuera de la transacción, siempre

Los dos llamadores emiten **después** del commit de la venta:

```ts
const order = await db.transaction(async (tx) => { /* ... */ });
if (order && shouldEmitInvoice(...)) {
  const invoice = await arcaService.emitFacturaC(order.id);
  return { ...order, invoice };
}
```

Adentro de la transacción, el round-trip a ARCA la mantendría abierta y un
timeout haría rollback de una venta ya cobrada con la mercadería entregada.
Afuera, la venta sobrevive y queda una `Invoice` en `ERROR` visible en el ticket
y en el resumen detallado.

---

## Cuándo se factura

| Origen | Regla |
|---|---|
| **Caja Local** (`posService.createSale`) | **Automático** si algún cobro no es efectivo (tarjeta/QR). Con efectivo puro lo decide el cajero. La decide el servidor con `shouldEmitInvoice()` |
| **Caja Distribuidora / pedidos B2B** (`orderService.createOrder`) | Opt-in explícito: checkbox `emitInvoice` |

En la caja local el flag del cliente **solo se mira si el cobro es 100% efectivo**:
un cliente manipulado no puede saltear el comprobante de una venta con tarjeta.
Detalle en [`feature-pos.md`](feature-pos.md#cuándo-se-emite-comprobante).

> **Inconsistencia conocida:** la caja local está ofuscada (el toggle dice
> "Ticket detallado" y solo aparece con efectivo puro), pero la caja
> distribuidora sigue mostrando **"Emitir Factura C"** con todas las letras.
> Fue una decisión de alcance: la regla nueva se pidió solo para minorista.
> Si la ofuscación tiene que valer para las dos superficies, falta ese cambio.

---

## Configuración

| Variable | Default | Para qué |
|---|---|---|
| `ARCA_ENV` | `homologacion` | `homologacion` \| `produccion` |
| `ARCA_CUIT` | `00000000000` | CUIT del emisor |
| `ARCA_PUNTO_DE_VENTA` | `1` | Punto de venta habilitado |
| `ARCA_CERT_PATH` | — | Certificado X.509 (.pem/.crt) |
| `ARCA_KEY_PATH` | — | Clave privada (.key) |

**Con `ARCA_CERT_PATH` o `ARCA_KEY_PATH` ausente, la facturación corre mockeada.**
Los certificados nunca se commitean: se montan como archivos o secretos.

---

## Estado actual: mockeada

No hay delegación de claves, así que:

- Corre `arcaFakeAdapter`.
- Todos los comprobantes salen con `isMock = true`.
- El ticket impreso avisa `COMPROBANTE SIMULADO — SIN VALIDEZ FISCAL`.
- El resumen detallado arranca con una línea `ATENCION` y marca `Origen` fila por fila.

### Pasar a real

1. Implementar `arcaSoapAdapter` (WSAA + WSFEv1 + firma CMS).
2. Setear `ARCA_CERT_PATH` y `ARCA_KEY_PATH`. Con las dos presentes,
   `getArcaPort()` ya devuelve el adapter real e `isMock` pasa a `false` solo —
   los avisos de "SIMULADO" desaparecen sin tocar código.
3. Verificar `ARCA_CUIT` y `ARCA_PUNTO_DE_VENTA`, y probar contra homologación
   antes de producción.
4. Los comprobantes viejos quedan marcados `isMock = true`. No hay que depurarlos,
   pero **no se declaran**.

---

## Errores

| Error | HTTP | Cuándo |
|---|---|---|
| `OrderNotInvoiceableError` | 400 | El pedido no existe o está `CANCELLED` |
| `InvoiceAlreadyExistsError` | 409 | Ya hay una `Invoice` en `ISSUED` para ese pedido |

Los fallos de ARCA **no** son excepciones: se persisten como `Invoice` en `ERROR`.

---

## Pendiente

- Implementar `arcaSoapAdapter`.
- Pantalla de comprobantes en el backoffice (`arcaService.findAll` / `findById` ya existen).
- **Reintento** de una `Invoice` en `ERROR`. Hoy hay que hacerlo por base.
- Nota de crédito / anulación: hoy cancelar un pedido facturado no toca la `Invoice`.
- Factura A/B para Responsable Inscripto: fuera de alcance.
