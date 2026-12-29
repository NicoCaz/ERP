// Runs the built app against a local database for the checks in this folder.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import postgres from 'postgres';

const { DATABASE_URL, SEED_ADMIN_PASSWORD: password } = process.env;
// The checks write test data: never point them at a real database.
assert.ok(['localhost', '127.0.0.1'].includes(new URL(DATABASE_URL).hostname), 'local database only');

export const sql = postgres(DATABASE_URL, { max: 1 });
export const JWT_SECRET = 'local-check-secret';

export async function startApp(port) {
	const base = `http://127.0.0.1:${port}`;
	const app = spawn('node', ['build/index.js'], {
		env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), ORIGIN: base, JWT_SECRET },
		stdio: ['ignore', 'ignore', 'inherit']
	});
	for (let i = 0; ; i++) {
		if (await fetch(`${base}/login`).then((r) => r.ok, () => false)) break;
		if (i >= 100) {
			app.kill();
			assert.fail('the app did not start');
		}
		await new Promise((r) => setTimeout(r, 100));
	}

	const form = (path, fields, cookie = '') =>
		fetch(base + path, {
			method: 'POST',
			redirect: 'manual',
			headers: { origin: base, cookie, accept: 'application/json', 'x-sveltekit-action': 'true' },
			body: new URLSearchParams(fields)
		});
	const login = async (path, username) => {
		const res = await form(path, { username, password });
		const cookie = res.headers.get('set-cookie')?.split(';')[0];
		assert.ok(cookie, `login ${username}`);
		return cookie;
	};
	return { base, form, login, stop: async () => (app.kill(), await sql.end()) };
}
