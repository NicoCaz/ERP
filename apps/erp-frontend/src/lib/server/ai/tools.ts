import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { reportsService } from '$lib/server/reports';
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

export function parseSearchTokens(raw: string): string[] {
  let text = raw.toLowerCase().trim();
  text = text
    // "2 y 25", "2 con 25", "2,25", "2.25", "2 25" -> 2.25
    .replace(/(\d+)\s*(?:y|con|\.|\,)\s*25\b/g, '$1.25')
    // "2 y cuarto", "2 litros y cuarto", "dos litros y cuarto", "dos y cuarto" -> 2.25
    .replace(/(\d+)\s*(?:litros?\s*)?(?:y\s*)?(?:un\s*)?cuarto\b/g, (_m, n) => `${n}.25`)
    .replace(/dos\s*(?:litros?\s*)?(?:y\s*)?(?:un\s*)?cuarto\b/g, '2.25')
    .replace(/dos\s*(?:y|con)?\s*(?:veinticinco|25)\b/g, '2.25')
    .replace(/(\d+)\s*(?:litros?\s*)?(?:y\s*)?(?:un\s*)?medio\b/g, (_m, n) => `${n}.5`)
    .replace(/un\s*(?:litro\s*)?(?:y\s*)?(?:un\s*)?medio\b/g, '1.5')
    .replace(/tres\s*cuartos?\b/g, '750')
    .replace(/medio\s*litro\b/g, '500')
    .replace(/(\d+(?:\.\d+)?)\s*(?:lts?|litros?|l)\b/g, '$1')
    .replace(/(\d+)\s*ml\b/g, '$1ml');

  text = text.replace(/[-_/]/g, ' ');
  const stopWords = new Set([
    'de', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas',
    'y', 'en', 'para', 'con', 'por', 'favor', 'precio', 'costo',
    'stock', 'litro', 'litros', 'lts', 'lt', 'cuanto', 'sale',
    'cuesta', 'traeme', 'dame', 'tene', 'tenes', 'hay', 'solo',
    'quiero', 'informacion', 'disponible', 'disponibles', 'prom'
  ]);
  return text.split(/\s+/).map((t) => t.trim()).filter((t) => t.length > 1 && !stopWords.has(t));
}

