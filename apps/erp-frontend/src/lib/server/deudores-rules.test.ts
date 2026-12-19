// Correr: node --test src/lib/server/deudores-rules.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprintOf, isPosAction, ledgerEntryOf, parseDebtorAction, statusNote } from './deudores-rules.ts';
import type { DebtorAction } from '../deudores.ts';

const REQ = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const parse = (body: Record<string, unknown>) => parseDebtorAction({ clientRequestId: REQ, ...body });
const act = (body: Record<string, unknown>): DebtorAction => {
	const r = parse(body);
	assert.ok(r.ok, JSON.stringify(r));
	return r.action;
};
const message = (body: Record<string, unknown>) => {
	const r = parse(body);
	assert.equal(r.ok, false);
	return (r as { message: string }).message;
};

describe('parseDebtorAction', () => {
	it('accepts every contract action and trims text', () => {
		const create = parse({ action: 'CREATE', name: '  Cliente  ', alias: ' ', phone: '' });
		assert.deepEqual(create, { ok: true, action: { clientRequestId: REQ, action: 'CREATE', name: 'Cliente', alias: undefined, phone: undefined } });
		assert.equal(parse({ action: 'CHARGE', clientId: CLIENT, amount: 10.5, note: 'Fiado', dueDate: '2026-12-31' }).ok, true);
		assert.equal(parse({ action: 'CONTAINER', clientId: CLIENT, container: { kind: 'CRATE', label: 'Cajón', quantity: -2 }, note: 'Devuelve' }).ok, true);
		assert.equal(parse({ action: 'ADJUST', clientId: CLIENT, amount: -3.25, note: 'Saldo a favor' }).ok, true);
		assert.equal(parse({ action: 'STATUS', clientId: CLIENT, uncollectible: true, dueDate: null, note: 'Sin contacto' }).ok, true);
		assert.equal(parse({ action: 'IMPORT', clientId: CLIENT, importKey: 'fila-7', amount: 0, uncollectible: false, container: { kind: 'BOTTLE', label: '1L', quantity: 3 }, note: 'Planilla' }).ok, true);
	});

	it('rejects non-cent, zero or negative charges', () => {
		assert.match(message({ action: 'CHARGE', clientId: CLIENT, amount: 1.005, note: 'Fiado' }), /mayor a 0/);
		assert.match(message({ action: 'CHARGE', clientId: CLIENT, amount: -5, note: 'Fiado' }), /mayor a 0/);
		assert.match(message({ action: 'ADJUST', clientId: CLIENT, amount: 0, note: 'Nada' }), /distinto de 0/);
		assert.match(message({ action: 'ADJUST', clientId: CLIENT, amount: 1e10, note: 'Enorme' }), /distinto de 0/);
		// Same ceiling as numeric(12,2) and MAX_CASH_AMOUNT.
		assert.equal(parse({ action: 'ADJUST', clientId: CLIENT, amount: -9_999_999_999.99, note: 'Tope' }).ok, true);
		assert.equal(parse({ action: 'CHARGE', clientId: CLIENT, amount: 9_999_999_999.99, note: 'Tope' }).ok, true);
	});

	it('rejects bad dates, containers, notes and empty imports', () => {
		assert.match(message({ action: 'CHARGE', clientId: CLIENT, amount: 1, note: 'Fiado', dueDate: '2026-02-30' }), /AAAA-MM-DD/);
		assert.match(message({ action: 'CONTAINER', clientId: CLIENT, container: { kind: 'CRATE', label: 'x', quantity: 0 }, note: 'Nada' }), /distinta de 0/);
		assert.match(message({ action: 'CONTAINER', clientId: CLIENT, container: { kind: 'CAN', label: 'x', quantity: 1 }, note: 'Nada' }), /Tipo de envase/);
		assert.match(message({ action: 'CONTAINER', clientId: CLIENT, container: { kind: 'CRATE', label: 'x', quantity: 1.5 }, note: 'Nada' }), /entera/);
		assert.match(message({ action: 'CHARGE', clientId: CLIENT, amount: 1, note: ' a ' }), /nota/);
		assert.match(message({ action: 'IMPORT', clientId: CLIENT, importKey: 'k', amount: 0, uncollectible: false, note: 'Planilla' }), /no tiene saldo/);
		assert.match(message({ action: 'CHARGE', clientId: 'x', amount: 1, note: 'Fiado' }), /cliente válido/);
		assert.equal(parseDebtorAction(null).ok, false);
		assert.equal(parseDebtorAction({ action: 'CHARGE', clientId: CLIENT, amount: 1, note: 'Fiado' }).ok, false);
	});
});

