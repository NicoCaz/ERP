/**
 * Armado de los resumenes diarios de caja en CSV. Puro: recibe las ventas ya
 * consultadas y devuelve texto, asi se puede verificar sin base
 * (`node scripts/check-day-report.mjs`).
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
 *   items: ReportItem[]; payments: ReportPayment[]; invoices: ReportDocument[];
 * }} ReportSale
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
 * @param {ReportSale} sale
 * @param {string} method
 */
function paidBy(sale, method) {
  return sale.payments.filter((p) => p.method === method).reduce((sum, p) => sum + Number(p.amount), 0);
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

/** @param {ReportSale} sale */
function itemDetail(sale) {
  return sale.items.map((i) => `${i.description || i.product?.name || 'Item'} x${i.quantity}`).join(' | ');
}

/**
 * Resumen de TODAS las ventas del dia.
 * @param {ReportSale[]} sales
 * @param {string} isoDate
 * @param {string} businessName
 */
export function buildAllSalesCsv(sales, isoDate, businessName) {
  const lines = [
    row([businessName]),
    row(['Resumen del dia', plainDate(isoDate)]),
    row(['Caja', 'Local']),
    '',
    row(['Ticket', 'Hora', 'Items', 'Detalle', 'Efectivo', 'Tarjeta', 'QR', 'Recargo', 'Total', 'Cobrado', 'Comprobante']),
  ];

  const totals = { cash: 0, card: 0, qr: 0, surcharge: 0, total: 0, charged: 0, withDoc: 0 };

  for (const sale of sales) {
    const cash = paidBy(sale, 'CASH');
    const card = paidBy(sale, 'CARD');
    const qr = paidBy(sale, 'QR');
    const surcharge = sale.payments.reduce((sum, p) => sum + Number(p.surcharge), 0);
    const charged = sale.payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const doc = issuedDoc(sale);

    totals.cash += cash;
    totals.card += card;
    totals.qr += qr;
    totals.surcharge += surcharge;
    totals.total += Number(sale.total);
    totals.charged += charged;
    if (doc) totals.withDoc += 1;

    lines.push(
      row([
        sale.orderNumber,
        arTime(sale.createdAt),
        sale.items.reduce((n, i) => n + i.quantity, 0),
        itemDetail(sale),
        money(cash),
        money(card),
        money(qr),
        money(surcharge),
        money(sale.total),
        money(charged),
        doc ? docNumber(doc) : sale.invoices.length > 0 ? 'PENDIENTE' : '',
      ]),
    );
  }

  lines.push('');
  lines.push(
    row([
      'TOTALES', '', '', '',
      money(totals.cash), money(totals.card), money(totals.qr),
      money(totals.surcharge), money(totals.total), money(totals.charged), '',
    ]),
  );
  lines.push('');
  lines.push(row(['Ventas', sales.length]));
  lines.push(row(['Con comprobante', totals.withDoc]));
  lines.push(row(['Sin comprobante', sales.length - totals.withDoc]));

  return lines.join('\n');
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
