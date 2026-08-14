# Feature Spec: ReportsModule

## Propósito

Módulo de **solo lectura** para el dueño: qué se vende, cuánto se gana de verdad, quién debe, y qué stock hay parado. No posee modelos ni escribe — queries agregadas (`groupBy` / `$queryRaw`).

Montos siempre en **pesos ARS** (`Decimal`).

## Modelos que Posee

Ninguno. Solo lectura sobre: `Order`, `OrderItem`, `Payment`, `Expense`, `StockMovement`, `Inventory`, `Client`, `Product`, `Category`, `DeliveryRoute`, `AccountTransaction`.

## Dependencias

- **Importa:** Solo `@sede/database`.
- **Exporta:** Nada.

> **Exclusiones:** ventas cuentan solo `Order.status IN [CONFIRMED, DELIVERED]` (los `PENDING` son borradores, no ventas reales; `CANCELLED` tampoco cuenta). Gastos excluyen `Expense.status = CANCELLED`.

---

## Prioridad (qué construir primero)

### Fase 1 — obligatorios (dashboard del dueño)

| Ruta | Pregunta de negocio |
|------|---------------------|
| `GET /api/reports/profit` | ¿Cuánto gané este mes? (ventas − COGS − gastos) |
| `GET /api/reports/sales/summary` | ¿Cuánto facturé / cuántos pedidos / ticket promedio? |
| `GET /api/reports/sales/by-product` | ¿Qué productos mueven la aguja? |
| `GET /api/reports/sales/by-client` | ¿Quiénes son mis mejores clientes? |
| `GET /api/reports/receivables` | ¿Quién me debe y cuánto? (cuenta corriente) |
| `GET /api/reports/expenses/summary` | ¿En qué se me va la plata operativa? |
| `GET /api/reports/stock/valuation` | ¿Cuánto capital tengo en mercadería? |

### Fase 2 — útiles después

| Ruta | Pregunta de negocio |
|------|---------------------|
| `GET /api/reports/sales/by-day` | Gráfico de tendencia diaria |
| `GET /api/reports/sales/by-category` | Bebidas vs hielo vs otros |
| `GET /api/reports/discounts` | ¿Cuánto regalo en precios pisados? |
| `GET /api/reports/drivers` | Desempeño por repartidor |
| `GET /api/reports/stock/slow-movers` | Productos que no se mueven (capital dormido) |

> **Regla:** no tipar ni codear Fase 2 hasta que Fase 1 esté en producción y duela la falta.

Todos los `GET` aceptan `?from` y `?to` (ISO date, default: mes actual), salvo `stock/valuation` (snapshot actual).

---

## API — Fase 1

### Ventas

| Ruta | Response |
|------|----------|
| `/api/reports/sales/summary` | `SalesSummary` |
| `/api/reports/sales/by-product` | Query: `?limit, ?categoryId` → `ProductSalesRow[]` |
| `/api/reports/sales/by-client` | Query: `?limit` → `ClientSalesRow[]` |

```typescript
interface SalesSummary {
  revenue: Decimal;       // sum Order.total (solo CONFIRMED/DELIVERED)
  orderCount: number;
  avgTicket: Decimal;     // revenue / orderCount (0 si no hay pedidos)
}

interface ProductSalesRow {
  productId: string;
  productName: string;
  sku: string;
  units: number;
  revenue: Decimal;
  margin: Decimal;        // sum(subtotal - unitCost×quantity)
}

interface ClientSalesRow {
  clientId: string;
  clientName: string;
  orderCount: number;
  revenue: Decimal;
  margin: Decimal;
  balance: Decimal;       // deuda actual (último AccountTransaction.balance)
}
```

### Ganancia Real (P&L)

| Ruta | Response |
|------|----------|
| `/api/reports/profit` | `ProfitReport` |
| `/api/reports/expenses/summary` | `ExpenseSummaryRow[]` |

```typescript
interface ProfitReport {
  revenue: Decimal;        // sum(OrderItem.subtotal)
  cogs: Decimal;           // sum(OrderItem.unitCost × quantity)
  grossProfit: Decimal;    // revenue - cogs
  grossMarginPct: number;  // grossProfit / revenue (0 si revenue=0)
  expenses: Decimal;       // sum Expense.amount ACTIVE
  expensesByCategory: ExpenseSummaryRow[];
  netProfit: Decimal;      // grossProfit - expenses
}

interface ExpenseSummaryRow {
  category: ExpenseCategory;
  total: Decimal;
  count: number;
}
```

### Cuentas por cobrar

| Ruta | Response |
|------|----------|
| `/api/reports/receivables` | `ReceivablesReport` |

```typescript
interface ReceivablesReport {
  totalDebt: Decimal;      // sum balances > 0
  clients: {
    clientId: string;
    clientName: string;
    balance: Decimal;      // deuda actual
  }[];
}
```

Solo clientes con `balance > 0`. Ordenados por deuda desc.

### Stock

| Ruta | Response |
|------|----------|
| `/api/reports/stock/valuation` | `StockValuationReport` |

```typescript
interface StockValuationRow {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  avgCost: Decimal;
  value: Decimal;          // quantity × avgCost
}

interface StockValuationReport {
  items: StockValuationRow[];
  total: Decimal;
}
```

---

## API — Fase 2 (spec mínima; tipar al implementar)

| Ruta | Notas |
|------|-------|
| `/api/reports/sales/by-day` | `{ date, revenue, orders, margin }[]` |
| `/api/reports/sales/by-category` | por `Category` |
| `/api/reports/discounts` | ítems con `unitPrice < listPrice` |
| `/api/reports/drivers` | rutas COMPLETED + revenue entregado |
| `/api/reports/stock/slow-movers` | productos sin ventas en el rango |

---

## Implementación

### ReportsService (Fase 1)

```typescript
class ReportsService {
  salesSummary(range: DateRange): Promise<SalesSummary>;
  salesByProduct(range: DateRange, opts: { limit?: number; categoryId?: string }): Promise<ProductSalesRow[]>;
  salesByClient(range: DateRange, limit?: number): Promise<ClientSalesRow[]>;
  profit(range: DateRange): Promise<ProfitReport>;
  expensesSummary(range: DateRange): Promise<ExpenseSummaryRow[]>;
  receivables(): Promise<ReceivablesReport>;
  stockValuation(): Promise<StockValuationReport>;
}
```

### Notas

- Preferir `groupBy` / `aggregate`. Joins pesados → `$queryRaw`.
- Margen desde snapshots: `subtotal - unitCost × quantity`. Nunca precios/costos actuales.
- Sin caché. <!-- ponytail: si algún reporte tarda >1s con años de datos, materializar vista diaria -->
- Sin Excel/PDF por ahora.

---

## Swagger/OpenAPI

- `@ApiTags('Reportes')`
- `@ApiQuery()` para `from`/`to` con defaults documentados
