import test from 'node:test';
import assert from 'node:assert/strict';
import { SubmitKey } from './submit-key.ts';

const store = new Map<string, string>();
const page = { pathname: '/gastos' };
Object.defineProperty(globalThis, 'location', { value: page });
Object.defineProperty(globalThis, 'sessionStorage', {
	value: {
		getItem: (k: string) => store.get(k) ?? null,
		setItem: (k: string, v: string) => store.set(k, v),
		removeItem: (k: string) => store.delete(k)
	}
});
test.beforeEach(() => store.clear());

function submit(guard: SubmitKey, fields: Record<string, string>): string {
	const formData = new FormData();
	for (const [name, value] of Object.entries(fields)) formData.set(name, value);
	guard.attach(formData);
	return String(formData.get('submitKey'));
}

test('a retry after an unknown outcome or a rejection keeps its key', () => {
	const guard = new SubmitKey();
	const key = submit(guard, { amount: '10' });
	guard.settle({ type: 'error', status: 500 });
	assert.equal(submit(guard, { amount: '10' }), key);
	guard.settle({ type: 'failure', status: 400 });
	assert.equal(submit(guard, { amount: '10' }), key);
});

test('changed data, a saved form and an "already saved" answer start a new key', () => {
	const guard = new SubmitKey();
	const keys = [submit(guard, { amount: '10' }), submit(guard, { amount: '20' })];
	for (const result of [{ type: 'success' }, { type: 'redirect' }, { type: 'failure', status: 409 }]) {
		guard.settle(result);
		keys.push(submit(guard, { amount: '20' }));
	}
	assert.equal(new Set(keys).size, keys.length);
});

test('confirming a repeated purchase is still the same submit', () => {
	const guard = new SubmitKey();
	const key = submit(guard, { items: '[]' });
	guard.settle({ type: 'failure', status: 409, data: { repeated: { reference: '' } } });
	assert.equal(submit(guard, { items: '[]', repeat: 'yes' }), key);
});

test('the key survives leaving the page, and another page never shares it', () => {
	const key = submit(new SubmitKey(), { amount: '10' });
	assert.equal(submit(new SubmitKey(), { amount: '10' }), key);
	page.pathname = '/clientes/2';
	assert.notEqual(submit(new SubmitKey(), { amount: '10' }), key);
	page.pathname = '/gastos';
});
