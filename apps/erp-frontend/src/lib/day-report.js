/**
 * Resumenes diarios de caja: totales para el ticket del dia y CSV detallado de
 * comprobantes. Puro: recibe las ventas ya consultadas, asi se puede verificar
 * sin base (`node scripts/check-day-report.mjs`).
 *
 * JS + JSDoc por lo mismo que pos-invoicing.js: checkJs lo tipa igual que .ts y
 * node lo ejecuta sin loader.
 *
 * @typedef {{ id?: string; name?: string | null; sku?: string | null }} ReportProduct
 * @typedef {{
 *   quantity: number; description?: string | null; subtotal?: string | number;
 *   unitCost?: string | number; costEstimated?: boolean; unitPrice?: string | number; productId?: string;
 *   product?: ReportProduct | null;
 * }} ReportItem
 * @typedef {{ method: string; amount: string | number; surcharge: string | number }} ReportPayment
 * @typedef {{
 *   status: string; type: string; puntoDeVenta: number; numero: number | null;
 *   cae: string | null; caeVto: Date | string | null; importeTotal: string | number;
 *   isMock: boolean; arcaErrorMsg: string | null; createdAt: Date | string;
 * }} ReportDocument
 * @typedef {{
 *   orderNumber: number; createdAt: Date | string; total: string | number;
 *   channel: string; cashSessionId: string | null;
 *   cashSession?: {
 *     id?: string; cajaNumber?: number | null; channel?: string | null; status?: string;
 *     openingCash?: string | number; closingCash?: string | number | null;
 *     user?: { username?: string | null; name?: string | null } | null;
 *     movements?: Array<{ type: string; amount: string | number; status: string }>;
 *   } | null;
 *   priceTier?: { name?: string | null; isDefault?: boolean | null } | null;
 *   items: ReportItem[]; payments: ReportPayment[]; invoices: ReportDocument[];
 * }} ReportSale
 * @typedef {'LOCAL' | 'DISTRIBUIDORA' | 'BO'} SaleSource
 */

/** Los timestamps se guardan naive en UTC; el resumen se lee en hora argentina (UTC−3, sin DST desde 2009). */
const AR_TZ = 'America/Argentina/Buenos_Aires';
/** @type {Intl.DateTimeFormatOptions} */
const DATE_OPTS = { day: '2-digit', month: '2-digit', year: 'numeric' };

/** @param {Date | string} value HH:MM */
function arTime(value) {
  return new Date(value).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: AR_TZ });
}

/** @param {Date | string} value DD/MM/YYYY */
function arDate(value) {
  return new Date(value).toLocaleDateString('es-AR', { ...DATE_OPTS, timeZone: AR_TZ });
}

/**
 * Fecha calendaria sin hora (ej. vencimiento de CAE, o el YYYY-MM-DD del dia):
 * se guarda a medianoche UTC y NO representa un instante, asi que corregirla por
 * huso la correria un dia hacia atras. Se lee tal cual quedo escrita.
 * @param {Date | string} value
 */
function plainDate(value) {
  return new Date(value).toLocaleDateString('es-AR', { ...DATE_OPTS, timeZone: 'UTC' });
}

/** @param {unknown} value */
function money(value) {
  return Number(value ?? 0).toFixed(2);
}

/**
 * Campo CSV: comilla doble escapada, entrecomillado ante coma/comilla/salto.
 * @param {unknown} value
 */
export function cell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** @param {unknown[]} cells */
function row(cells) {
  return cells.map(cell).join(',');
}

/**
 * El comprobante que quedo efectivamente emitido, si lo hay.
 * @param {ReportSale} sale
 * @returns {ReportDocument | null}
 */
export function issuedDoc(sale) {
  return sale.invoices.find((i) => i.status === 'ISSUED') ?? null;
}

/**
 * Formato AFIP/ARCA: 0001-00000123.
 * @param {{ puntoDeVenta: number; numero: number | null }} inv
 */
export function docNumber(inv) {
  return `${String(inv.puntoDeVenta).padStart(4, '0')}-${String(inv.numero ?? 0).padStart(8, '0')}`;
}

