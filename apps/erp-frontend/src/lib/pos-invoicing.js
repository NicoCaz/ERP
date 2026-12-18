/**
 * Reglas de comprobante y ventanas de dia del POS. Puras, sin dependencias:
 * corren en el servidor (fuente de verdad) y en la UI (para saber que mostrar).
 *
 * JS + JSDoc a proposito: el tsconfig tiene checkJs, asi que tipa igual que .ts,
 * y ademas node lo puede ejecutar sin loader -> `node scripts/check-pos-invoicing.mjs`.
 */

/**
 * Tarjeta o QR con monto: los unicos cobros que obligan comprobante.
 * @param {ReadonlyArray<{ method: string; amount: string | number }>} payments
 * @returns {boolean}
 */
export function hasElectronicPayment(payments) {
  return payments.some((p) => (p.method === 'CARD' || p.method === 'QR') && Number(p.amount) > 0);
}

/**
 * Regla unica del negocio: solo se factura tarjeta, QR y el efectivo que el
 * operador elija.
 * - 'always': entro tarjeta o QR -> comprobante obligatorio, el operador no puede sacarlo.
 * - 'optional': efectivo puro -> decide el operador.
 * - 'never': entro transferencia o cuenta corriente (sin tarjeta/QR) -> no se factura.
 *
 * @param {ReadonlyArray<{ method: string; amount: string | number }>} payments
 * @returns {'always' | 'optional' | 'never'}
 */
export function invoiceMode(payments) {
  if (hasElectronicPayment(payments)) return 'always';
  return payments.every((p) => p.method === 'CASH' || Number(p.amount) <= 0) ? 'optional' : 'never';
}

/**
 * Evaluada del lado del servidor, en toda venta (caja local, distribuidora y
 * pedidos del backoffice).
 *
 * @param {ReadonlyArray<{ method: string; amount: string | number }>} payments
 * @param {boolean | undefined} requestedByOperator
 * @returns {boolean}
 */
export function shouldEmitInvoice(payments, requestedByOperator) {
  const mode = invoiceMode(payments);
  return mode === 'always' || (mode === 'optional' && requestedByOperator === true);
}

/**
 * Argentina no aplica DST desde 2009, asi que el offset es fijo -03:00.
 * ponytail: offset constante; si algun dia vuelve el horario de verano, cambiar
 * por Intl.DateTimeFormat con timeZone America/Argentina/Buenos_Aires.
 */
const AR_UTC_OFFSET_HOURS = 3;

/**
 * YYYY-MM-DD that is a real calendar date (rejects 2026-02-31 via a Date.UTC round trip).
 * @param {string} value
 */
export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === value;
}

/**
 * Whole days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier.
 * @param {string} from
 * @param {string} to
 * @returns {number}
 */
export function daysBetweenIso(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Ventana [from, to) en UTC que cubre un dia calendario argentino. Los
 * timestamps de la base son naive escritos por now() en un contenedor sin TZ
 * (= UTC), asi que un dia local arranca a las 03:00 UTC.
 *
 * @param {string} isoDate YYYY-MM-DD
 * @returns {{ from: Date; to: Date }}
 */
export function argentineDayRangeUtc(isoDate) {
  if (!isIsoDate(isoDate)) throw new Error(`Fecha invalida: ${isoDate}`);
  const [y, m, d] = isoDate.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1, d, AR_UTC_OFFSET_HOURS, 0, 0, 0));
  return { from, to: new Date(from.getTime() + 24 * 60 * 60 * 1000) };
}

/**
 * @param {Date} [now]
 * @returns {string} YYYY-MM-DD del dia argentino en curso
 */
export function todayInArgentina(now = new Date()) {
  return new Date(now.getTime() - AR_UTC_OFFSET_HOURS * 60 * 60 * 1000).toISOString().slice(0, 10);
}
