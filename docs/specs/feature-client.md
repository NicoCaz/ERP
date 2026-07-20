# Feature Spec: ClientModule

## Propósito

Administra los clientes B2B (distribuidora) y su cuenta corriente. Es el **único módulo autorizado** a crear registros en `AccountTransaction`. Expone el `LedgerService` que `SalesModule` consume vía inyección de dependencias para impactar deuda al crear pedidos.

## Modelos que Posee

- `Client`
- `ClientSpecialPrice`
- `AccountTransaction`

## Dependencias

- **Importa:** Ningún módulo de dominio. Solo `@sede/database`.
- **Exporta:** `LedgerService` (consumido por `SalesModule`).

---

## API Endpoints

### Clientes

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/clients` | Listar clientes (paginado, búsqueda) | Query: `?page, ?limit, ?search, ?active` | `{ data: Client[], total, page, limit }` |
| `GET` | `/api/clients/:id` | Detalle del cliente con saldo actual | — | `Client & { balance }` |
| `POST` | `/api/clients` | Crear cliente | `CreateClientDto` | `Client` |
| `PATCH` | `/api/clients/:id` | Actualizar cliente | `UpdateClientDto` | `Client` |
| `DELETE` | `/api/clients/:id` | Soft delete (`isActive=false`) | — | `204 No Content` |

### Precios Especiales

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/clients/:id/special-prices` | Listar precios especiales del cliente | — | `ClientSpecialPrice[]` |
| `PUT` | `/api/clients/:id/special-prices` | Crear o actualizar precio especial | `SetSpecialPriceDto` | `ClientSpecialPrice` |
| `DELETE` | `/api/clients/:id/special-prices/:productId` | Quitar precio especial | — | `204 No Content` |

### Cuenta Corriente (Ledger)

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/clients/:id/account` | Saldo actual y resumen | — | `{ balance, creditLimit, unlimitedCredit, creditAvailable }` |
| `GET` | `/api/clients/:id/account/transactions` | Historial de transacciones (paginado) | Query: `?page, ?limit, ?from, ?to, ?type` | `{ data: AccountTransaction[], total }` |
| `POST` | `/api/clients/:id/account/payment` | Registrar pago del cliente | `RegisterPaymentDto` | `AccountTransaction` |
| `POST` | `/api/clients/:id/account/credit-note` | Registrar nota de crédito | `RegisterCreditNoteDto` | `AccountTransaction` |
| `POST` | `/api/clients/:id/account/adjustment` | Ajuste manual de saldo | `RegisterAdjustmentDto` | `AccountTransaction` |

> `creditAvailable = unlimitedCredit ? null : creditLimit − balance` (`null` = ilimitado). Con `creditLimit = 0` y `unlimitedCredit = false`, `creditAvailable = 0` (sin crédito).

---

## DTOs

### CreateClientDto

```typescript
class CreateClientDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  businessName?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{2}-\d{8}-\d{1}$/, { message: 'CUIT debe tener formato XX-XXXXXXXX-X' })
  cuit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsUUID()
  priceTierId: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  creditLimit?: number; // default 0 = SIN crédito (paga al contado). > 0 = tope en ARS

  @IsOptional()
  @IsBoolean()
  unlimitedCredit?: boolean; // default false. true = crédito ilimitado (ignora creditLimit)
}
```

### UpdateClientDto

```typescript
class UpdateClientDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  businessName?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{2}-\d{8}-\d{1}$/)
  cuit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsUUID()
  priceTierId?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  creditLimit?: number;

  @IsOptional()
  @IsBoolean()
  unlimitedCredit?: boolean;
}
```

### SetSpecialPriceDto

```typescript
class SetSpecialPriceDto {
  @IsUUID()
  productId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price: number;
}
```

### RegisterPaymentDto

```typescript
class RegisterPaymentDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
```

### RegisterCreditNoteDto

```typescript
class RegisterCreditNoteDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
```

### RegisterAdjustmentDto

```typescript
class RegisterAdjustmentDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @NotEquals(0)
  amount: number; // Positivo = a favor del negocio (deuda), negativo = a favor del cliente

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  description: string; // Obligatorio justificar un ajuste manual
}
```

---

## Servicios

### ClientService

```typescript
class ClientService {
  findAll(filters: ClientFilterParams): Promise<PaginatedResult<Client>>;
  findById(id: string): Promise<Client & { balance: Decimal }>;
  create(dto: CreateClientDto): Promise<Client>;
  update(id: string, dto: UpdateClientDto): Promise<Client>;
  softDelete(id: string): Promise<void>;

