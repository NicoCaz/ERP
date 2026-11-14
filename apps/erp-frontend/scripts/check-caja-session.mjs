// node apps/erp-frontend/scripts/check-caja-session.mjs — JWT real, DB mockeada.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const secret = 'local-test-placeholder-secret';
const vite = await createServer({
  root, configFile: false, server: { middlewareMode: true },
  resolve: { alias: { $lib: `${root}src/lib` } },
  plugins: [{
    name: 'mock-session-db-env', enforce: 'pre',
    resolveId(id) {
      for (const name of ['db', 'env']) {
        if (id === `./${name}` || id === `${root}src/lib/server/${name}`) return `\0session-${name}`;
      }
    },
    load(id) {
      if (id === '\0session-env') return `export const env = { JWT_SECRET: '${secret}', JWT_EXPIRES_IN: '12h' };`;
      if (id === '\0session-db') return `
        export let user = { id: 'test', username: 'caja', role: 'CAJERO_LOCAL', isActive: true };
        export const setUser = value => { user = value; };
        export const schema = { users: {} };
        export const db = { select: () => ({ from: () => ({ where: () => ({ limit: async () => user ? [user] : [] }) }) }) };
      `;
    }
  }]
});
try {
  const { signToken, verifyToken } = await vite.ssrLoadModule('/src/lib/server/auth.ts');
  const { setUser } = await vite.ssrLoadModule('\0session-db');
  const user = { id: 'test', username: 'caja', role: 'CAJERO_LOCAL' };
  const regular = signToken(user);
  const persistent = signToken(user, true);
  const normalPayload = jwt.verify(regular, secret);
  assert.equal(normalPayload.exp - normalPayload.iat, 12 * 60 * 60);
  assert.throws(() => jwt.verify(regular, secret, { clockTimestamp: normalPayload.iat + 13 * 60 * 60 }), /expired/);
  const persistentPayload = jwt.verify(persistent, secret, { clockTimestamp: normalPayload.iat + 10 * 365 * 24 * 60 * 60 });
  assert.equal(persistentPayload.exp, undefined, 'caja no tiene vencimiento en JWT');
  assert.deepEqual(await verifyToken(persistent), user);
  setUser({ ...user, role: 'CAJERO_DISTRIBUIDORA', isActive: true });
  assert.equal((await verifyToken(persistent)).role, 'CAJERO_DISTRIBUIDORA', 'se relee el rol actual');
  setUser({ ...user, isActive: false });
  assert.equal(await verifyToken(persistent), null, 'desactivar el usuario revoca el acceso');
  setUser(null);
  assert.equal(await verifyToken(persistent), null, 'eliminar el usuario revoca el acceso');
  assert.equal(await verifyToken(jwt.sign({ sub: 'test' }, 'different-test-secret')), null, 'firma inválida rechazada');
  assert.equal(await verifyToken(jwt.sign({ sub: 'test' }, secret, { expiresIn: -1 })), null, 'tokens vencidos anteriores no se reviven');
  setUser({ ...user, isActive: true });
  const { handle } = await vite.ssrLoadModule('/src/hooks.server.ts');
  let renewed;
  let deleted = false;
  const event = {
    url: new URL('https://caja.sededebebidas.com.ar/caja/api/pos/sales'),
    request: new Request('https://caja.sededebebidas.com.ar/caja/api/pos/sales'),
    locals: {},
    cookies: { get: () => regular, set: (_name, token, options) => { renewed = { token, options }; }, delete: () => { deleted = true; } }
  };
  await handle({ event, resolve: async () => Response.json({ ok: true }) });
  assert.equal(jwt.verify(renewed.token, secret).exp, undefined, 'hook convierte una sesión anterior válida');
  assert.equal(renewed.options.maxAge, 400 * 24 * 60 * 60);
  const { GET: logout } = await vite.ssrLoadModule('/src/routes/caja/logout/+server.ts');
  await assert.rejects(() => handle({ event: { ...event, url: new URL('https://caja.sededebebidas.com.ar/caja/logout') }, resolve: logout }),
    err => err.status === 303 && err.location === '/caja/login');
  assert.equal(deleted, true, 'logout elimina la cookie aunque sea persistente');
  console.log('OK: JWT persistente de caja, vencimiento normal de admin, firma y revocación por usuario.');
} finally {
  await vite.close();
}