/**
 * Donde se hizo la venta:
 * - 'CAJA_1', 'CAJA_2', 'CAJA_3'... para cada caja del local.
 * - 'DISTRIBUIDORA' para la caja mayorista.
 * - 'BO' para pedidos del backoffice sin sesión de caja.
 * @param {Pick<ReportSale, 'channel' | 'cashSessionId'> & { cashSession?: { cajaNumber?: number | null; channel?: string | null } | null }} sale
 * @returns {string}
 */
export function saleSource(sale) {
  if (!sale.cashSessionId) return 'BO';
  if (sale.channel === 'DISTRIBUIDORA' || sale.cashSession?.channel === 'DISTRIBUIDORA') return 'DISTRIBUIDORA';
  const num = sale.cashSession?.cajaNumber ?? 1;
  return `CAJA_${num}`;
}

/**
 * Origen de una sesion de caja:
 * - 'CAJA_1', 'CAJA_2'... para cajas locales.
 * - 'DISTRIBUIDORA' para canal distribuidora.
 * - 'BO' para otras.
 * @param {{ channel?: string | null; cajaNumber?: number | null } | null | undefined} session
 * @returns {string}
 */
export function sessionSource(session) {
  if (!session) return 'BO';
  if (session.channel === 'DISTRIBUIDORA') return 'DISTRIBUIDORA';
  const num = session.cajaNumber ?? 1;
  return `CAJA_${num}`;
}

/**
 * Nombre legible para la fuente/caja.
 * @param {string} sourceKey
 * @returns {string}
 */
export function sourceLabel(sourceKey) {
  if (sourceKey.startsWith('CAJA_')) {
    return `Caja ${sourceKey.replace('CAJA_', '')} (Local)`;
  }
  if (sourceKey === 'DISTRIBUIDORA') {
    return 'Caja Distribuidora / Mayorista';
  }
  if (sourceKey === 'BO') {
    return 'Backoffice / Venta Directa';
  }
  return sourceKey;
}

/**
 * Lista de precios de la venta: Minorista (default) o Mayorista.
 * @param {ReportSale | { priceTier?: { name?: string | null; isDefault?: boolean | null } | null }} sale
 * @returns {'MINORISTA' | 'MAYORISTA'}
 */
export function saleTier(sale) {
  if (sale.priceTier) {
    return sale.priceTier.name === 'Mayorista' || sale.priceTier.isDefault === false
      ? 'MAYORISTA'
      : 'MINORISTA';
  }
  return 'MINORISTA';
}

/** @param {number} n */
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Totales del dia por medio de pago y desglose por lista de precios (Minorista / Mayorista).
 * `amount` ya trae el recargo de tarjeta, asi que `charged` es la suma de los medios.
 * @param {ReportSale[]} sales
 */
export function summarizeDay(sales) {
  /** @type {Record<string, number>} */
  const byMethod = {};
  let surcharge = 0;
  for (const p of sales.flatMap((s) => s.payments)) {
    byMethod[p.method] = round2((byMethod[p.method] ?? 0) + Number(p.amount));
    surcharge += Number(p.surcharge);
  }

  /** @param {ReportSale[]} groupSales */
  const summarizeGroup = (groupSales) => {
    /** @type {Record<string, number>} */
    const groupByMethod = {};
    let groupSurcharge = 0;
    /** @type {Record<string, { count: number; charged: number }>} */
    const byPaymentGroup = { CASH: { count: 0, charged: 0 }, QR_ACCOUNT: { count: 0, charged: 0 } };
    for (const sale of groupSales) {
      const positivePayments = sale.payments.filter((p) => Number(p.amount) > 0);
      const methods = new Set((positivePayments.length ? positivePayments : sale.payments)
        .map((p) => p.method === 'QR' || p.method === 'ACCOUNT' ? 'QR_ACCOUNT' : p.method));
      const key = methods.size > 1 ? 'MIXED' : [...methods][0] ?? 'UNSPECIFIED';
      const group = byPaymentGroup[key] ??= { count: 0, charged: 0 };
      group.count++;
      group.charged = round2(group.charged + sale.payments.reduce((sum, p) => sum + Number(p.amount), 0));
    }
    for (const p of groupSales.flatMap((s) => s.payments)) {
      groupByMethod[p.method] = round2((groupByMethod[p.method] ?? 0) + Number(p.amount));
      groupSurcharge += Number(p.surcharge);
    }
    return {
      count: groupSales.length,
      byPaymentGroup,
      byMethod: groupByMethod,
      surcharge: round2(groupSurcharge),
      charged: round2(Object.values(groupByMethod).reduce((a, b) => a + b, 0)),
    };
  };

  const minoristaSales = sales.filter((s) => saleTier(s) === 'MINORISTA');
  const mayoristaSales = sales.filter((s) => saleTier(s) === 'MAYORISTA');

  return {
    count: sales.length,
    byMethod,
    surcharge: round2(surcharge),
    charged: round2(Object.values(byMethod).reduce((a, b) => a + b, 0)),
    byTier: {
      minorista: summarizeGroup(minoristaSales),
      mayorista: summarizeGroup(mayoristaSales),
    },
  };
}

