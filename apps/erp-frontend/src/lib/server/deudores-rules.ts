/**
 * Reglas puras de deudores y envases: validación del contrato DebtorAction y permisos.
 * Sin imports de $env/$app ni DB: corre directo bajo `node --test`.
 */
import { z } from 'zod';
import { hasExactCents, toCents } from '../checkout-guards.ts';
import { MAX_CASH_AMOUNT } from '../cash-session-guards.ts';
import type { DebtorAction } from '../deudores.ts';

const MAX_CENTS = toCents(MAX_CASH_AMOUNT); // numeric(12,2): 9.999.999.999,99
const MAX_CONTAINERS = 10_000;

const uuid = z.string().uuid('Clave de operación inválida.');
const note = z.string().trim().min(3, 'Indicá una nota (mínimo 3 letras).').max(500, 'La nota es demasiado larga.');
const clientId = z.string().uuid('Elegí un cliente válido.');
const optionalText = (max: number, message: string) =>
	z
		.string()
		.trim()
		.max(max, message)
		.optional()
		.transform((v) => v || undefined);

const isoDate = z.string().refine((v) => {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
	const d = new Date(`${v}T00:00:00Z`);
	return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, 'La fecha debe tener formato AAAA-MM-DD.');

/** Importe con signo, centavos exactos, dentro de numeric(12,2). */
const cents = (opts: { positive?: boolean; nonZero?: boolean }) =>
	z.number({ invalid_type_error: 'Ingresá un importe válido.' }).refine((v) => {
		if (!hasExactCents(v) || Math.abs(toCents(v)) > MAX_CENTS) return false;
		if (opts.positive) return toCents(v) >= 1;
		if (opts.nonZero) return toCents(v) !== 0;
		return true;
	}, opts.positive ? 'El importe debe ser mayor a 0, con hasta 2 decimales.' : 'Importe inválido: distinto de 0, con hasta 2 decimales.');

const container = z.object({
	kind: z.enum(['BOTTLE', 'CRATE'], { errorMap: () => ({ message: 'Tipo de envase inválido.' }) }),
	label: z.string().trim().min(1, 'Indicá el envase.').max(60, 'Nombre de envase demasiado largo.'),
	quantity: z
		.number({ invalid_type_error: 'Cantidad inválida.' })
		.int('La cantidad debe ser entera.')
		.refine((v) => v !== 0 && Math.abs(v) <= MAX_CONTAINERS, 'La cantidad debe ser distinta de 0.')
});

const base = {
	clientRequestId: uuid,
	sessionId: z.string().uuid('Sesión de caja inválida.').optional(),
	cajaNumber: z.number().int().min(1).max(4).optional()
};

const actionSchema = z.discriminatedUnion('action', [
	z.object({
		...base,
		action: z.literal('CREATE'),
		name: z.string().trim().min(2, 'Indicá el nombre del cliente.').max(80, 'Nombre demasiado largo.'),
		alias: optionalText(40, 'Alias demasiado largo.'),
		phone: optionalText(30, 'Teléfono demasiado largo.')
	}),
	z.object({ ...base, action: z.literal('CHARGE'), clientId, amount: cents({ positive: true }), note, dueDate: isoDate.optional() }),
	z.object({ ...base, action: z.literal('CONTAINER'), clientId, container, note }),
	z.object({ ...base, action: z.literal('ADJUST'), clientId, amount: cents({ nonZero: true }), note }),
	z.object({
		...base,
		action: z.literal('STATUS'),
		clientId,
		uncollectible: z.boolean(),
		dueDate: isoDate.nullable(),
		note
	}),
	z.object({
		...base,
		action: z.literal('IMPORT'),
		clientId,
		importKey: z.string().trim().min(1, 'Falta la clave de importación.').max(200),
		amount: cents({}),
		container: container.optional(),
		uncollectible: z.boolean(),
		note
	})
]).superRefine((a, ctx) => {
	if (a.action === 'IMPORT' && toCents(a.amount) === 0 && !a.container && !a.uncollectible) {
		ctx.addIssue({ code: 'custom', message: 'La fila importada no tiene saldo, envases ni estado.' });
	}
});

export function parseDebtorAction(body: unknown): { ok: true; action: DebtorAction } | { ok: false; message: string } {
	const parsed = actionSchema.safeParse(body);
	if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' };
	return { ok: true, action: parsed.data as DebtorAction };
}

/** Caja Local solo da de alta, carga deuda y mueve envases; correcciones, estado e importación son de administración. */
export function isPosAction(action: DebtorAction['action']): boolean {
	return action === 'CREATE' || action === 'CHARGE' || action === 'CONTAINER';
}

/** Tipo y monto en centavos que una acción deja en AccountTransaction (null = no toca dinero). */
export function ledgerEntryOf(a: DebtorAction): { type: 'CHARGE' | 'ADJUSTMENT'; cents: number } | null {
	switch (a.action) {
		case 'CHARGE':
			return { type: 'CHARGE', cents: toCents(a.amount) };
		case 'ADJUST':
		case 'IMPORT':
			return { type: 'ADJUSTMENT', cents: toCents(a.amount) };
		case 'STATUS':
			return { type: 'ADJUSTMENT', cents: 0 };
		default:
			return null;
	}
}

/**
 * Huella canónica de todo lo que la acción pide (sin clave, sesión ni caja). Un reintento con la
 * misma clave solo se acepta si la huella coincide: cualquier campo cambiado es conflicto.
 * Los textos ya vienen recortados por parseDebtorAction; los importes van en centavos.
 */
export function fingerprintOf(a: DebtorAction): string {
	const { clientRequestId: _k, sessionId: _s, cajaNumber: _c, ...rest } = a;
	const canonical = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(canonical);
		if (v && typeof v === 'object') {
			return Object.fromEntries(
				Object.entries(v)
					.filter(([, x]) => x !== undefined)
					.sort(([x], [y]) => (x < y ? -1 : 1))
					.map(([k, x]) => [k, k === 'amount' ? toCents(x as number) : canonical(x)])
			);
		}
		return v;
	};
	return JSON.stringify(canonical(rest));
}

/** Texto del asiento para un cambio de estado: queda en el historial auditado. */
export function statusNote(a: { uncollectible: boolean; dueDate: string | null; note: string }): string {
	const parts = [a.uncollectible ? 'Incobrable' : 'Cobrable', a.dueDate ? `vence ${a.dueDate}` : 'sin vencimiento'];
	return `Estado: ${parts.join(', ')}. ${a.note.trim()}`;
}