  // ─── Precios especiales ───
  getSpecialPrices(clientId: string): Promise<ClientSpecialPrice[]>;
  setSpecialPrice(clientId: string, dto: SetSpecialPriceDto): Promise<ClientSpecialPrice>;
  removeSpecialPrice(clientId: string, productId: string): Promise<void>;
}
```

> SalesModule resuelve precios especiales / tier dentro de su propia transacción. Client no exporta helpers de precio.

### LedgerService (EXPORTADO)

> **Este servicio es el corazón del módulo.** Es el único que puede escribir en `AccountTransaction`.
> Todos sus métodos de escritura aceptan un `tx: PrismaTransaction` como primer parámetro para participar en transacciones distribuidas.

```typescript
class LedgerService {
  /**
   * Carga una deuda al cliente (al crear un pedido a cuenta corriente).
   * Calcula el running balance sumando al balance anterior.
   * Verifica el creditLimit antes de crear la transacción.
   * @throws CreditLimitExceededException si la deuda resultante supera el límite
   */
  charge(
    tx: PrismaTransaction,
    clientId: string,
    amount: Decimal,
    orderId: string,
  ): Promise<AccountTransaction>;

  /**
   * Registra un pago del cliente (reduce la deuda).
   * Calcula el running balance restando al balance anterior.
   * Permite que el balance sea menor a 0 (saldo a favor) únicamente si el cliente
   * tiene cuenta corriente habilitada (creditLimit > 0 o unlimitedCredit = true).
   * @throws ClientHasNoCreditException si el balance resultante es negativo y el cliente no tiene crédito habilitado
   */
  payment(
    tx: PrismaTransaction,
    clientId: string,
    amount: Decimal,
    description?: string,
  ): Promise<AccountTransaction>;

  /**
   * Registra una nota de crédito (reduce la deuda, similar a un pago).
   * Usado al cancelar un pedido que ya impactó la cuenta corriente.
   */
  creditNote(
    tx: PrismaTransaction,
    clientId: string,
    amount: Decimal,
    orderId: string,
    description?: string,
  ): Promise<AccountTransaction>;

  /**
   * Ajuste manual de saldo. Requiere descripción obligatoria.
   * amount > 0 incrementa deuda, amount < 0 reduce deuda.
   */
  adjustment(
    tx: PrismaTransaction,
    clientId: string,
    amount: Decimal,
    description: string,
  ): Promise<AccountTransaction>;

  /**
   * Obtiene el saldo actual del cliente.
   * Lee el `balance` de la `AccountTransaction` con mayor `seq` (orden monotónico, no `createdAt`).
   * Si no hay transacciones, el saldo es 0.
   */
  getBalance(clientId: string): Promise<Decimal>;

  /**
   * Verifica si el cliente tiene crédito disponible para un monto dado.
   * unlimitedCredit=true → siempre true. Si no, true si (deuda + amount) <= creditLimit.
   * creditLimit=0 (default) = sin crédito → cualquier cargo a cuenta corriente es false.
   */
  checkCreditLimit(clientId: string, amount: Decimal): Promise<boolean>;