/** @param {number} n */
const snapZero = (n) => (Math.abs(n) < 0.01 ? 0 : n);

/**
 * Cierres de caja, uno por sesion, con la misma cuenta que el modal de cierre:
 * esperado = apertura + efectivo cobrado en la sesion + cobros de deuda en efectivo - movimientos activos.
 * Faltantes y sobrantes van por separado: un neto esconde los faltantes.
 * Si un cierre tiene conciliación de admin, `rawDiff` conserva la diferencia original del cajero
 * y `diff` refleja el saldo final (`rawDiff + reconciliationAmount`).
 * @param {Array<{ id: string; status: string; openingCash: string | number; closingCash: string | number | null;
 *   closedAt: Date | string | null; user?: { username?: string | null } | null;
 *   reconciliationAmount?: string | number | null; reconciliationNote?: string | null;
 *   reconciledAt?: Date | string | null; reconciledBy?: { username?: string | null } | null;
 *   movements: Array<{ amount: string | number; status: string }> }>} sessions
 * @param {Record<string, number>} cashBySession efectivo de ventas por id de sesion
 * @param {Record<string, number>} [debtBySession] cobros de deuda en efectivo por id de sesion
 */
export function summarizeClosings(sessions, cashBySession, debtBySession = {}) {
  const rows = sessions.map((s) => {
    const withdrawn = s.movements.filter((m) => m.status === 'ACTIVE').reduce((a, m) => a + Number(m.amount), 0);
    const expected = round2(
      Number(s.openingCash) + (cashBySession[s.id] ?? 0) + (debtBySession[s.id] ?? 0) - withdrawn
    );
    const closed = s.status === 'CLOSED' && s.closingCash != null;
    const counted = closed ? round2(Number(s.closingCash)) : null;
    const rawDiff = counted === null ? null : snapZero(round2(counted - expected));
    const hasReconciliation =
      closed && s.reconciliationAmount != null && Number.isFinite(Number(s.reconciliationAmount));
    const reconciliationAmount = hasReconciliation ? snapZero(round2(Number(s.reconciliationAmount))) : null;
    const diff =
      rawDiff === null
        ? null
        : hasReconciliation
          ? snapZero(round2(rawDiff + (reconciliationAmount ?? 0)))
          : rawDiff;
    return {
      id: s.id,
      closedAt: s.closedAt,
      cashier: s.user?.username ?? null,
      expected,
      counted,
      rawDiff,
      diff,
      reconciliationAmount,
      reconciliationNote: hasReconciliation ? (s.reconciliationNote ?? null) : null,
      reconciledAt: hasReconciliation ? (s.reconciledAt ?? null) : null,
      reconciledBy: hasReconciliation ? (s.reconciledBy?.username ?? null) : null,
    };
  });
  // Abiertas al final.
  rows.sort((a, b) => (a.closedAt ? new Date(a.closedAt).getTime() : Infinity) - (b.closedAt ? new Date(b.closedAt).getTime() : Infinity));
  const short = rows.filter((r) => r.diff !== null && r.diff < 0);
  const over = rows.filter((r) => r.diff !== null && r.diff > 0);
  return {
    rows,
    short: { count: short.length, total: round2(short.reduce((a, r) => a - (r.diff ?? 0), 0)) },
    over: { count: over.length, total: round2(over.reduce((a, r) => a + (r.diff ?? 0), 0)) },
  };
}

