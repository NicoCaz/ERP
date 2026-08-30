/**
 * Reglas de comprobante y ventanas de dia del POS. Puras, sin dependencias:
 * corren en el servidor (fuente de verdad) y en la UI (para saber que mostrar).
 *
 * JS + JSDoc a proposito: el tsconfig tiene checkJs, asi que tipa igual que .ts,
 * y ademas node lo puede ejecutar sin loader -> `node scripts/check-pos-invoicing.mjs`.
 */

/**
 * Todo cobro que no sea efectivo obliga comprobante.
 * @param {ReadonlyArray<{ method: string; amount: string | number }>} payments
 * @returns {boolean}
 */
export function hasElectronicPayment(payments) {
  return payments.some((p) => p.method !== 'CASH' && Number(p.amount) > 0);
}

/**
 * Regla unica del negocio, evaluada del lado del servidor: si entro algo que no
 * es efectivo el comprobante es obligatorio y el pedido del operador no puede
 * desactivarlo. Con efectivo puro queda a criterio del operador.
 *
 * @param {ReadonlyArray<{ method: string; amount: string | number }>} payments
 * @param {boolean | undefined} requestedByOperator
 * @returns {boolean}
 */
export function shouldEmitInvoice(payments, requestedByOperator) {
  return hasElectronicPayment(payments) || requestedByOperator === true;
}

/**
 * Argentina no aplica DST desde 2009, asi que el offset es fijo -03:00.
 * ponytail: offset constante; si algun dia vuelve el horario de verano, cambiar
 * por Intl.DateTimeFormat con timeZone America/Argentina/Buenos_Aires.
 */
const AR_UTC_OFFSET_HOURS = 3;

/** @param {string} value */
export function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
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
