import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

it('every office screen can be reached from the menu', () => {
	const linked = new Set([...read('./components/app-sidebar.svelte').matchAll(/url: "([^"]+)"/g)].map((m) => m[1]));
	const screens = readdirSync(new URL('../routes/(app)', import.meta.url), { recursive: true, encoding: 'utf8' })
		.filter((f) => f.endsWith('+page.svelte'))
		.map((f) => '/' + f.split(/[\\/]/).slice(0, -1).join('/'))
		// Details and "new" forms open from their list; the assistant has its own button in the header.
		.filter((url) => !/\[|\/nuev[oa]$/.test(url) && url !== '/asistente');
	assert.deepEqual(screens.filter((url) => !linked.has(url)), []);
	assert.deepEqual([...linked].filter((url) => !screens.includes(url)), ['/caja']);
});
