# Feature Spec: ArcaModule — Facturación Electrónica (ARCA / ex-AFIP)

## Propósito

Emitir **Factura C** (comprobante tipo 11) para monotributistas ante ARCA (ex-AFIP) usando los web services WSAA (autenticación) y WSFEv1 (factura electrónica). La emisión es **opcional** por venta — el ticket default es no fiscal.

**Alcance de esta iteración:**
- Solo Factura C (monotributista). No Factura A ni B.
- No IVA discriminado.
- Homologation-ready: certs vía env, no se commitean secretos.
- Port/adapter pattern: adapter real para SOAP + adapter fake para tests/dev sin certs.

---

## Modelos que Posee

- `Invoice` (comprobante fiscal)

---

## Dependencias

- **Importa:** Solo `@sede/database`.
- **Exporta:** `ArcaService` (para que `PosModule` y `SalesModule` lo usen opcionalmente).

---

## Conceptos ARCA

### WSAA (Web Service de Autenticación y Autorización)

- **Endpoint homologación:** `https://wsaahomo.afip.gov.ar/ws/services/LoginCms`
- **Endpoint producción:** `https://wsaa.afip.gov.ar/ws/services/LoginCms`
- Requiere certificado `.crt` y clave privada `.key` del contribuyente.
- Devuelve un **Token** y **Sign** con vigencia (~12h).
- Se cachea hasta expiración.

### WSFEv1 (Web Service de Factura Electrónica)

- **Endpoint homologación:** `https://wswhomo.afip.gov.ar/wsfev1/service.asmx`
- **Endpoint producción:** `https://servicios1.afip.gov.ar/wsfev1/service.asmx`
- Operaciones relevantes:
  - `FECAESolicitar` — Solicitar CAE para un comprobante
  - `FECompUltimoAutorizado` — Último número autorizado para un punto de venta + tipo
  - `FEParamGetTiposCbte` — Tipos de comprobante válidos

---

## Configuración (Environment Variables)

```env
# ARCA / AFIP
ARCA_ENV=homologacion           # "homologacion" | "produccion"
ARCA_CUIT=20123456789           # CUIT del contribuyente (monotributista)
ARCA_CERT_PATH=/path/to/cert.crt  # Ruta al certificado
ARCA_KEY_PATH=/path/to/key.key    # Ruta a la clave privada
ARCA_PUNTO_DE_VENTA=1           # Punto de venta (1-5 dígitos)
```

**Regla:** Si `ARCA_CERT_PATH` o `ARCA_KEY_PATH` no están configurados, el módulo arranca en modo **noop** (no emite facturas, loguea warning). Esto permite desarrollo sin certificados.

---

## Schema: Invoice

```prisma
enum InvoiceType {
  FACTURA_C   // Tipo comprobante 11 ante ARCA
}

enum InvoiceStatus {
  PENDING     // Solicitada pero no enviada aún
  ISSUED      // CAE obtenido exitosamente
  ERROR       // Error al solicitar CAE
}

model Invoice {
  id             String        @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  orderId        String        @db.Uuid
  order          Order         @relation(fields: [orderId], references: [id])
  type           InvoiceType   @default(FACTURA_C)
  status         InvoiceStatus @default(PENDING)
  puntoDeVenta   Int
  numero         Int?          // Nro de comprobante asignado por ARCA
  cae            String?       // CAE devuelto por ARCA
  caeVto         DateTime?     // Fecha de vencimiento del CAE
  cuit           String        // CUIT emisor
  importeTotal   Decimal       @db.Decimal(12, 2)
  
  // Auditoría ARCA: request/response crudos
  arcaRequest    String?       @db.Text
  arcaResponse   String?       @db.Text
  arcaErrorMsg   String?       
  
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt

  @@unique([puntoDeVenta, numero, type])
  @@index([orderId])
  @@index([status])
}
```

### Cambios a Order

```prisma
model Order {
  // ... campos existentes
  invoices Invoice[]
}
```

---

## API Endpoints

| Método | Ruta | Auth/Roles | Descripción | DTO | Response |
|--------|------|------------|-------------|-----|----------|
| `POST` | `/api/invoices/emit` | `PROPIETARIO`, `ADMIN`, `CAJERO_LOCAL`, `CAJERO_DISTRIBUIDORA` | Emitir Factura C para un Order | `EmitInvoiceDto` | `Invoice` |
| `GET` | `/api/invoices/:id` | `PROPIETARIO`, `ADMIN` | Detalle de comprobante | — | `Invoice` |
| `GET` | `/api/invoices` | `PROPIETARIO`, `ADMIN` | Listar comprobantes | Query: `?page, ?limit, ?status, ?from, ?to` | `{ data, total }` |

---

## DTOs

### EmitInvoiceDto

```typescript
class EmitInvoiceDto {
  @IsUUID()
  orderId: string;
}
```

---

## Servicios

### ArcaService (Port/Adapter)