/**
 * Ventas y total cobrado por dia argentino, para el detalle del resumen de un rango.
 * Solo los dias con ventas, en orden.
 * @param {ReportSale[]} sales
 * @returns {{ date: string; count: number; charged: number }[]}
 */
export function summarizeByDay(sales) {
  /** @type {Map<string, { date: string; count: number; charged: number }>} */
  const days = new Map();
  for (const s of sales) {
    // sv-SE formatea YYYY-MM-DD.
    const date = new Date(s.createdAt).toLocaleDateString('sv-SE', { timeZone: AR_TZ });
    const day = days.get(date) ?? { date, count: 0, charged: 0 };
    day.count += 1;
    day.charged = round2(day.charged + s.payments.reduce((a, p) => a + Number(p.amount), 0));
    days.set(date, day);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Totales y desglose completo caja por caja:
 * - Facturación, tickets, ticket promedio, margen bruto.
 * - Desglose minorista vs mayorista.
 * - Desglose por medio de pago (CASH, CARD, QR, TRANSFER, ACCOUNT).
 * - Productos vendidos en cada caja (unidades, facturación, margen).
 * - Arqueo y diferencia de caja si hubo sesión.
 *
 * @param {ReportSale[]} sales
 * @param {Array<any>} [sessions] each may carry `sessionCashTotal` and `sessionDebtCollected`:
 *   the shift's lifetime cash sales and cash debt collections, used for expected cash instead
 *   of only this day's sales (overnight shifts or debt-only sessions).
 */
export function summarizeCajas(sales, sessions = []) {
  /** @type {Set<string>} */
  const cajaKeysSet = new Set(['CAJA_1', 'CAJA_2', 'DISTRIBUIDORA']);

  for (const session of sessions) {
    cajaKeysSet.add(sessionSource(session));
  }
  for (const sale of sales) {
    cajaKeysSet.add(saleSource(sale));
  }

  // Orden: CAJA_1, CAJA_2... DISTRIBUIDORA, BO
  const sortedKeys = Array.from(cajaKeysSet).sort((a, b) => {
    const isCajaA = a.startsWith('CAJA_');
    const isCajaB = b.startsWith('CAJA_');
    if (isCajaA && isCajaB) {
      const numA = Number(a.replace('CAJA_', '')) || 0;
      const numB = Number(b.replace('CAJA_', '')) || 0;
      return numA - numB;
    }
    if (isCajaA) return -1;
    if (isCajaB) return 1;
    if (a === 'DISTRIBUIDORA') return -1;
    if (b === 'DISTRIBUIDORA') return 1;
    return a.localeCompare(b);
  });

  const cajas = sortedKeys.map((key) => {
    const cajaSales = sales.filter((s) => saleSource(s) === key);
    const cajaSessions = sessions.filter((s) => sessionSource(s) === key);

    let totalRevenue = 0;
    let totalCost = 0;
    // How much of the margin rests on estimated costs, and what was sold with no cost at all.
    let estimatedCost = 0;
    let uncostedRevenue = 0;
    /** @type {Record<string, { total: number; count: number }>} */
    const byMethod = {
      CASH: { total: 0, count: 0 },
      CARD: { total: 0, count: 0 },
      QR: { total: 0, count: 0 },
      TRANSFER: { total: 0, count: 0 },
      ACCOUNT: { total: 0, count: 0 },
    };

    let minoristaCount = 0;
    let minoristaTotal = 0;
    let mayoristaCount = 0;
    let mayoristaTotal = 0;

    /** @type {Map<string, { productId: string; name: string; sku: string | null; unitsSold: number; revenue: number; cost: number; costEstimated: boolean }>} */
    const productsMap = new Map();

    for (const sale of cajaSales) {
      const orderTotal = Number(sale.total ?? 0);
      totalRevenue += orderTotal;

      const tier = saleTier(sale);
      if (tier === 'MAYORISTA') {
        mayoristaCount++;
        mayoristaTotal += orderTotal;
      } else {
        minoristaCount++;
        minoristaTotal += orderTotal;
      }

      for (const p of sale.payments ?? []) {
        const method = p.method;
        const amount = Number(p.amount ?? 0);
        if (!byMethod[method]) {
          byMethod[method] = { total: 0, count: 0 };
        }
        byMethod[method].total = round2(byMethod[method].total + amount);
        byMethod[method].count += 1;
      }

      for (const item of sale.items ?? []) {
        const qty = Number(item.quantity ?? 0);
        const subtotal = Number(item.subtotal ?? (qty * Number(item.unitPrice ?? 0)));
        const unitCost = Number(item.unitCost ?? 0);
        const itemCost = qty * unitCost;
        totalCost += itemCost;
        if (!(unitCost > 0)) uncostedRevenue += subtotal;
        else if (item.costEstimated) estimatedCost += itemCost;

        const prodId = item.product?.id ?? item.productId ?? item.description ?? 'item';
        const prodName = item.product?.name ?? item.description ?? 'Producto';
        const prodSku = item.product?.sku ?? null;

        const existing = productsMap.get(prodId) ?? {
          productId: prodId,
          name: prodName,
          sku: prodSku,
          unitsSold: 0,
          revenue: 0,
          cost: 0,
          costEstimated: false,
        };
        existing.unitsSold += qty;
        existing.revenue = round2(existing.revenue + subtotal);
        existing.cost = round2(existing.cost + itemCost);
        if (item.costEstimated && unitCost > 0) existing.costEstimated = true;
        productsMap.set(prodId, existing);
      }
    }

    totalRevenue = round2(totalRevenue);
    totalCost = round2(totalCost);
    const grossProfit = round2(totalRevenue - totalCost);
    const marginPercent = totalRevenue > 0 ? round2((grossProfit / totalRevenue) * 100) : 0;
    const averageTicket = cajaSales.length > 0 ? round2(totalRevenue / cajaSales.length) : 0;

    // Arqueo y sesion
    const hasSession = cajaSessions.length > 0;
    let openingCash = 0;
    let closingCash = null;
    let totalWithdrawn = 0;
    let sessionStatus = null;
    let cajeroName = null;
    let allClosed = hasSession;

    if (hasSession) {
      openingCash = cajaSessions.reduce((acc, s) => acc + Number(s.openingCash ?? 0), 0);
      cajeroName = cajaSessions.map((s) => s.user?.name ?? s.user?.username).filter(Boolean).join(', ') || null;

      for (const s of cajaSessions) {
        if (s.status === 'OPEN') allClosed = false;
        for (const m of s.movements ?? []) {
          if (m.status === 'ACTIVE') {
            totalWithdrawn += Number(m.amount ?? 0);
          }
        }
      }

      sessionStatus = allClosed ? 'CLOSED' : 'OPEN';
      if (allClosed) {
        closingCash = cajaSessions.reduce((acc, s) => acc + Number(s.closingCash ?? 0), 0);
      }
    }

    // Sessions that bring `sessionCashTotal` / `sessionDebtCollected` (all the cash of the shift,
    // even across days or without sales) use them; otherwise fall back to this day's cash sales.
    /** @type {Set<string>} */
    const lifetimeIds = new Set();
    let lifetimeCash = 0;
    let lifetimeDebt = 0;
    let lifetimeDebtQr = 0;
    for (const s of cajaSessions) {
      if (typeof s.sessionCashTotal === 'number' && Number.isFinite(s.sessionCashTotal)) {
        lifetimeIds.add(s.id);
        lifetimeCash += s.sessionCashTotal;
      }
      if (typeof s.sessionDebtCollected === 'number' && Number.isFinite(s.sessionDebtCollected)) {
        lifetimeDebt += s.sessionDebtCollected;
      }
      lifetimeDebtQr += Number(s.sessionDebtQr ?? 0);
    }
    let dayCash = 0;
    for (const sale of cajaSales) {
      if (sale.cashSessionId && lifetimeIds.has(sale.cashSessionId)) continue;
      for (const p of sale.payments ?? []) {
        if (p.method === 'CASH') dayCash += Number(p.amount ?? 0);
      }
    }
    const cashRevenue = round2(lifetimeCash + dayCash);
    const totalDebtCollected = round2(lifetimeDebt);
    const expectedCash = hasSession
      ? round2(openingCash + cashRevenue + totalDebtCollected - totalWithdrawn)
      : null;
    const rawDifference = (hasSession && allClosed && closingCash !== null && expectedCash !== null)
      ? snapZero(round2(closingCash - expectedCash))
      : null;
    const reconciliations = hasSession
      ? cajaSessions
          .filter((s) => s.status === 'CLOSED' && s.reconciliationAmount != null && Number.isFinite(Number(s.reconciliationAmount)))
          .map((s) => ({
            sessionId: s.id,
            amount: snapZero(round2(Number(s.reconciliationAmount))),
            note: s.reconciliationNote ?? '',
            reconciledAt: s.reconciledAt ?? null,
            reconciledBy: s.reconciledBy?.username ?? null,
          }))
      : [];
    const reconciliationAmount = reconciliations.length
      ? snapZero(round2(reconciliations.reduce((acc, r) => acc + r.amount, 0)))
      : 0;
    const difference = rawDifference !== null
      ? snapZero(round2(rawDifference + reconciliationAmount))
      : null;
    const openedDates = hasSession
      ? cajaSessions
          .map((s) => (s.openedAt ? new Date(s.openedAt) : null))
          .filter((d) => d !== null && !Number.isNaN(d.getTime()))
          .map((d) => /** @type {Date} */ (d).toLocaleDateString('sv-SE', { timeZone: AR_TZ }))
          .sort()
      : [];
    const openedDateFrom = openedDates[0] ?? null;
    const openedDateTo = openedDates[openedDates.length - 1] ?? null;

    const products = Array.from(productsMap.values())
      .map((p) => {
        const profit = round2(p.revenue - p.cost);
        const margin = p.revenue > 0 ? round2((profit / p.revenue) * 100) : 0;
        return {
          ...p,
          grossProfit: profit,
          marginPercent: margin,
        };
      })
      .sort((a, b) => b.revenue - a.revenue);

    const cashInTotal = round2(
      (byMethod.CASH?.total ?? 0) +
      (byMethod.CARD?.total ?? 0) +
      (byMethod.QR?.total ?? 0) +
      (byMethod.TRANSFER?.total ?? 0)
    );
    const creditTotal = round2(byMethod.ACCOUNT?.total ?? 0);

    return {
      key,
      label: sourceLabel(key),
      salesCount: cajaSales.length,
      totalRevenue,
      grossProfit,
      marginPercent,
      estimatedCost: round2(estimatedCost),
      uncostedRevenue: round2(uncostedRevenue),
      averageTicket,
      minorista: {
        count: minoristaCount,
        total: round2(minoristaTotal),
        percent: totalRevenue > 0 ? round2((minoristaTotal / totalRevenue) * 100) : 0,
      },
      mayorista: {
        count: mayoristaCount,
        total: round2(mayoristaTotal),
        percent: totalRevenue > 0 ? round2((mayoristaTotal / totalRevenue) * 100) : 0,
      },
      byMethod,
      cashInTotal,
      creditTotal,
      session: hasSession
        ? {
            status: sessionStatus,
            cajeroName,
            openingCash: round2(openingCash),
            closingCash: closingCash !== null ? round2(closingCash) : null,
            cashRevenue,
            totalDebtCollected,
            totalDebtQr: round2(lifetimeDebtQr),
            totalWithdrawn: round2(totalWithdrawn),
            expectedCash,
            rawDifference,
            reconciliationAmount,
            reconciliations,
            openedDateFrom,
            openedDateTo,
            difference,
          }
        : null,
      products,
    };
  });

  const totalRevenue = round2(cajas.reduce((acc, c) => acc + c.totalRevenue, 0));
  const totalCost = round2(cajas.reduce((acc, c) => acc + (c.totalRevenue - c.grossProfit), 0));
  const grossProfit = round2(totalRevenue - totalCost);
  const salesCount = cajas.reduce((acc, c) => acc + c.salesCount, 0);
  const averageTicket = salesCount > 0 ? round2(totalRevenue / salesCount) : 0;
  const marginPercent = totalRevenue > 0 ? round2((grossProfit / totalRevenue) * 100) : 0;

  const totalMinorista = round2(cajas.reduce((acc, c) => acc + c.minorista.total, 0));
  const totalMayorista = round2(cajas.reduce((acc, c) => acc + c.mayorista.total, 0));
  const totalCashIn = round2(cajas.reduce((acc, c) => acc + c.cashInTotal, 0));
  const totalCredit = round2(cajas.reduce((acc, c) => acc + c.creditTotal, 0));

  /** @type {Record<string, { total: number; count: number }>} */
  const totalByMethod = {
    CASH: { total: 0, count: 0 },
    CARD: { total: 0, count: 0 },
    QR: { total: 0, count: 0 },
    TRANSFER: { total: 0, count: 0 },
    ACCOUNT: { total: 0, count: 0 },
  };

  for (const c of cajas) {
    for (const [m, data] of Object.entries(c.byMethod)) {
      if (!totalByMethod[m]) totalByMethod[m] = { total: 0, count: 0 };
      totalByMethod[m].total = round2(totalByMethod[m].total + data.total);
      totalByMethod[m].count += data.count;
    }
  }

  return {
    cajas,
    totalRevenue,
    grossProfit,
    marginPercent,
    estimatedCost: round2(cajas.reduce((acc, c) => acc + c.estimatedCost, 0)),
    uncostedRevenue: round2(cajas.reduce((acc, c) => acc + c.uncostedRevenue, 0)),
    salesCount,
    averageTicket,
    totalMinorista,
    totalMayorista,
    totalCashIn,
    totalCredit,
    totalByMethod,
  };
}

/**
 * Resumen de las ventas que SI generaron comprobante emitido.
 * @param {ReportSale[]} sales
 * @param {string} isoDate
 * @param {string} businessName
 */
export function buildDetailedCsv(sales, isoDate, businessName) {
  /** @type {Array<{ sale: ReportSale; doc: ReportDocument }>} */
  const documented = [];
  for (const sale of sales) {
    const doc = issuedDoc(sale);
    if (doc) documented.push({ sale, doc });
  }

  const lines = [
    row([businessName]),
    row(['Resumen detallado del dia', plainDate(isoDate)]),
    row(['Caja', 'Local']),
  ];

  // Sin delegacion de claves los CAE los genera el adapter fake. El archivo lo
  // avisa arriba de todo para que nadie lo mande al contador como valido.
  if (documented.some((e) => e.doc.isMock)) {
    lines.push(row(['ATENCION', 'Contiene comprobantes SIMULADOS, sin validez fiscal. Ver columna Origen.']));
  }

  lines.push('');
  lines.push(
    row(['Comprobante', 'Tipo', 'Punto de venta', 'Numero', 'Fecha', 'Hora', 'Ticket', 'CAE', 'Vto CAE', 'Total', 'Origen']),
  );

  let total = 0;
  for (const { sale, doc } of documented) {
    total += Number(doc.importeTotal);
    lines.push(
      row([
        docNumber(doc),
        doc.type,
        doc.puntoDeVenta,
        doc.numero ?? '',
        arDate(doc.createdAt),
        arTime(doc.createdAt),
        sale.orderNumber,
        doc.cae ?? '',
        doc.caeVto ? plainDate(doc.caeVto) : '',
        money(doc.importeTotal),
        doc.isMock ? 'SIMULADO' : 'REAL',
      ]),
    );
  }

  lines.push('');
  lines.push(row(['TOTAL', '', '', '', '', '', '', '', '', money(total), '']));
  lines.push(row(['Comprobantes', documented.length]));

  // Intentos fallidos: quedan afuera del total, pero hay que poder verlos.
  const failed = sales.filter((s) => !issuedDoc(s) && s.invoices.length > 0);
  if (failed.length > 0) {
    lines.push('');
    lines.push(row(['PENDIENTES — no se pudo emitir el comprobante']));
    lines.push(row(['Ticket', 'Hora', 'Total', 'Motivo']));
    for (const sale of failed) {
      const last = sale.invoices[sale.invoices.length - 1];
      lines.push(row([sale.orderNumber, arTime(sale.createdAt), money(sale.total), last?.arcaErrorMsg ?? 'Sin detalle']));
    }
  }

  return lines.join('\n');
}
