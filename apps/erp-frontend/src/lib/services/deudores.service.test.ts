import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Debtor } from '../deudores.ts';
import { accountGroups, containerStatus, debtorService } from './deudores.service.ts';

test('dashboard separates overdue collectible debt, credits and bad debt in whole cents', () => {
	const base: Debtor = {
		id: 'test', name: 'Test', alias: null, phone: null, balance: 0, containers: [],
		dueDate: '2026-12-18', uncollectible: false
	};
	const groups = accountGroups([
		{ ...base, balance: 0.1 },
		{ ...base, balance: 0.2, dueDate: '2026-12-19' },
		{ ...base, balance: 30, uncollectible: true },
		{ ...base, balance: -2.01 },
		{ ...base, containers: [{ kind: 'CRATE', label: 'Test', quantity: -2 }] }
	], '2026-12-19');
	assert.deepEqual(groups.map(g => [g.title, g.clients.length, g.total]), [
		['Por cobrar', 2, 0.3], ['Vencidas', 1, 0.1], ['A favor', 1, 2.01], ['Incobrables', 1, 30]
	]);
});

test('partial, full and extra returns preserve the direction of a container balance', () => {
	assert.equal(containerStatus(2 - 1), '1 pendiente');
	assert.equal(containerStatus(2 - 2), 'Sin pendientes');
	assert.equal(containerStatus(2 - 3), '1 a favor del cliente');
});

test('register searches, details and signed returns use the local API and pinned session', async t => {
	const register = { sessionId: 'session', cajaNumber: 2 };
	const api = debtorService(register);
	const calls: [string, unknown][] = [];
	t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
		calls.push([url, options.body ? JSON.parse(String(options.body)) : null]);
		return Response.json(options.body ? { clientId: 'test' } : []);
	});
	const action = {
		action: 'CONTAINER', container: { kind: 'BOTTLE', label: 'Test', quantity: -2 },
		clientId: 'test', clientRequestId: 'retry', note: 'Test'
	} as const;
	await api.search(' A+B ');
	await api.detail('test');
	await api.save(action);
	assert.deepEqual(calls, [
		['/caja/api/deudores?q=A%2BB', null],
		['/caja/api/deudores?clientId=test', null],
		['/caja/api/deudores', { ...action, ...register }]
	]);
});

test('admin corrections use the admin endpoint without cash and propagate server errors', async t => {
	const action = { action: 'ADJUST', clientId: 'test', clientRequestId: 'retry', note: 'Test', amount: -5.5 } as const;
	const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
		Response.json({ message: 'Invalid adjustment' }, { status: 400 }));
	await assert.rejects(debtorService().save(action), /Invalid adjustment/);
	const [url, options] = fetchMock.mock.calls[0].arguments;
	assert.equal(url, '/api/deudores');
	assert.equal(options?.method, 'POST');
	assert.deepEqual(JSON.parse(String(options?.body)), action);
});
