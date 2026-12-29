import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { reportsService } from '$lib/server/reports';
import { inventoryService } from '$lib/server/inventory';
import { debtorService } from '$lib/server/deudores';
import { offersService } from '$lib/server/offers';
import { orderService } from '$lib/server/orders';
import { matchPurchases, offerText, orderView, splitPayments } from '$lib/assistant-view';
import { estimateCost } from '$lib/estimated-cost';
import { sameTimeLastWeek, stockAlerts } from '$lib/home';
import { productSearchText, searchByText } from '$lib/product-search';
import { argentineDayRangeUtc, todayInArgentina } from '$lib/pos-invoicing';
import { expenseCivilDay, validateToolArgs } from '$lib/ai-guards';
import { RESTOCK_WINDOW_DAYS } from '$lib/restock.js';
import { round2 } from '$lib/utils';
import type { ToolDefinition } from './llm';

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_daily_sales',
      description:
        'Ventas de hoy o de un día puntual: total vendido, cantidad de ventas, lo cobrado en esas ventas por medio de pago, lo vendido fiado y las deudas viejas que se cobraron ese día.',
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
        'Obtiene un reporte financiero detallado de ventas para un período de fechas: facturación total, costo de mercadería, ganancia bruta, porcentaje de margen, ticket promedio, cobrado y fiado, y los productos más vendidos.',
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
        'Consulta el estado del inventario de productos. Sirve para ver cuánto hay de un producto o qué está en cero o bajo el mínimo. Para saber qué conviene comprar usá get_restock_suggestions.',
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
        'Cuánto deben los clientes: los que más deben o el saldo de uno en particular, con vencimiento, envases prestados y si está marcado como incobrable. Un saldo negativo es plata a favor del cliente.',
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
        'Últimas ventas y pedidos, del más nuevo al más viejo: número, cliente, estado, dónde se vendió y total. Se puede buscar por cliente o por número de pedido; al buscar trae también los productos de los 5 más nuevos. Para lo que falta entregar o confirmar usá get_pending_orders.',
      parameters: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['QUOTE', 'PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'],
            description: 'QUOTE = presupuesto, PENDING = falta confirmar, CONFIRMED = vendido o para entregar (opcional).',
          },
          search: {
            type: 'string',
            description: 'Nombre del cliente o número de pedido (opcional).',
          },
          limit: {
            type: 'integer',
            description: 'Cantidad máxima de pedidos a listar (por defecto 10).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_pending_orders',
      description:
        'Lo que quedó pendiente en pedidos de oficina: qué falta entregar, qué está en reparto, qué falta confirmar y los presupuestos abiertos, con cantidad y total de cada grupo.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_purchases',
      description:
        'Compras de mercadería a proveedores: cuándo, a quién, qué productos, a qué costo y el total comprado en el período. Si se busca un producto, totalSpent suma solo ese producto. Sirve también para saber cuándo se compró un producto por última vez.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Fecha de inicio YYYY-MM-DD (opcional, por defecto hace 30 días, o un año si se busca algo).' },
          to: { type: 'string', description: 'Fecha de fin YYYY-MM-DD (opcional, por defecto hoy).' },
          search: { type: 'string', description: 'Proveedor o producto (opcional).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_restock_suggestions',
      description:
        'Qué conviene comprar, según lo vendido en los últimos 30 días y el stock contado: unidades sugeridas, para cuántos días alcanza y último proveedor. Informa aparte los productos que se venden pero hay que contar antes de poder sugerir.',
      parameters: {
        type: 'object',
        properties: {
          search: { type: 'string', description: 'Proveedor o marca, para armar un solo pedido (opcional).' },
          limit: { type: 'integer', description: 'Cantidad máxima de productos (por defecto 20).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_expenses_summary',
      description:
        'Gastos y pagos a empleados de un período, por categoría, con los últimos cargados. No incluye las compras de mercadería (get_purchases).',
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
        'Resumen del negocio ahora: ventas de hoy comparadas con el mismo día de la semana pasada hasta esta hora y con ayer completo, deudas, pedidos pendientes, productos por agotarse y valor del stock.',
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
        orderBy: [desc(schema.orders.createdAt), desc(schema.orders.id)],
        with: {
          payments: { columns: { method: true, amount: true } },
          client: { columns: { name: true, businessName: true } },
        },
      });
      const tx = schema.accountTransactions;
      const [debt] = await db
        .select({ total: sql<string>`coalesce(-sum(${tx.amount}), 0)` })
        .from(tx)
        .where(and(eq(tx.type, 'PAYMENT'), gte(tx.createdAt, day.from), lt(tx.createdAt, day.to)));

      const byMethod = new Map<string, number>();
      for (const p of orders.flatMap((o) => o.payments)) byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + Number(p.amount));

      return {
        date: dateStr,
        totalSales: round2(orders.reduce((sum, o) => sum + Number(o.total), 0)),
        salesCount: orders.length,
        ...splitPayments([...byMethod].map(([method, total]) => ({ method, total }))),
        oldDebtCollected: Number(debt.total),
        latestSales: orders.slice(0, 5).map(orderView),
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
        ...splitPayments(summary.byPaymentMethod),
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
      const offers = products.length ? await offersService.getOffers() : [];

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
          offers: offers.filter((o) => o.items.some((i) => i.productId === p.id)).map(offerText),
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

      // Same list as Deudores. No phone: the model only needs name and balance.
      const listed = new Map((await debtorService.list()).map((d) => [d.id, d]));
      const debtors = [...listed.values()].filter((d) => d.balance > 0);
      const { matches, unknown } = clientName
        ? searchByText(
            await db.query.clients.findMany({
              where: eq(schema.clients.isActive, true),
              columns: { id: true, name: true, alias: true, businessName: true },
            }),
            clientName,
            (c) => `${c.name} ${c.alias ?? ''} ${c.businessName ?? ''}`
          )
        : { matches: debtors, unknown: [] };

      return {
        totalDebtorsCount: debtors.length,
        totalDebtSum: round2(debtors.reduce((acc, c) => acc + c.balance, 0)),
        clients: matches.slice(0, limit).map((c) => {
          const d = listed.get(c.id);
          return {
            name: c.name,
            currentBalance: d?.balance ?? 0,
            dueDate: d?.dueDate ?? null,
            uncollectible: d?.uncollectible ?? false,
            containersOwed: (d?.containers ?? []).map((k) => `${k.quantity} ${k.kind === 'CRATE' ? 'cajones' : 'envases'} ${k.label}`.trim()),
          };
        }),
        wordsNotFound: unknown,
      };
    }

    case 'get_recent_orders': {
      let search: string | undefined = args.search?.trim();
      // A number is an order: by its id, because the plain search also finds ids that contain those digits.
      const number = /^#?(\d{1,9})$/.exec(search ?? '')?.[1];
      if (number) {
        const order = await db.query.orders.findFirst({ where: eq(schema.orders.orderNumber, Number(number)), columns: { id: true } });
        search = order?.id ?? search;
      }
      const { data, total } = await orderService.findAll({ status: args.status, search, limit: Math.min(args.limit ?? 10, 30) });
      const items = search && data.length
        ? await db.query.orderItems.findMany({
            where: inArray(schema.orderItems.orderId, data.slice(0, 5).map((o) => o.id)),
            columns: { orderId: true, quantity: true, unitPrice: true, description: true },
            with: { product: { columns: { name: true } } },
          })
        : [];
      return {
        totalFound: total,
        orders: data.map((o) => {
          const own = items.filter((i) => i.orderId === o.id);
          return {
            ...orderView(o),
            ...(own.length && {
              products: own.map((i) => ({ name: i.description || i.product.name, quantity: i.quantity, unitPrice: Number(i.unitPrice) })),
            }),
          };
        }),
      };
    }

    case 'get_pending_orders': {
      const rows = (await orderService.findWaiting()).map(orderView);
      const group = (status: string) => {
        const own = rows.filter((o) => o.status === status);
        return { count: own.length, total: round2(own.reduce((sum, o) => sum + o.total, 0)), oldestFirst: own.slice(0, 20) };
      };
      return {
        toDeliver: group('Falta entregar'),
        onRoute: group('En reparto'),
        toConfirm: group('Falta confirmar'),
        openQuotes: group('Presupuesto'),
      };
    }

    case 'get_purchases': {
      const to: string = args.to ?? todayInArgentina();
      // "When did I last buy X?" must not stop at a month.
      const daysBack = args.search ? 365 : 30;
      const from: string = args.from ?? todayInArgentina(new Date(argentineDayRangeUtc(to).from.getTime() - daysBack * 86_400_000));
      // ponytail: reads the whole period, a few hundred purchases a year; match in SQL if it ever gets slow.
      const { data, amount } = await inventoryService.findPurchases({ from, to, limit: 10_000 });
      const { purchases, spent, unknown } = args.search
        ? matchPurchases(data, args.search)
        : { purchases: data, spent: round2(amount), unknown: [] };
      return {
        period: { from, to },
        purchasesCount: purchases.length,
        totalSpent: spent,
        latest: purchases.slice(0, 15).map((p) => ({
          date: todayInArgentina(p.createdAt),
          reference: p.reference || 'Sin proveedor',
          purchaseTotal: round2(p.total),
          productsCount: p.items.length,
          products: p.items.slice(0, 15).map(({ name, quantity, unitCost }) => ({ name, quantity, unitCost })),
        })),
        wordsNotFound: unknown,
      };
    }

    case 'get_restock_suggestions': {
      const all = await inventoryService.getRestockSuggestions();
      const { matches, unknown } = args.search
        ? searchByText(all, args.search, (r) => `${r.lastSupplier ?? ''} ${r.name}`)
        : { matches: all, unknown: [] };
      const { uncounted } = stockAlerts(matches);
      const toBuy = matches
        .filter((r) => r.counted && !r.soldAtZero && r.suggested > 0)
        .sort((a, b) => (a.coverageDays ?? 0) - (b.coverageDays ?? 0) || b.sold - a.sold);
      return {
        basedOnDays: RESTOCK_WINDOW_DAYS,
        toBuyCount: toBuy.length,
        toBuy: toBuy.slice(0, Math.min(args.limit ?? 20, 50)).map((r) => ({
          name: r.name,
          stock: r.stock,
          sold: r.sold,
          daysLeft: Math.round(r.coverageDays ?? 0),
          suggestedUnits: r.suggested,
          lastSupplier: r.lastSupplier,
          lastCost: r.lastCost,
        })),
        needCountingFirst: uncounted,
        bestSellersToCount: matches
          .filter((r) => r.sold > 0 && !(r.counted && !r.soldAtZero))
          .sort((a, b) => b.sales - a.sales)
          .slice(0, 10)
          .map((r) => r.name),
        wordsNotFound: unknown,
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
        orderBy: [desc(d), desc(schema.expenses.id)],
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
      const now = new Date();
      const today = argentineDayRangeUtc(todayInArgentina(now));
      const salesBetween = async (from: Date, to: Date) => {
        const [row] = await db
          .select({ total: sql<string>`coalesce(sum(${schema.orders.total}), 0)`, count: sql<number>`count(*)::int` })
          .from(schema.orders)
          .where(and(inArray(schema.orders.status, ['CONFIRMED', 'DELIVERED']), gte(schema.orders.createdAt, from), lt(schema.orders.createdAt, to)));
        return { total: Number(row.total), count: row.count };
      };
      const lastWeek = sameTimeLastWeek(now);

      const [activeClients, activeProducts, salesToday, sameDayLastWeekUntilNow, yesterdayFullDay, waiting, debtors, restock, valued] = await Promise.all([
        db.$count(schema.clients, eq(schema.clients.isActive, true)),
        db.$count(schema.products, eq(schema.products.isActive, true)),
        salesBetween(today.from, today.to),
        salesBetween(lastWeek.from, lastWeek.to),
        salesBetween(new Date(today.from.getTime() - 86_400_000), today.from),
        orderService.findWaiting(),
        debtorService.list(),
        inventoryService.getRestockSuggestions(now),
        inventoryService.getValuedInventory({ limit: 1 }),
      ]);
      const pending = waiting.map(orderView);
      const { runningOut, uncounted } = stockAlerts(restock);
      const owing = debtors.filter((d) => d.balance > 0);

      return {
        salesToday,
        sameDayLastWeekUntilNow,
        yesterdayFullDay,
        ordersToDeliver: pending.filter((o) => o.status === 'Falta entregar').length,
        openQuotes: pending.filter((o) => o.status === 'Presupuesto').length,
        owedByClients: round2(owing.reduce((sum, d) => sum + d.balance, 0)),
        clientsOwing: owing.length,
        runningOutCount: runningOut.length,
        runningOut: runningOut.slice(0, 6).map(({ name, stock, sold }) => ({ name, stock, soldLast30Days: sold })),
        sellingProductsNotCounted: uncounted,
        countedStockValueAtCost: Number(valued.totalCostValue),
        activeClients,
        activeProducts,
      };
    }

    default:
      throw new Error(`Herramienta no implementada: ${name}`);
  }
}
