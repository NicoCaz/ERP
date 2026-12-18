export interface CashEmployeeOption {
	id: string;
	name: string;
	isActive: boolean;
}

export function normalizeCashEmployeeName(raw: string): string {
	return raw.trim().replace(/\s+/g, ' ');
}

export function validateCashEmployeeName(raw: string): string | null {
	const name = normalizeCashEmployeeName(raw);
	if (name.length < 2) return 'El nombre debe tener al menos 2 caracteres.';
	if (name.length > 60) return 'El nombre no puede superar los 60 caracteres.';
	return null;
}

export function mergeEmployeeFilterOptions(
	employees: Pick<CashEmployeeOption, 'name' | 'isActive'>[],
	historicalPayees: string[]
): string[] {
	const seen = new Set<string>();
	const result: string[] = [];

	const add = (name: string) => {
		const normalized = normalizeCashEmployeeName(name);
		if (!normalized) return;
		const key = normalized.toLowerCase();
		if (seen.has(key)) return;
		seen.add(key);
		result.push(normalized);
	};

	for (const emp of employees) {
		if (emp.isActive) add(emp.name);
	}
	for (const emp of employees) {
		if (!emp.isActive) add(emp.name);
	}
	for (const payee of historicalPayees) {
		add(payee);
	}
	return result;
}

export function buildSalaryDescription(payee: string, motivo: string): string {
	return `Pago diario — ${payee} — ${motivo}`;
}

export function renameSalaryDescription(description: string, oldName: string, newName: string): string {
	const oldPrefix = `Pago diario — ${oldName} — `;
	if (!description.startsWith(oldPrefix)) return description;
	return `Pago diario — ${newName} — ${description.slice(oldPrefix.length)}`;
}