```typescript
interface ArcaPort {
  /**
   * Solicita un CAE para Factura C.
   * Retorna el CAE, número de comprobante, y fecha de vencimiento.
   */
  solicitarCAE(params: SolicitarCAEParams): Promise<CAEResponse>;
  
  /**
   * Obtiene el último número de comprobante autorizado.
   */
  ultimoAutorizado(puntoDeVenta: number, tipoComprobante: number): Promise<number>;
}

interface SolicitarCAEParams {
  puntoDeVenta: number;
  tipoComprobante: number; // 11 = Factura C
  concepto: number;        // 1 = Productos
  docTipo: number;         // 99 = Consumidor Final, 80 = CUIT
  docNro: number;          // 0 para Consumidor Final
  importeTotal: number;
  importeNeto: number;     // = importeTotal para monotributo (sin IVA discriminado)
  fechaComprobante: string; // YYYYMMDD
}

interface CAEResponse {
  cae: string;
  caeVto: string;    // YYYYMMDD
  numero: number;
  resultado: 'A' | 'R'; // Aprobado / Rechazado
  observaciones?: string;
}
```

### Adapters

#### `ArcaSoapAdapter` (producción/homologación)

- Construye el XML SOAP para WSAA (login) y WSFEv1 (FECAESolicitar).
- Firma el ticket de requerimiento con el certificado del contribuyente.
- Cachea el token/sign de WSAA hasta expiración.
- Usa `node:https` o librería HTTP para enviar requests SOAP.

#### `ArcaFakeAdapter` (tests/dev sin certs)

- Retorna CAE ficticio y número secuencial.
- Se activa cuando `ARCA_CERT_PATH` no está configurado.
- Permite testear todo el flujo end-to-end sin certificados reales.

### InvoiceService

```typescript
class InvoiceService {
  /**
   * Emite una Factura C para un Order.
   * 1. Obtiene último número autorizado
   * 2. Solicita CAE via ArcaPort
   * 3. Crea registro Invoice con resultado
   */
  emitFacturaC(orderId: string): Promise<Invoice>;
  
  findAll(filters): Promise<PaginatedResult<Invoice>>;
  findById(id: string): Promise<Invoice>;
}
```

---

## Flujo de Emisión de Factura C

```
┌──────────────────────────────────────────────────────────────┐
│  1. Verificar que el Order existe y tiene status válido      │
│  2. Verificar que no existe ya un Invoice ISSUED para él     │
│                                                               │
│  3. Obtener último nro autorizado                            │
│     └── ArcaPort.ultimoAutorizado(puntoDeVenta, 11)          │
│     └── nuevoNumero = ultimoAutorizado + 1                   │
│                                                               │
│  4. Solicitar CAE                                            │
│     └── ArcaPort.solicitarCAE({                              │
│           puntoDeVenta, tipoComprobante: 11,                 │
│           concepto: 1, docTipo: 99, docNro: 0,              │
│           importeTotal, importeNeto: importeTotal,           │
│           fechaComprobante: hoy                              │
│         })                                                    │
│                                                               │
│  5. Crear Invoice                                            │
│     └── status = ISSUED si resultado='A'                     │
│     └── status = ERROR si resultado='R'                      │
│     └── Guardar arcaRequest/arcaResponse para auditoría      │
│                                                               │
│  6. Retornar Invoice                                         │
└──────────────────────────────────────────────────────────────┘
```

---

## Reglas

1. **Solo Factura C:** Tipo comprobante 11. No A (1) ni B (6). No notas de crédito/débito en esta iteración.
2. **Monotributista:** `importeNeto = importeTotal`. Sin discriminación de IVA.
3. **Consumidor Final default:** `docTipo = 99`, `docNro = 0`. Para clientes B2B con CUIT: `docTipo = 80`, `docNro = cuit`.
4. **Idempotencia:** Si ya existe un `Invoice` con status `ISSUED` para ese `orderId`, no se emite otro.
5. **No bloquear la venta:** Si ARCA falla, la venta se registra igual. El `Invoice` queda en status `ERROR` para reintento manual.
6. **Auditoría completa:** Se guarda el XML/JSON de request y response de ARCA para trazabilidad.
7. **Sin secretos en el repo:** Certificados y claves se montan vía env/volumen. `.gitignore` incluye `*.crt`, `*.key`, `*.pem`.

---

## Excepciones

| Excepción | HTTP | Cuándo |
|-----------|------|--------|
| `ArcaNotConfiguredException` | 503 | Intento de emitir factura sin certs configurados |
| `InvoiceAlreadyExistsException` | 409 | Ya existe un Invoice ISSUED para el Order |
| `ArcaRequestFailedException` | 502 | Error de comunicación con ARCA |
| `OrderNotInvoiceableException` | 400 | Order en status no facturable (CANCELLED) |

---

## Swagger

- `@ApiTags('Facturación')`
- Documentar que la emisión es opcional y asíncrona respecto a la venta.