  /**
   * Historial de transacciones del cliente con paginación.
   */
  getTransactions(
    clientId: string,
    filters: TransactionFilterParams,
  ): Promise<PaginatedResult<AccountTransaction>>;
}
```

---

## Running Balance — Patrón de Implementación

El campo `AccountTransaction.balance` almacena el saldo acumulado **después** de cada transacción. Esto permite:

- **Lectura O(1):** El saldo actual es el `balance` del registro con mayor `seq` (secuencia monotónica, no `createdAt` que puede empatar).
- **Historial con contexto:** Cada transacción muestra "después de esto, el cliente debía $X".

### Pseudocódigo

```typescript
async charge(tx, clientId, amount, orderId) {
  // 0. Lock del cliente: serializa todas las escrituras al ledger de este clientId
  //    (dos cargos concurrentes no pueden leer el mismo balance y pisarse)
  await tx.$queryRaw`
    SELECT id FROM "Client" WHERE id = ${clientId}::uuid FOR UPDATE
  `;

  // 1. Obtener el saldo actual (balance del registro con mayor seq)
  const lastTransaction = await tx.accountTransaction.findFirst({
    where: { clientId },
    orderBy: { seq: 'desc' },
  });

  const currentBalance = lastTransaction?.balance ?? new Decimal(0);
  const newBalance = currentBalance.add(amount);

  // 2. Verificar límite de crédito
  //    unlimitedCredit=true → sin tope. Si no, la deuda resultante no puede superar
  //    creditLimit (creditLimit=0 = sin crédito → cualquier cargo a cuenta corriente falla).
  const client = await tx.client.findUniqueOrThrow({ where: { id: clientId } });
  if (!client.unlimitedCredit && newBalance.gt(client.creditLimit)) {
    throw new CreditLimitExceededException(clientId, client.creditLimit, newBalance);
  }

  // 3. Crear la transacción con el nuevo balance
  return tx.accountTransaction.create({
    data: {
      clientId,
      type: 'CHARGE',
      amount,
      balance: newBalance,
      description: `Cargo por pedido`,
      orderId,
    },
  });
}
```

> **Concurrencia (obligatorio):** Toda escritura al ledger (`charge`, `payment`, `creditNote`, `adjustment`) empieza con `SELECT … FROM "Client" … FOR UPDATE` dentro del mismo `tx`. Eso espera a que termine otra transacción del mismo cliente antes de leer el running balance. No usar Serializable a ciegas ni advisory locks aparte — `FOR UPDATE` en `Client` alcanza.

---

## Reglas de Negocio

1. **CUIT único:** Si se proporciona, no puede repetirse entre clientes → `DuplicateCuitException` (HTTP 409).
2. **Límite de crédito:** Por defecto el cliente **no tiene crédito**: `creditLimit = 0` + `unlimitedCredit = false` → cualquier cargo a cuenta corriente falla (paga al contado). Para habilitar crédito: poner `creditLimit > 0` (tope) o `unlimitedCredit = true` (sin tope) vía `PATCH /clients/:id`. Con tope, `LedgerService.charge()` verifica que la deuda resultante no lo supere → `CreditLimitExceededException` (HTTP 409).
3. **Saldo a favor condicional:** El balance del cliente puede quedar en negativo (saldo a favor) mediante un pago únicamente si el cliente tiene cuenta corriente habilitada (`creditLimit > 0` o `unlimitedCredit = true`). Si no tiene cuenta corriente habilitada, registrar un pago que resulte en un balance negativo lanzará `ClientHasNoCreditException` (HTTP 400).
4. **Cliente con deuda no se borra:** Un cliente con `balance > 0` no puede ser dado de baja → `ClientHasDebtException` (HTTP 409).
5. **Ajuste requiere justificación:** El campo `description` es obligatorio en `RegisterAdjustmentDto`.
6. **Precio especial upsert:** `setSpecialPrice` hace upsert — si ya existe para ese cliente+producto, lo actualiza.
7. **Serialización del ledger:** Toda escritura (`charge` / `payment` / `creditNote` / `adjustment`) hace `SELECT … FOR UPDATE` sobre la fila `Client` antes de leer/escribir el running balance. Sin eso, cargos concurrentes pueden pisar el saldo.

---

## Excepciones Personalizadas

| Excepción | Código HTTP | Cuándo se lanza |
|-----------|------------|-----------------|
| `ClientNotFoundException` | 404 | Cliente no encontrado |
| `DuplicateCuitException` | 409 | CUIT ya registrado por otro cliente |
| `CreditLimitExceededException` | 409 | Cargo supera límite de crédito. Incluye: `clientId`, `creditLimit`, `resultingDebt` |
| `ClientHasNoCreditException` | 400 | El pago resulta en saldo a favor (balance < 0) pero el cliente no tiene cuenta corriente habilitada |
| `ClientHasDebtException` | 409 | Intento de soft delete con saldo pendiente |

---

## Swagger/OpenAPI

- `@ApiTags('Clientes')` en `ClientController`
- `@ApiTags('Cuenta Corriente')` en los endpoints de `/account`
- Documentar el cálculo del running balance en las descripciones
- Incluir ejemplos de respuesta con `@ApiResponse()`
