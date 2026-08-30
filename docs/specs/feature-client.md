# Feature Spec: Clientes y Cuenta Corriente

## Propósito

Administra los clientes B2B (distribuidora) y su cuenta corriente. Es el **único módulo autorizado** a crear registros en `AccountTransaction`. Expone el `LedgerService` que `SalesModule` consume vía inyección de dependencias para impactar deuda al crear pedidos.

No hay límite de crédito ni precio especial por cliente: la cuenta corriente solo registra deuda/saldo, sin tope ni bloqueo automático.

## Implementación

| Qué | Dónde |
|---|---|
| ABM de clientes | `src/lib/server/clients.ts` (`clientService`) |
| Ledger de cuenta corriente | `src/lib/server/ledger.ts` (`ledgerService`) |
| Pantallas | `src/routes/(app)/clientes/` |
| Buscador de la caja distribuidora | `src/routes/caja/api/clients/+server.ts` |

## Modelos que Posee

- `Client`
- `AccountTransaction`

## Dependencias

- **Importa:** `BusinessError` de `catalog.ts`, y `db`.
- **Lo consumen:** `orders.ts` (llama a `ledgerService.charge` dentro de su transacción).
- `ledger.ts` es el **único** que escribe `AccountTransaction`.

## Acceso

Todo el ABM y la cuenta corriente viven en el backoffice, por `load` + form
actions. **No hay endpoints REST de clientes en el backoffice.**

| Pantalla | Ruta | Qué hace |
|---|---|---|
| Listado | `/clientes` | Búsqueda, saldo y estado |
| Alta | `/clientes/nuevo` | Datos + lista de precios |
| Detalle | `/clientes/[id]` | Edición, saldo, historial y **Registrar Pago** |

Único endpoint HTTP:

| Método | Ruta | Para qué |
|---|---|---|
| `GET` | `/caja/api/clients?q=` | Buscador de cliente de la caja distribuidora |

> Los cargos a cuenta corriente **no** tienen pantalla propia: los genera
> `orderService.createOrder` cuando el pago es `ACCOUNT`.

## Entradas

Objetos planos tipados contra el schema de Drizzle, armados desde el `FormData`.

```ts
// Cliente
{
  name: string;              // obligatorio (razón social)
  businessName?: string;     // nombre de fantasía
  cuit?: string;             // único si viene
  phone?: string;
  email?: string;
  address?: string;
  ivaCondition?: 'CONSUMIDOR_FINAL' | 'MONOTRIBUTO' | 'RESPONSABLE_INSCRIPTO' | 'EXENTO';
  priceTierId: string;       // obligatorio
  isActive?: boolean;
}

// Registrar pago
clientService.registerPayment(id, amount /* > 0 */, description?)
```

> `creditNote` y `adjustment` existen en `ledgerService` pero **no tienen
> pantalla**: hoy solo se pueden usar desde código.

## clientService

```ts
findAll(filters)        // { search, active, page, limit } — agrega `balance` por cliente
findById(id)            // + balance + historial
create(data)
update(id, data)
softDelete(id)          // isActive = false; falla si hay deuda
registerPayment(id, amount, description?)   // abre su propia transacción
```

## ledgerService

**Es el corazón del módulo y el único que escribe `AccountTransaction`.**
Los cuatro métodos de escritura reciben el `tx` como **primer parámetro** para
poder participar de la transacción de quien los llame.

```ts
charge(tx, clientId, amount, orderId?)                  // +amount, sube la deuda
payment(tx, clientId, amount, description?)             // guarda -amount
creditNote(tx, clientId, amount, orderId?, description?) // guarda -amount
adjustment(tx, clientId, amount, description)           // guarda el signo que le pasen

getBalance(clientId): Promise<number>                   // fuera de transacción
getTransactions(clientId, filters)
```

**No hay límite de crédito:** ningún método verifica un tope antes de escribir.
El balance puede quedar positivo (el cliente debe) o negativo (saldo a favor).

## Running Balance

`AccountTransaction.balance` guarda el saldo acumulado **después** del asiento:

- **Lectura O(1):** el saldo actual es el `balance` de la fila con mayor `seq`
  (secuencia monotónica — **no** `createdAt`, que puede empatar).
- **Historial con contexto:** cada fila dice "después de esto, debía $X".

### El signo de `amount`

| `type` | Signo guardado |
|---|---|
| `CHARGE` | positivo |
| `PAYMENT` | **negativo** |
| `CREDIT_NOTE` | **negativo** |
| `ADJUSTMENT` | el que reciba |

Los métodos reciben siempre un `amount` positivo y le ponen el signo adentro:
`ledgerService.payment(tx, id, 500)` guarda `amount = -500`. Sumar `amount` de un
período da la variación neta, pero **mostrarlo crudo en pantalla muestra pagos en
negativo** — usar `Math.abs()` para desplegar.

### Serialización (obligatoria)

```ts
async function lockClient(tx, clientId) {
  await tx.execute(sql`SELECT id FROM "Client" WHERE id = ${clientId} FOR UPDATE`);
  const client = await tx.query.clients.findFirst({ where: eq(schema.clients.id, clientId) });
  if (!client) throw ClientNotFoundError();
  return client;
}
```

Los cuatro métodos de escritura arrancan con `lockClient`. Sin eso, dos cargos
concurrentes del mismo cliente leen el mismo balance anterior y el segundo pisa
al primero: la deuda queda mal. `FOR UPDATE` sobre `Client` alcanza — no hace
falta Serializable ni advisory locks.

## Reglas de Negocio

1. **CUIT único** si viene → `DuplicateCuitError` (409). El cliente **Consumidor Final** del seed ocupa `00000000000`.
2. **Sin límite de crédito.** Ningún método verifica un tope. El balance puede quedar positivo o negativo sin restricción.
3. **Cliente con deuda no se da de baja.** `balance > 0` → `ClientHasDebtError` (409). Con saldo a favor (negativo) sí se puede.
4. **Ajuste con justificación:** `adjustment` exige `description`.
5. **Serialización del ledger:** toda escritura hace `SELECT … FOR UPDATE` sobre `Client` antes de leer el running balance.
6. **El saldo no se edita a mano:** se registra el movimiento que lo explica. No hay UPDATE sobre `balance`.
7. **`priceTierId` es obligatorio** en el alta: define con qué lista compra el cliente.

## Errores

| Error | HTTP | Cuándo |
|-----------|------------|-----------------|
| `ClientNotFoundError` | 404 | Cliente inexistente (lo lanza `ledger.ts`) |
| `DuplicateCuitError` | 409 | CUIT ya usado por otro cliente |
| `ClientHasDebtError` | 409 | Baja de un cliente con saldo pendiente |
