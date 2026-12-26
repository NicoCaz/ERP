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
    resolveId(id) {
      if (['clients', 'catalog', 'offers', 'orders', 'report-error', 'logistics', 'settings'].some(name =>
        id === '$lib/server/' + name || id === root + 'src/lib/server/' + name)) return '\0mock-orders';
      if (id === '$lib/server/observability' || id === `${root}src/lib/server/observability`) return '\0mock-telemetry';
      if (id === '$lib/server/auth' || id === `${root}src/lib/server/auth`) return '\0mock-caja-auth';
    },
    load(id) {
      if (id === '\0mock-orders') return `
        export const calls = [];
        export const contacts = [];
        export const deliveryRouteService = { findById: async () => ({ orders: [
          { clientId: 'shared', quoteName: 'Juan', client: { cuit: '00000000000', phone: 'private', address: 'private' } },
          { clientId: 'shared', quoteName: 'Ana', client: { cuit: '00000000000', phone: 'private', address: 'private' } },
          { clientId: 'legacy', client: { cuit: '00000000000' } },
          { clientId: 'regular', client: { cuit: null, name: 'Maria', phone: '123' } }
        ] }) };
        export const orderService = {
          findAll: async () => ({ data: [] }),
          findQuotes: async filters => filters,
          createOrder: async (...args) => {
            calls.push(args);
            return { id: 'order-id', orderNumber: 42, items: [{ unitCost: 50 }] };
          },
          findById: async id => {
            const order = calls.at(-1)[0];
            return {
              ...order, id, orderNumber: 42, total: '60', client: { name: 'Client' },
              items: order.items.map(i => ({ ...i, unitCost: '50', product: { name: 'Item', avgCost: '50' } }))
            };
          }
        };
        export const clientService = {
          update: async (...args) => contacts.push(args),
          findAll: async () => ({ data: [{ id: 'c', name: 'Client', balance: 100, address: 'private' }] }),
          finalConsumerId: async () => 'final-consumer'
        };
        export const catalogService = { getProducts: async () => ({ data: [{
          id: 'p', name: 'Item', inventory: { avgCost: 1 },
          prices: [{ price: '30', priceTier: { name: 'Mayorista', isDefault: false } }]
        }] }) };
        export const settingsService = { getSettings: async () => ({ businessName: 'Sede' }) };
        export const offersService = { getOffers: async () => [] };
        export function reportHandledError(err) { throw err; }
        export function userMessage() {}
      `;
      if (id === '\0mock-telemetry') return 'export function reportEvent() {}';
      if (id === '\0mock-caja-auth') return `export function signToken(user, persistent) {
        if (!persistent) throw new Error('Caja debe usar sesión persistente');
        return 'persistent-' + user.id;
      }
      export async function verifyToken(token) {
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
  const renewed = [];
  const event = (path, token, host = 'caja.sededebebidas.com.ar') => ({
    request: new Request(`https://${host}${path}`),
    url: new URL(`https://${host}${path}`),
    cookies: { get: () => token, delete: () => deleted++, set: (...args) => renewed.push(args), serialize: () => 'jwt=; Max-Age=0; Path=/' },
    locals: {}
  });
  const resolve = async () => { resolved++; return Response.json({ id: 'sale' }); };
  for (const token of [undefined, 'expired']) {
    const res = await handle({ event: event('/caja/api/pos/sales', token), resolve });
    assert.equal(res.status, 401);
    assert.match(res.headers.get('set-cookie'), /jwt=; Max-Age=0/);
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.match((await res.json()).message, /sesión venció/);
  }
  assert.equal(resolved, 0, 'una sesión inválida no ejecuta la venta');
  assert.equal(deleted, 1, 'se elimina la cookie vencida');
  const denied = await handle({ event: event('/caja/api/pos/sales', 'DENIED'), resolve });
  assert.equal(denied.status, 403);
  assert.match(denied.headers.get('set-cookie'), /jwt=; Max-Age=0/);
  assert.match((await denied.json()).message, /no tiene acceso/);
  assert.equal(resolved, 0);
  for (const role of ['CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA', 'ADMIN', 'PROPIETARIO']) {
    const res = await handle({ event: event('/caja/api/orders', role), resolve });
    assert.equal(res.status, 200);
  }
  assert.equal(resolved, 4, 'todos los roles de caja alcanzan las APIs compartidas');
  assert.equal(renewed.length, 4);
  for (const [name, token, options] of renewed) {
    assert.equal(name, 'jwt'); assert.equal(token, 'persistent-test-user');
    assert.deepEqual(options, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 400 });
  }
  const renewCount = renewed.length;
  await handle({ event: event('/', 'ADMIN', 'admin.sededebebidas.com.ar'), resolve });
  assert.equal(renewed.length, renewCount, 'backoffice no renueva como sesión persistente');
  for (const role of ['CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA', 'ADMIN', 'PROPIETARIO']) {
    const res = await handle({ event: event('/caja/presupuestos', role), resolve });
    assert.equal(res.status, 200);
  }
  for (const [path, token, location] of [
    ['/caja/presupuestos', undefined, '/caja/login'],
    ['/caja/presupuestos', 'DENIED', '/caja/login'],
    ['/caja', undefined, '/caja/login'],
    ['/caja', 'CAJERO_DISTRIBUIDORA', '/caja/distribuidora'],
    ['/caja/distribuidora', 'CAJERO_LOCAL', '/caja']
  ]) {
    await assert.rejects(() => handle({ event: event(path, token), resolve }),
      (err) => err.status === 303 && err.location === location);
  }

  const quotes = await vite.ssrLoadModule('/src/routes/caja/presupuestos/+page.server.ts');
  for (const role of ['CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA']) {
    await assert.rejects(
      () => handle({ event: event('/ventas/pedidos/nuevo', role, 'admin.sededebebidas.com.ar'), resolve }),
      err => err.status === 303 && err.location === '/login?error=no_access'
    );
  }
  const admin = await vite.ssrLoadModule('/src/routes/(app)/ventas/pedidos/nuevo/+page.server.ts');
  const { calls: orders } = await vite.ssrLoadModule('$lib/server/orders');
  const locals = { user: { id: 'staff', role: 'CAJERO_LOCAL' } };
  const { options } = await quotes.load({ locals, url: new URL('https://example.test/?quote=other') });
  const past = await quotes.load({ locals, url: new URL('https://example.test/?ver=anteriores&q=juan&page=2') });
  assert.equal(past.options, null);
  assert.deepEqual(JSON.parse(JSON.stringify(past.history)), { search: 'juan', page: 2 });
  assert.equal(options.quote, null);
  assert.deepEqual(JSON.parse(JSON.stringify(options.clients)), [{ id: 'c', name: 'Client' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(options.products)), [{
    id: 'p', name: 'Item', prices: [{ price: '30', priceTier: { name: 'Mayorista', isDefault: false } }]
  }]);
  const item = { productId: crypto.randomUUID(), quantity: 2, unitPrice: 30 };
  const fields = {
    clientId: crypto.randomUUID(), cartJson: JSON.stringify([item]), submitKey: crypto.randomUUID(),
    paymentMethod: 'CARD', notes: 'Delivery', surchargePct: '5', status: 'CONFIRMED',
    emitInvoice: 'on', quoteId: crypto.randomUUID(), cashSessionId: crypto.randomUUID()
  };
  const post = (values) => new Request('https://example.test/', { method: 'POST', body: new URLSearchParams(values) });
  assert.equal((await quotes.actions.default({ locals, request: post({ ...fields, cartJson: '[]' }) })).status, 400);
  assert.equal(orders.length, 0);
  const saved = (err) => err.status === 303 && err.location === '/caja/presupuestos?ver=order-id';
  await assert.rejects(() => quotes.actions.default({ locals, request: post(fields) }), saved);
  assert.deepEqual(orders, [[{
    clientId: fields.clientId, items: [item], notes: 'Delivery', status: 'QUOTE', emitInvoice: false,
    fromQuoteId: fields.quoteId, clientRequestId: fields.submitKey, surchargePct: 5,
    payments: [{ method: 'CARD', amount: 60 }]
  }, 'staff']]);
  const adminPost = role => admin.actions.default({ locals: { user: { role, id: 'owner' } }, request: post(fields) });
  await assert.rejects(() => adminPost('ADMIN'), err => err.location === '/ventas/pedidos?error=no_access');
  assert.equal(orders.length, 1);
  await assert.rejects(() => adminPost('PROPIETARIO'), err => err.location === '/ventas/pedidos');
  assert.equal(orders[1][0].status, 'CONFIRMED');
  assert.equal(orders[1][0].fromQuoteId, fields.quoteId);
  assert.equal(orders[1][0].emitInvoice, true);

  const guest = { ...fields, quoteName: '  Juan del kiosco  ', submitKey: crypto.randomUUID(), paymentMethod: 'CASH' };
  delete guest.clientId;
  delete guest.emitInvoice;
  const saveGuest = (values) => quotes.actions.default({ locals, request: post(values) });
  await assert.rejects(() => saveGuest(guest), saved);
  const view = async (query) => quotes.load({ locals, url: new URL('https://example.test/?' + query) });
  const { detail } = await view('ver=' + guest.quoteId);
  assert.equal(detail.order.quoteName, 'Juan del kiosco');
  assert.doesNotMatch(JSON.stringify(detail), /unitCost/);
  assert.equal((await view('editar=' + guest.quoteId)).options.quote.edit, true);
  assert.equal(orders[2][0].clientId, 'final-consumer');
  assert.equal(orders[2][0].quoteName, 'Juan del kiosco');
  assert.equal(orders[2][0].status, 'QUOTE');
  assert.equal(orders[2][0].fromQuoteId, guest.quoteId);
  assert.equal(orders[2][0].notes, 'Delivery');
  for (const edit of ['0', '1']) {
    const { quote } = await admin.load({
      locals: { user: { role: 'PROPIETARIO' } },
      url: new URL('https://example.test/?quote=' + guest.quoteId + '&edit=' + edit)
    });
    assert.equal(quote.edit, edit === '1');
    assert.equal(quote.clientId, '');
    assert.equal(quote.quoteName, 'Juan del kiosco');
    assert.deepEqual(quote.items, [item]);
  }
  for (const invalid of [{ quoteName: '   ' }, { quoteName: 'x'.repeat(121) }, { clientId: fields.clientId }]) {
    assert.equal((await saveGuest({ ...guest, ...invalid })).status, 400);
  }
  const ownerPost = values => admin.actions.default({
    locals: { user: { role: 'PROPIETARIO', id: 'owner' } },
    request: post({ ...values, submitKey: crypto.randomUUID() })
  });
  assert.equal((await ownerPost({ ...guest, paymentMethod: 'ACCOUNT' })).status, 400);
  assert.equal(orders.length, 3);
  await assert.rejects(() => ownerPost({ ...guest, status: 'QUOTE' }), err => err.location === '/ventas/pedidos/order-id');
  assert.equal(orders[3][0].quoteName, 'Juan del kiosco');
  assert.equal(orders[3][0].fromQuoteId, guest.quoteId);
  await assert.rejects(() => ownerPost(guest), err => err.location === '/ventas/pedidos');
  assert.equal(orders[4][0].clientId, 'final-consumer');
  assert.equal(orders[4][0].status, 'CONFIRMED');
  assert.deepEqual(orders[4][0].payments, [{ method: 'CASH', amount: 60 }]);
  await assert.rejects(() => ownerPost({ ...fields, paymentMethod: 'ACCOUNT' }), err => err.location === '/ventas/pedidos');
  assert.equal(orders[5][0].clientId, fields.clientId);
  assert.equal(orders[5][0].payments[0].method, 'ACCOUNT');

  const sheet = await vite.ssrLoadModule('/src/routes/(app)/logistica/hojas/[id]/+page.server.ts');
  const { contacts } = await vite.ssrLoadModule('$lib/server/clients');
  const params = { id: 'sheet' };
  const saveContact = clientId => sheet.actions.saveContact({ params, request: post({ clientId, address: 'Street 1', phone: '456' }) });
  for (const id of ['shared', 'legacy', 'unassigned']) assert.equal((await saveContact(id)).status, 400);
  assert.deepEqual(contacts, []);
  const { route } = await sheet.load({ params });
  for (const order of route.orders.slice(0, 2)) {
    assert.equal(order.client.phone, null);
    assert.equal(order.client.address, null);
  }
  assert.equal(route.orders[3].client.phone, '123');
  assert.deepEqual(await saveContact('regular'), { success: true });
  assert.deepEqual(contacts, [['regular', { address: 'Street 1', phone: '456' }]]);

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
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(() => cajaApi('/pos/debts', {}), /mismo cliente, importe y medio de pago/);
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
