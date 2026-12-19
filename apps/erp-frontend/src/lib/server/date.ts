/**
 * Utilidades de fecha para el backend.
 */
import { isIsoDate } from '$lib/pos-invoicing';
import { BusinessError } from './catalog';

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

/**
 * Calendar date (YYYY-MM-DD) stored as UTC noon: read back in America/Argentina/Buenos_Aires
 * (UTC−3) or as UTC it is still the same day, so it never shifts ±1 day. Invalid calendar
 * dates (2026-02-31) throw a 400 BusinessError.
 */
export function parseCivilDate(dateStr: string): Date {
  if (!isIsoDate(dateStr)) throw new BusinessError('Fecha inválida.', 400, 'INVALID_DATE');
  return new Date(`${dateStr}T12:00:00.000Z`);
}
