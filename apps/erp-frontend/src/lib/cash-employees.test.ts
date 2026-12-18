import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	normalizeCashEmployeeName,
	validateCashEmployeeName,
	mergeEmployeeFilterOptions,
	buildSalaryDescription,
	renameSalaryDescription
} from './cash-employees.ts';

describe('cash-employees helpers', () => {
	it('normalizes whitespace around and inside employee names', () => {
		assert.equal(normalizeCashEmployeeName('  Jero  '), 'Jero');
		assert.equal(normalizeCashEmployeeName('  Tomás   Prueba  '), 'Tomás Prueba');
	});

	it('validates employee name length', () => {
		assert.ok(validateCashEmployeeName(''));
		assert.ok(validateCashEmployeeName(' A '));
		assert.ok(validateCashEmployeeName('a'.repeat(61)));
		assert.equal(validateCashEmployeeName('Jero'), null);
		assert.equal(validateCashEmployeeName('Prueba'), null);
	});

	it('merges managed employees and historical payees without duplicates', () => {
		const merged = mergeEmployeeFilterOptions(
			[
				{ name: 'Maxi', isActive: true },
				{ name: 'Jero', isActive: true },
				{ name: 'Prueba', isActive: false }
			],
			['Jero', 'Viejo', 'Maxi']
		);
		assert.deepEqual(merged, ['Maxi', 'Jero', 'Prueba', 'Viejo']);
	});

	it('builds and renames salary descriptions cleanly', () => {
		const desc = buildSalaryDescription('Gero', 'jornal del sábado');
		assert.equal(desc, 'Pago diario — Gero — jornal del sábado');
		assert.equal(
			renameSalaryDescription(desc, 'Gero', 'Jero'),
			'Pago diario — Jero — jornal del sábado'
		);
		assert.equal(
			renameSalaryDescription('Otro motivo cualquiera', 'Gero', 'Jero'),
			'Otro motivo cualquiera'
		);
	});
});
