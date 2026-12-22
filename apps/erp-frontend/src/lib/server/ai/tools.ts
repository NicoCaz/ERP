import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { reportsService } from '$lib/server/reports';
import { inventoryService } from '$lib/server/inventory';
import { estimateCost } from '$lib/estimated-cost';
import { productSearchText, searchByText } from '$lib/product-search';
import { argentineDayRangeUtc, todayInArgentina } from '$lib/pos-invoicing';
import { expenseCivilDay, validateToolArgs } from '$lib/ai-guards';
import { round2 } from '$lib/utils';
import type { ToolDefinition } from './llm';

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_daily_sales',
      description:
        'Obtiene el resumen de ventas y cobranzas del día de hoy (o de una fecha específica en formato YYYY-MM-DD). Incluye total facturado, cantidad de pedidos y cobranzas por medio de pago (efectivo, tarjeta, QR, etc.).',
      parameters: {
        type: 'object',
        properties: {
          date: {
            type: 'string',
            description: 'Fecha en formato YYYY-MM-DD (ej: 2026-09-03). Si no se especifica, usa el día de hoy.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_sales_period_report',
      description:
        'Obtiene un reporte financiero detallado de ventas para un período de fechas: facturación total, costo de mercadería, ganancia bruta, porcentaje de margen, ticket promedio y los productos más vendidos.',
      parameters: {
        type: 'object',
        properties: {
          from: {
            type: 'string',
            description: 'Fecha de inicio en formato YYYY-MM-DD (ej: 2026-09-01).',
          },
          to: {
            type: 'string',
            description: 'Fecha de fin en formato YYYY-MM-DD (ej: 2026-09-03).',
          },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_stock_status',
      description:
        'Consulta el estado del inventario de productos. Permite ver productos con stock bajo o crítico, productos sin stock, o buscar el stock de productos específicos.',
      parameters: {
        type: 'object',
        properties: {
          search: {
            type: 'string',
            description: 'Nombre o parte del nombre del producto a buscar (opcional).',
          },
          lowStockOnly: {
            type: 'boolean',
            description: 'Si es true, solo devuelve productos con stock bajo o en cero.',
          },
          limit: {
            type: 'number',
            description: 'Cantidad máxima de productos a devolver (por defecto 20).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_product_price_and_details',
      description:
        'Busca la ficha detallada de uno o varios productos por nombre o código de barras: precios de venta (minorista/mayorista), costo de compra, stock disponible, categoría y ofertas activas.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Nombre, código de barras o SKU del producto a consultar.',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_client_debtors',
      description:
        'Consulta las cuentas corrientes de los clientes B2B: lista los clientes con mayor deuda (saldo fiado pendiente de cobro) o el saldo y estado de un cliente específico.',
      parameters: {
        type: 'object',
        properties: {
          clientName: {
            type: 'string',
            description: 'Nombre o razón social del cliente a buscar (opcional).',
          },
          limit: {
            type: 'number',
            description: 'Cantidad máxima de deudores a listar (por defecto 15).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_recent_orders',
      description:
        'Consulta las órdenes y pedidos recientes del ERP: cliente, monto total, estado (PENDING, CONFIRMED, DELIVERED, CANCELLED) y canal de venta.',
      parameters: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'],
            description: 'Filtrar por estado del pedido (opcional).',
          },
          limit: {
            type: 'number',
            description: 'Cantidad máxima de pedidos a listar (por defecto 10).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_expenses_summary',
      description:
        'Obtiene un resumen de los gastos operativos y pagos a empleados registrados en un período.',
      parameters: {
        type: 'object',
        properties: {
          from: {
            type: 'string',
            description: 'Fecha de inicio YYYY-MM-DD (opcional, por defecto inicio del mes actual).',
          },
          to: {
            type: 'string',
            description: 'Fecha de fin YYYY-MM-DD (opcional, por defecto hoy).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_business_overview',
      description:
        'Devuelve un panorama global de los KPIs del negocio: cantidad de clientes activos, catálogo total de productos, ventas del día vs ayer y valor total del stock inventariado.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
];

/** Active catalogue with what the product tools need. */
const loadProducts = () =>
  db.query.products.findMany({
    where: eq(schema.products.isActive, true),
    with: {
      category: { columns: { name: true } },
      prices: { with: { priceTier: { columns: { name: true, isDefault: true } } } },
      inventory: true,
    },
    orderBy: (p, { asc }) => asc(p.name),
  });

/** Real average cost, else the estimate from the sale prices (flagged so the model says so). */
function productCost(avgCost: unknown, prices: Parameters<typeof estimateCost>[0]) {
  const real = Number(avgCost ?? 0);
  const unitCost = real > 0 ? real : (estimateCost(prices) ?? 0);
  return { unitCost, costEstimated: !(real > 0) && unitCost > 0 };
}

export async function executeTool(name: string, rawArgs: unknown): Promise<any> {
  const validated = validateToolArgs(name, rawArgs);
  if (!validated.ok) throw new Error('Parámetros inválidos');
  const args = validated.args;

  switch (name) {
    case 'get_daily_sales': {
      // Days are Argentine calendar days (UTC−3), not UTC ones.
      const dateStr: string = args.date ?? todayInArgentina();
      const day = argentineDayRangeUtc(dateStr);

      const orders = await db.query.orders.findMany({
        where: and(
          inArray(schema.orders.status, ['CONFIRMED', 'DELIVERED']),
          gte(schema.orders.createdAt, day.from),
          lt(schema.orders.createdAt, day.to)
        ),
        with: {
          payments: true,
          client: { columns: { name: true } },
        },
      });

      const totalSales = orders.reduce((sum, o) => sum + Number(o.total || 0), 0);
      const ordersCount = orders.length;

      const paymentsMap: Record<string, number> = {};
      let totalCollected = 0;

      for (const o of orders) {
        for (const p of o.payments) {
          const m = p.method;
          const amt = Number(p.amount || 0);
          paymentsMap[m] = (paymentsMap[m] || 0) + amt;
          totalCollected += amt;
        }
      }

      return {
        date: dateStr,
        totalSales: round2(totalSales),
        ordersCount,
        totalCollected: round2(totalCollected),
        byPaymentMethod: Object.entries(paymentsMap).map(([method, total]) => ({
          method,
          total: round2(total),
        })),
        recentOrders: orders.slice(0, 5).map((o) => ({
          id: o.id.slice(0, 8),
          client: o.client?.name ?? 'Consumidor Final',
          total: Number(o.total),
          status: o.status,
        })),
      };
    }

    case 'get_sales_period_report': {
      const { from, to } = args as { from: string; to: string };
      const summary = await reportsService.getSalesSummary(from, to);
      return {
        period: { from, to },
        totalRevenue: Number(summary.totalRevenue),
        totalCost: Number(summary.totalCost),
        grossProfit: Number(summary.grossProfit),
        marginPercent: `${summary.marginPercent}%`,
        estimatedCost: summary.estimatedCost,
        uncostedRevenue: summary.uncostedRevenue,
        averageTicket: Number(summary.averageTicket),
        salesCount: summary.salesCount,
        byPaymentMethod: summary.byPaymentMethod,
        topProducts: summary.topProducts.slice(0, 8).map((p) => ({
          name: p.name,
          unitsSold: p.unitsSold,
          revenue: Number(p.revenue),
          margin: `${p.margin}%`,
        })),
      };
    }

    case 'get_stock_status': {
      const limit = Math.min(Math.max(1, args.limit || 20), 50);
      const lowStockOnly = !!args.lowStockOnly;
      const products = (await loadProducts()).filter((p) => p.isStockManaged);
      const { matches, unknown } = args.search
        ? searchByText(products, args.search, productSearchText)
        : { matches: products, unknown: [] };

      // Products never counted are not "out of stock": the shop is still loading its inventory.
      const counted = matches
        .filter((p) => p.inventory)
        .filter((p) => !lowStockOnly || p.inventory!.quantity <= Math.max(p.minStock ?? 0, 0));
      if (!args.search) counted.sort((a, b) => a.inventory!.quantity - b.inventory!.quantity);
      const uncounted = matches.filter((p) => !p.inventory);

      return {
        totalFound: counted.length,
        items: counted.slice(0, limit).map((p) => ({
          name: p.name,
          sku: p.sku,
          category: p.category?.name ?? 'Sin categoría',
          currentStock: p.inventory!.quantity,
          minStock: p.minStock ?? 0,
          ...productCost(p.inventory!.avgCost, p.prices),
          isLowStock: p.inventory!.quantity <= (p.minStock ?? 0),
          isZeroStock: p.inventory!.quantity <= 0,
        })),
        stockNeverLoadedCount: uncounted.length,
        stockNeverLoaded: args.search ? uncounted.slice(0, limit).map((p) => p.name) : [],
        wordsNotFound: unknown,
      };
    }

    case 'get_product_price_and_details': {
      const query = args.query.trim();
      const all = await loadProducts();
      const code = query.toLowerCase();
      const byCode = all.filter((p) => p.sku?.toLowerCase() === code || p.barcode === query);
      const { matches, unknown } = byCode.length
        ? { matches: byCode, unknown: [] }
        : searchByText(all, query, productSearchText);
      const products = matches.slice(0, 25);

      // Mapear productos con formato claro y detección de precios válidos
      const mapped = products.map((p) => {
        const prices = (p.prices || []).map((pr: any) => {
          const num = Number(pr.price);
          const formatted = num % 1 === 0
            ? `$${num.toLocaleString('es-AR')}`
            : `$${num.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`;
          return {
            tier: pr.priceTier?.name ?? 'Precio',
            price: num,
            formatted,
            spokenPrice: `${num.toLocaleString('es-AR')} pesos`,
            isDefault: pr.priceTier?.isDefault ?? false,
          };
        });

        const defaultPriceObj = prices.find((pr: any) => pr.isDefault) ?? prices[0];
        const currentStock = p.inventory?.quantity ?? 0;
        const { unitCost: unitCostNum, costEstimated } = productCost(p.inventory?.avgCost, p.prices);
        const hasValidPrice = prices.some((pr: any) => pr.price > 0);

        return {
          name: p.name,
          sku: p.sku,
          barcode: p.barcode,
          category: p.category?.name ?? 'Sin categoría',
          hasValidPrice,
          defaultPrice: defaultPriceObj?.price ?? 0,
          defaultPriceFormatted: defaultPriceObj?.formatted ?? '$0',
          allPrices: prices,
          stock: currentStock,
          stockNeverLoaded: p.isStockManaged && !p.inventory,
          minStock: p.minStock ?? 0,
          unitCost: unitCostNum,
          costEstimated,
          unitCostFormatted: `$${unitCostNum.toLocaleString('es-AR')}`,
        };
      });

      // Ordenar: primero los que TIENEN precios configurados (> 0),
      // luego los que tienen stock (> 0), luego alfabéticamente
      mapped.sort(
        (a, b) =>
          Number(b.hasValidPrice) - Number(a.hasValidPrice) ||
          Number(b.stock > 0) - Number(a.stock > 0) ||
          a.name.localeCompare(b.name)
      );

      return {
        query,
        count: matches.length,
        products: mapped,
        wordsNotFound: unknown,
      };
    }

    case 'get_client_debtors': {
      const limit = Math.min(Math.max(1, args.limit || 15), 50);
      const clientName = (args.clientName || '').trim();

      // Latest balance per client over ALL clients (a cap before sorting hid the real top debtors).
      // No phone: the model only needs name and balance.
      const tx = schema.accountTransactions;
      const latest = db
        .selectDistinctOn([tx.clientId], { clientId: tx.clientId, balance: tx.balance })
        .from(tx)
        .orderBy(tx.clientId, desc(tx.seq))
        .as('latest');
      const balance = sql<string>`coalesce(${latest.balance}, 0)`;
      const rows = await db
        .select({ id: schema.clients.id, name: schema.clients.name, balance })
        .from(schema.clients)
        .leftJoin(latest, eq(latest.clientId, schema.clients.id))
        .orderBy(desc(balance), schema.clients.name);

      const { matches, unknown } = clientName ? searchByText(rows, clientName, (c) => c.name) : { matches: rows, unknown: [] };
      const withBalances = matches.map((c) => ({ id: c.id, name: c.name, currentBalance: Number(c.balance) }));

      const debtors = withBalances.filter((c) => c.currentBalance > 0);

      return {
        totalDebtorsCount: debtors.length,
        totalDebtSum: round2(debtors.reduce((acc, c) => acc + c.currentBalance, 0)),
        clients: (clientName ? withBalances : debtors).slice(0, limit),
        wordsNotFound: unknown,
      };
    }

    case 'get_recent_orders': {
      const limit = Math.min(Math.max(1, args.limit || 10), 30);
      const statusFilter = args.status;

      const orders = await db.query.orders.findMany({
        where: statusFilter ? eq(schema.orders.status, statusFilter) : undefined,
        orderBy: desc(schema.orders.createdAt),
        with: {
          client: { columns: { name: true } },
          items: { columns: { quantity: true, unitPrice: true } },
        },
        limit,
      });

      return {
        orders: orders.map((o) => ({
          id: o.id.slice(0, 8),
          client: o.client?.name ?? 'Consumidor Final',
          status: o.status,
          channel: o.channel,
          total: Number(o.total),
          itemsCount: o.items.length,
          createdAt: o.createdAt.toISOString().slice(0, 16).replace('T', ' '),
        })),
      };
    }

    case 'get_expenses_summary': {
      const today = todayInArgentina();
      const from: string = args.from ?? `${today.slice(0, 8)}01`;
      const to: string = args.to ?? today;

      // Legacy civil rows sit at UTC midnight: shifted to UTC noon so they land on their own
      // Argentine day; real timestamps keep exact UTC−3 boundaries (same rule as expenseCivilDay).
      const d = schema.expenses.date;
      const civilInstant = sql`(case when ${d} = date_trunc('day', ${d}) then ${d} + interval '12 hours' else ${d} end)`;
      const expenses = await db.query.expenses.findMany({
        where: and(
          eq(schema.expenses.status, 'ACTIVE'),
          // Naive UTC column: the ISO string's Z is ignored by the ::timestamp cast, as intended.
          sql`${civilInstant} >= ${argentineDayRangeUtc(from).from.toISOString()}::timestamp`,
          sql`${civilInstant} < ${argentineDayRangeUtc(to).to.toISOString()}::timestamp`
        ),
      });

      const byCategory: Record<string, number> = {};
      let totalAmount = 0;

      for (const e of expenses) {
        const cat = e.category;
        const amt = Number(e.amount);
        byCategory[cat] = (byCategory[cat] || 0) + amt;
        totalAmount += amt;
      }

      return {
        period: { from, to },
        totalExpenses: round2(totalAmount),
        byCategory: Object.entries(byCategory).map(([category, amount]) => ({
          category,
          amount: round2(amount),
        })),
        recentExpenses: expenses.slice(0, 5).map((e) => ({
          description: e.description,
          category: e.category,
          amount: Number(e.amount),
          date: expenseCivilDay(e.date),
        })),
      };
    }

    case 'get_business_overview': {
      const today = argentineDayRangeUtc(todayInArgentina());

      const [totalClients, totalProducts, todayOrders, [stock], valued] = await Promise.all([
        db.$count(schema.clients),
        db.$count(schema.products),
        db.query.orders.findMany({
          where: and(
            inArray(schema.orders.status, ['CONFIRMED', 'DELIVERED']),
            gte(schema.orders.createdAt, today.from),
            lt(schema.orders.createdAt, today.to)
          ),
          columns: { total: true },
        }),
        db
          .select({
            lowStock: sql<number>`count(*) filter (where ${schema.inventory.quantity} <= coalesce(${schema.products.minStock}, 0))`.mapWith(Number),
          })
          .from(schema.inventory)
          .leftJoin(schema.products, eq(schema.inventory.productId, schema.products.id)),
        inventoryService.getValuedInventory({ limit: 1 }),
      ]);

      const todaySales = todayOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);

      return {
        totalClients,
        totalProducts,
        todaySales: round2(todaySales),
        todayOrdersCount: todayOrders.length,
        totalInventoryValuation: Number(valued.totalCostValue),
        lowStockProductsCount: stock.lowStock,
      };
    }

    default:
      throw new Error(`Herramienta no implementada: ${name}`);
  }
}
