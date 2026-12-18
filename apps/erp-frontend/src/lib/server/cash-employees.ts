import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';
import { normalizeCashEmployeeName, validateCashEmployeeName } from '$lib/cash-employees';

function isUniqueViolation(err: unknown): boolean {
	if (!err || typeof err !== 'object') return false;
	const code = (err as { code?: string; cause?: { code?: string } }).code
		?? (err as { cause?: { code?: string } }).cause?.code;
	return code === '23505';
}

export const cashEmployeeService = {
	async list(opts: { activeOnly?: boolean } = {}) {
		return db
			.select()
			.from(schema.cashEmployees)
			.where(opts.activeOnly ? eq(schema.cashEmployees.isActive, true) : undefined)
			.orderBy(desc(schema.cashEmployees.isActive), asc(schema.cashEmployees.name));
	},

	async findActiveByName(rawName: string) {
		const name = normalizeCashEmployeeName(rawName);
		if (!name) return null;
		const [employee] = await db
			.select()
			.from(schema.cashEmployees)
			.where(
				and(
					eq(schema.cashEmployees.isActive, true),
					sql`lower(${schema.cashEmployees.name}) = lower(${name})`
				)
			)
			.limit(1);
		return employee ?? null;
	},

	async create(rawName: string) {
		const error = validateCashEmployeeName(rawName);
		if (error) throw new BusinessError(error, 400, 'INVALID_EMPLOYEE_NAME');
		const name = normalizeCashEmployeeName(rawName);

		const [existing] = await db
			.select({ id: schema.cashEmployees.id })
			.from(schema.cashEmployees)
			.where(sql`lower(${schema.cashEmployees.name}) = lower(${name})`)
			.limit(1);
		if (existing) {
			throw new BusinessError('Ya existe un empleado con ese nombre.', 409, 'DUPLICATE_EMPLOYEE');
		}

		try {
			const [created] = await db
				.insert(schema.cashEmployees)
				.values({ name, isActive: true })
				.returning();
			return created;
		} catch (err) {
			if (isUniqueViolation(err)) {
				throw new BusinessError('Ya existe un empleado con ese nombre.', 409, 'DUPLICATE_EMPLOYEE');
			}
			throw err;
		}
	},

	async rename(id: string, rawName: string) {
		const error = validateCashEmployeeName(rawName);
		if (error) throw new BusinessError(error, 400, 'INVALID_EMPLOYEE_NAME');
		const name = normalizeCashEmployeeName(rawName);

		return db.transaction(async (tx) => {
			const [existing] = await tx
				.select()
				.from(schema.cashEmployees)
				.where(eq(schema.cashEmployees.id, id))
				.limit(1)
				.for('update');
			if (!existing) {
				throw new BusinessError('Empleado no encontrado.', 404, 'EMPLOYEE_NOT_FOUND');
			}
			if (existing.name === name) return { employee: existing, previousName: existing.name };

			const [conflict] = await tx
				.select({ id: schema.cashEmployees.id })
				.from(schema.cashEmployees)
				.where(
					and(
						ne(schema.cashEmployees.id, id),
						sql`lower(${schema.cashEmployees.name}) = lower(${name})`
					)
				)
				.limit(1);
			if (conflict) {
				throw new BusinessError('Ya existe otro empleado con ese nombre.', 409, 'DUPLICATE_EMPLOYEE');
			}

			const now = new Date();
			let updated;
			try {
				[updated] = await tx
					.update(schema.cashEmployees)
					.set({ name, updatedAt: now })
					.where(eq(schema.cashEmployees.id, id))
					.returning();
			} catch (err) {
				if (isUniqueViolation(err)) {
					throw new BusinessError('Ya existe otro empleado con ese nombre.', 409, 'DUPLICATE_EMPLOYEE');
				}
				throw err;
			}

			const oldPrefix = `Pago diario — ${existing.name} — `;
			const newPrefix = `Pago diario — ${name} — `;

			await tx
				.update(schema.cashMovements)
				.set({
					payee: name,
					description: sql`CASE WHEN left(${schema.cashMovements.description}, char_length(${oldPrefix}::text)) = ${oldPrefix}::text THEN ${newPrefix}::text || substring(${schema.cashMovements.description} FROM char_length(${oldPrefix}::text) + 1) ELSE ${schema.cashMovements.description} END`,
					updatedAt: now
				})
				.where(
					and(
						eq(schema.cashMovements.type, 'SALARY'),
						eq(schema.cashMovements.payee, existing.name)
					)
				);

			await tx
				.update(schema.expenses)
				.set({
					description: sql`${newPrefix}::text || substring(${schema.expenses.description} FROM char_length(${oldPrefix}::text) + 1)`,
					updatedAt: now
				})
				.where(
					and(
						eq(schema.expenses.category, 'SALARIES'),
						sql`left(${schema.expenses.description}, char_length(${oldPrefix}::text)) = ${oldPrefix}::text`
					)
				);

			return { employee: updated, previousName: existing.name };
		});
	},

	async setActive(id: string, isActive: boolean) {
		const [updated] = await db
			.update(schema.cashEmployees)
			.set({ isActive, updatedAt: new Date() })
			.where(eq(schema.cashEmployees.id, id))
			.returning();
		if (!updated) {
			throw new BusinessError('Empleado no encontrado.', 404, 'EMPLOYEE_NOT_FOUND');
		}
		return updated;
	}
};
