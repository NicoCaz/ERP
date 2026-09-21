/**
 * Utilidades de fecha para el backend.
 */

/**
 * Retorna el final del día (23:59:59.999 UTC) para una fecha dada (YYYY-MM-DD o ISO).
 */
export function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

/**
 * Parsea YYYY-MM-DD como medianoche local, evitando el corrimiento de UTC.
 */
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}
