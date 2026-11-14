// node apps/erp-frontend/scripts/check-caja-api.mjs — sin DB ni ventas reales.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  server: { middlewareMode: true },
  resolve: { alias: { $lib: `${root}src/lib` } },
  plugins: [{
    name: 'mock-caja-auth',
    enforce: 'pre',
    resolveId(id) { if (id === '$lib/server/auth' || id === `${root}src/lib/server/auth`) return '\0mock-caja-auth'; },
    load(id) {
      if (id === '\0mock-caja-auth') return `export async function verifyToken(token) {
        return ['CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA', 'ADMIN', 'PROPIETARIO', 'DENIED'].includes(token)
          ? { id: 'test-user', username: 'test', role: token } : null;
      }`;
    }
  }]
});
const originalFetch = globalThis.fetch;
try {
  const { handle } = await vite.ssrLoadModule('/src/hooks.server.ts');
  const { cajaApi } = await vite.ssrLoadModule('/src/lib/services/api.ts');
  let resolved = 0;
  let deleted = 0;
  const event = (path, token) => ({
    request: new Request(`https://caja.sededebebidas.com.ar${path}`),
    url: new URL(`https://caja.sededebebidas.com.ar${path}`),
    cookies: { get: () => token, delete: () => deleted++ },
    locals: {}
  });
  const resolve = async () => { resolved++; return Response.json({ id: 'sale' }); };
  for (const token of [undefined, 'expired']) {
    const res = await handle({ event: event('/caja/api/pos/sales', token), resolve });
    assert.equal(res.status, 401);
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.match((await res.json()).message, /sesión venció/);
  }
  assert.equal(resolved, 0, 'una sesión inválida no ejecuta la venta');
  assert.equal(deleted, 1, 'se elimina la cookie vencida');
  const denied = await handle({ event: event('/caja/api/pos/sales', 'DENIED'), resolve });
  assert.equal(denied.status, 403);
  assert.match((await denied.json()).message, /no tiene acceso/);
  assert.equal(resolved, 0);
  for (const role of ['CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA', 'ADMIN', 'PROPIETARIO']) {
    const res = await handle({ event: event('/caja/api/orders', role), resolve });
    assert.equal(res.status, 200);
  }
  assert.equal(resolved, 4, 'todos los roles de caja alcanzan las APIs compartidas');
  for (const [path, token, location] of [
    ['/caja', undefined, '/caja/login'],
    ['/caja', 'CAJERO_DISTRIBUIDORA', '/caja/distribuidora'],
    ['/caja/distribuidora', 'CAJERO_LOCAL', '/caja']
  ]) {
    await assert.rejects(() => handle({ event: event(path, token), resolve }),
      (err) => err.status === 303 && err.location === location);
  }

  let calls = 0;
  globalThis.fetch = async (path, init) => {
    calls++;
    assert.equal(path, '/caja/api/pos/sales');
    assert.equal(init.headers.Accept, 'application/json');
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { items: [] });
    return Response.json({ id: 'sale' });
  };
  assert.deepEqual(await cajaApi('/pos/sales', { items: [] }), { id: 'sale' });
  assert.equal(calls, 1);
  globalThis.fetch = async (_path, init) => {
    assert.equal(init.method, undefined);
    assert.equal(init.body, undefined);
    assert.equal(init.headers.Accept, 'application/json');
    return Response.json([]);
  };
  assert.deepEqual(await cajaApi('/pos/products'), []);
  for (const [response, message] of [
    [Response.json({ message: 'sesión' }, { status: 401 }), /sesión venció/],
    [Response.json({ message: 'Caja cerrada' }, { status: 400 }), /Caja cerrada/],
    [Response.json({ message: 'No tenés permisos' }, { status: 403 }), /No tenés permisos/],
    [new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }), /Revisá los tickets/],
    [new Response('<!doctype html>', { status: 502, headers: { 'Content-Type': 'text/html' } }), /Revisá los tickets/]
  ]) {
    calls = 0;
    globalThis.fetch = async () => { calls++; return response; };
    await assert.rejects(() => cajaApi('/pos/sales', { items: [] }), message);
    assert.equal(calls, 1, 'no se reintenta un cobro automáticamente');
  }
  const redirected = new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
  Object.defineProperties(redirected, {
    redirected: { value: true }, url: { value: 'https://caja.sededebebidas.com.ar/caja/login' }
  });
  globalThis.fetch = async () => redirected;
  await assert.rejects(() => cajaApi('/pos/sales', {}), /sesión venció/);
  console.log('OK: guard de caja, roles, JSON, sesión vencida y ningún reintento de cobro.');
} finally {
  globalThis.fetch = originalFetch;
  await vite.close();
}