describe('permissions and ledger mapping', () => {
	it('lets the register only create, charge and move containers', () => {
		assert.deepEqual(
			(['CREATE', 'CHARGE', 'CONTAINER', 'ADJUST', 'STATUS', 'IMPORT'] as const).filter(isPosAction),
			['CREATE', 'CHARGE', 'CONTAINER']
		);
	});

	it('maps money actions to signed cents and keeps containers out of the ledger', () => {
		const action = act;
		assert.deepEqual(ledgerEntryOf(action({ action: 'CHARGE', clientId: CLIENT, amount: 0.1, note: 'Fiado' })), { type: 'CHARGE', cents: 10 });
		assert.deepEqual(ledgerEntryOf(action({ action: 'ADJUST', clientId: CLIENT, amount: -0.3, note: 'Crédito' })), { type: 'ADJUSTMENT', cents: -30 });
		assert.deepEqual(ledgerEntryOf(action({ action: 'STATUS', clientId: CLIENT, uncollectible: false, dueDate: null, note: 'Ok ok' })), { type: 'ADJUSTMENT', cents: 0 });
		assert.equal(ledgerEntryOf(action({ action: 'CONTAINER', clientId: CLIENT, container: { kind: 'CRATE', label: 'C', quantity: 1 }, note: 'Presta' })), null);
	});
});

describe('fingerprintOf', () => {
	const same = (x: Record<string, unknown>, y: Record<string, unknown>) => fingerprintOf(act(x)) === fingerprintOf(act(y));
	const charge = { action: 'CHARGE', clientId: CLIENT, amount: 12.3, note: 'Fiado', dueDate: '2026-12-31' };
	const imp = {
		action: 'IMPORT', clientId: CLIENT, importKey: 'fila-1', amount: 5, uncollectible: false, note: 'Planilla',
		container: { kind: 'BOTTLE', label: '1L', quantity: 2 }
	};

	it('ignores key, register, key order and surrounding spaces', () => {
		assert.equal(same(charge, { note: ' Fiado ', dueDate: '2026-12-31', amount: 12.30, clientId: CLIENT, action: 'CHARGE', sessionId: OTHER, cajaNumber: 2 }), true);
		assert.equal(same(imp, { ...imp, container: { quantity: 2, label: ' 1L ', kind: 'BOTTLE' } }), true);
	});

	it('changes with any requested field', () => {
		assert.equal(same(charge, { ...charge, amount: 12.31 }), false);
		assert.equal(same(charge, { ...charge, clientId: OTHER }), false);
		assert.equal(same(charge, { ...charge, note: 'Otra nota' }), false);
		assert.equal(same(charge, { ...charge, dueDate: '2027-01-01' }), false);
		assert.equal(same(charge, { ...charge, dueDate: undefined }), false);
		const status = { action: 'STATUS', clientId: CLIENT, uncollectible: false, dueDate: null, note: 'Revisado' };
		assert.equal(same(status, { ...status, uncollectible: true }), false);
		assert.equal(same(status, { ...status, dueDate: '2027-01-01' }), false);
		const create = { action: 'CREATE', name: 'Cliente', alias: 'ali', phone: '123' };
		assert.equal(same(create, { ...create, phone: '124' }), false);
		assert.equal(same(create, { ...create, phone: undefined }), false);
	});

	it('changes with import containers and status', () => {
		assert.equal(same(imp, { ...imp, container: { kind: 'BOTTLE', label: '1L', quantity: 3 } }), false);
		assert.equal(same(imp, { ...imp, container: { kind: 'CRATE', label: '1L', quantity: 2 } }), false);
		assert.equal(same(imp, { ...imp, container: { kind: 'BOTTLE', label: '2L', quantity: 2 } }), false);
		assert.equal(same(imp, { ...imp, container: undefined }), false);
		assert.equal(same(imp, { ...imp, uncollectible: true }), false);
		assert.equal(same(imp, { ...imp, importKey: 'fila-2' }), false);
	});

	it('never matches a different action with the same values', () => {
		assert.equal(same({ action: 'ADJUST', clientId: CLIENT, amount: 5, note: 'Planilla' }, { action: 'CHARGE', clientId: CLIENT, amount: 5, note: 'Planilla' }), false);
	});
});

it('statusNote records the new state in the audit trail', () => {
	assert.equal(statusNote({ uncollectible: true, dueDate: '2027-01-10', note: ' Mudado ' }), 'Estado: Incobrable, vence 2027-01-10. Mudado');
});