export async function executeTool(name: string, args: Record<string, any>): Promise<any> {
  switch (name) {
    case 'get_daily_sales': {
      const targetDate = args.date ? new Date(args.date) : new Date();
      const dateStr = targetDate.toISOString().slice(0, 10);
      const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
      const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);

      const orders = await db.query.orders.findMany({
        where: and(
          inArray(schema.orders.status, ['CONFIRMED', 'DELIVERED']),
          gte(schema.orders.createdAt, startOfDay),
          lte(schema.orders.createdAt, endOfDay)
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
        totalSales: Math.round(totalSales * 100) / 100,
        ordersCount,
        totalCollected: Math.round(totalCollected * 100) / 100,
        byPaymentMethod: Object.entries(paymentsMap).map(([method, total]) => ({
          method,
          total: Math.round(total * 100) / 100,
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
      const from = (args.from as string) || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const to = (args.to as string) || new Date().toISOString().slice(0, 10);
      const summary = await reportsService.getSalesSummary(from, to);
      return {
        period: { from, to },
        totalRevenue: Number(summary.totalRevenue),
        totalCost: Number(summary.totalCost),
        grossProfit: Number(summary.grossProfit),
        marginPercent: `${summary.marginPercent}%`,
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
      const search = (args.search || '').trim().toLowerCase();
      const tokens = parseSearchTokens(search);
      const lowStockOnly = !!args.lowStockOnly;

      const items = await db.query.inventory.findMany({
        with: {
          product: {
            with: {
              category: { columns: { name: true } },
            },
          },
        },
        limit: 100,
      });

      let filtered = items.filter((inv) => {
        if (!inv.product) return false;
        const nameLower = inv.product.name.toLowerCase();
        const skuLower = (inv.product.sku || '').toLowerCase();

        if (tokens.length > 0) {
          const matchesAll = tokens.every((t) => nameLower.includes(t) || skuLower.includes(t));
          if (!matchesAll) return false;
        } else if (search) {
          if (!nameLower.includes(search) && !skuLower.includes(search)) return false;
        }

        const min = inv.product.minStock ?? 0;
        if (lowStockOnly) {
          return inv.quantity <= min || inv.quantity <= 0;
        }
        return true;
      });

      filtered.sort((a, b) => a.quantity - b.quantity);

      return {
        totalFound: filtered.length,
        items: filtered.slice(0, limit).map((inv) => ({
          name: inv.product.name,
          sku: inv.product.sku,
          category: inv.product.category?.name ?? 'Sin categoría',
          currentStock: inv.quantity,
          minStock: inv.product.minStock ?? 0,
          unitCost: Number(inv.avgCost),
          isLowStock: inv.quantity <= (inv.product.minStock ?? 0),
          isZeroStock: inv.quantity <= 0,
        })),
      };
    }

    case 'get_product_price_and_details': {
      const query = (args.query || '').trim();
      const tokens = parseSearchTokens(query);

      // Si el usuario buscó "2.5" (común al referirse a botellas familiares de 2.25L en Argentina),
      // armamos variantes de búsqueda
      const alternativeTokensList: string[][] = [tokens];
      if (tokens.includes('2.5')) {
        alternativeTokensList.push(tokens.map((t) => (t === '2.5' ? '2.25' : t)));
      }

      let products: any[] = [];
      const fetchLimit = Math.min(Math.max(1, args.limit || 25), 50);

      // 1. Probar con cada conjunto de tokens (coincidencia estricta AND)
      for (const tks of alternativeTokensList) {
        if (tks.length === 0) continue;
        const allTokensCondition = and(
          ...tks.map((t) =>
            or(
              ilike(schema.products.name, `%${t}%`),
              ilike(schema.products.sku, `%${t}%`),
              ilike(schema.products.barcode, `%${t}%`)
            )
          )
        );

        const found = await db.query.products.findMany({
          where: allTokensCondition,
          with: {
            category: { columns: { name: true } },
            prices: { with: { priceTier: { columns: { name: true, isDefault: true } } } },
            inventory: true,
          },
          limit: fetchLimit,
        });

        if (found.length > 0) {
          products = found;
          break;
        }
      }

      // 2. Si no hubo coincidencia o no había tokens, fallback a búsqueda más amplia
      if (products.length === 0) {
        const fallbackCondition = tokens.length > 1
          ? or(
              ...tokens.map((t) =>
                or(
                  ilike(schema.products.name, `%${t}%`),
                  ilike(schema.products.sku, `%${t}%`),
                  ilike(schema.products.barcode, `%${t}%`)
                )
              )
            )
          : or(
              ilike(schema.products.name, `%${query}%`),
              ilike(schema.products.sku, `%${query}%`),
              ilike(schema.products.barcode, `%${query}%`)
            );

        products = await db.query.products.findMany({
          where: fallbackCondition,
          with: {
            category: { columns: { name: true } },
            prices: { with: { priceTier: { columns: { name: true, isDefault: true } } } },
            inventory: true,
          },
          limit: fetchLimit,
        });
      }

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
        const unitCostNum = Number(p.inventory?.avgCost ?? 0);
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
          minStock: p.minStock ?? 0,
          unitCost: unitCostNum,
          unitCostFormatted: `$${unitCostNum.toLocaleString('es-AR')}`,
        };
      });

      // Ordenar: primero los que TIENEN precios configurados (> 0),
      // luego los que tienen stock (> 0), luego alfabéticamente
      mapped.sort((a, b) => {
        const aPrice = a.hasValidPrice ? 1 : 0;
        const bPrice = b.hasValidPrice ? 1 : 0;
        if (bPrice !== aPrice) return bPrice - aPrice;

        const aStock = a.stock > 0 ? 1 : 0;
        const bStock = b.stock > 0 ? 1 : 0;
        if (bStock !== aStock) return bStock - aStock;

        return a.name.localeCompare(b.name);
      });

      return {
        query,
        count: mapped.length,
        products: mapped,
      };
    }

    case 'get_client_debtors': {
      const limit = Math.min(Math.max(1, args.limit || 15), 50);
      const clientName = (args.clientName || '').trim();

      const clients = await db.query.clients.findMany({
        where: clientName ? ilike(schema.clients.name, `%${clientName}%`) : undefined,
        with: {
          accountTransactions: {
            orderBy: (tx, { desc }) => [desc(tx.seq)],
            limit: 1,
          },
        },
        limit: 100,
      });

      const withBalances = clients.map((c) => {
        const lastTx = c.accountTransactions?.[0];
        const currentBalance = Number(lastTx?.balance ?? 0);
        return {
          id: c.id,
          name: c.name,
          phone: c.phone,
          currentBalance,
        };
      });

      // ordenar por balance descendente (los que más deben)
      withBalances.sort((a, b) => b.currentBalance - a.currentBalance);

      const debtors = withBalances.filter((c) => c.currentBalance > 0);

      return {
        totalDebtorsCount: debtors.length,
        totalDebtSum: Math.round(debtors.reduce((acc, c) => acc + c.currentBalance, 0) * 100) / 100,
        clients: (clientName ? withBalances : debtors).slice(0, limit),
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
      const now = new Date();
      const firstDayOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const fromDate = args.from ? new Date(args.from) : firstDayOfMonth;
      const toDate = args.to ? new Date(`${args.to}T23:59:59.999Z`) : now;

      const expenses = await db.query.expenses.findMany({
        where: and(
          eq(schema.expenses.status, 'ACTIVE'),
          gte(schema.expenses.date, fromDate),
          lte(schema.expenses.date, toDate)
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
        period: {
          from: fromDate.toISOString().slice(0, 10),
          to: toDate.toISOString().slice(0, 10),
        },
        totalExpenses: Math.round(totalAmount * 100) / 100,
        byCategory: Object.entries(byCategory).map(([category, amount]) => ({
          category,
          amount: Math.round(amount * 100) / 100,
        })),
        recentExpenses: expenses.slice(0, 5).map((e) => ({
          description: e.description,
          category: e.category,
          amount: Number(e.amount),
          date: e.date.toISOString().slice(0, 10),
        })),
      };
    }

    case 'get_business_overview': {
      const todayStr = new Date().toISOString().slice(0, 10);
      const startOfDay = new Date(`${todayStr}T00:00:00.000Z`);

      const [totalClientsResult, totalProductsResult, todayOrders, inventoryItems] = await Promise.all([
        db.select({ count: sql<number>`count(*)` }).from(schema.clients),
        db.select({ count: sql<number>`count(*)` }).from(schema.products),
        db.query.orders.findMany({
          where: and(
            inArray(schema.orders.status, ['CONFIRMED', 'DELIVERED']),
            gte(schema.orders.createdAt, startOfDay)
          ),
          columns: { total: true },
        }),
        db.query.inventory.findMany({
          columns: { quantity: true, avgCost: true },
          with: { product: { columns: { minStock: true } } },
        }),
      ]);

      const todaySales = todayOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
      let totalInventoryValuation = 0;
      let lowStockCount = 0;

      for (const item of inventoryItems) {
        totalInventoryValuation += item.quantity * Number(item.avgCost || 0);
        if (item.quantity <= (item.product?.minStock ?? 0)) lowStockCount++;
      }

      return {
        totalClients: Number(totalClientsResult[0]?.count ?? 0),
        totalProducts: Number(totalProductsResult[0]?.count ?? 0),
        todaySales: Math.round(todaySales * 100) / 100,
        todayOrdersCount: todayOrders.length,
        totalInventoryValuation: Math.round(totalInventoryValuation * 100) / 100,
        lowStockProductsCount: lowStockCount,
      };
    }

    default:
      throw new Error(`Herramienta no implementada: ${name}`);
  }
}

export function describeToolCall(name: string, args: Record<string, any>): string {
  switch (name) {
    case 'get_daily_sales':
      return args.date ? `Consultando ventas del día ${args.date}...` : 'Consultando ventas y cobranzas de hoy...';
    case 'get_sales_period_report':
      return `Generando reporte de ventas (${args.from} a ${args.to})...`;
    case 'get_stock_status':
      return args.search ? `Consultando stock de "${args.search}"...` : 'Verificando estado del stock e inventario...';
    case 'get_product_price_and_details':
      return `Buscando precios y ficha de "${args.query}"...`;
    case 'get_client_debtors':
      return args.clientName ? `Verificando saldo del cliente ${args.clientName}...` : 'Consultando deudas en cuentas corrientes...';
    case 'get_recent_orders':
      return 'Buscando últimos pedidos y órdenes...';
    case 'get_expenses_summary':
      return 'Analizando gastos operativos y sueldos...';
    case 'get_business_overview':
      return 'Calculando métricas y KPIs globales del ERP...';
    default:
      return `Ejecutando ${name}...`;
  }
}
