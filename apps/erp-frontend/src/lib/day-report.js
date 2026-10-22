/**
 * Resumenes diarios de caja: totales para el ticket del dia y CSV detallado de
 * comprobantes. Puro: recibe las ventas ya consultadas, asi se puede verificar
 * sin base (`node scripts/check-day-report.mjs`).
 *
 * JS + JSDoc por lo mismo que pos-invoicing.js: checkJs lo tipa igual que .ts y
 * node lo ejecuta sin loader.
 *
 * @typedef {{ name?: string | null }} ReportProduct
 * @typedef {{ quantity: number; description?: string | null; product?: ReportProduct | null }} ReportItem
 * @typedef {{ method: string; amount: string | number; surcharge: string | number }} ReportPayment
 * @typedef {{
 *   status: string; type: string; puntoDeVenta: number; numero: number | null;
 *   cae: string | null; caeVto: Date | string | null; importeTotal: string | number;
 *   isMock: boolean; arcaErrorMsg: string | null; createdAt: Date | string;
 * }} ReportDocument
 * @typedef {{
 *   orderNumber: number; createdAt: Date | string; total: string | number;
 *   channel: string; cashSessionId: string | null;
 *   cashSession?: { cajaNumber?: number | null; channel?: string | null } | null;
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
    for (const p of groupSales.flatMap((s) => s.payments)) {
      groupByMethod[p.method] = round2((groupByMethod[p.method] ?? 0) + Number(p.amount));
      groupSurcharge += Number(p.surcharge);
    }
    return {
      count: groupSales.length,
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
