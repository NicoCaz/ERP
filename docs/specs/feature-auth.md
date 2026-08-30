# Feature Spec: Autenticación y Usuarios

## Propósito

Login con usuario + password contra una tabla propia. Cuatro roles que definen a
qué superficie entra cada persona. Sin recovery, sin OAuth, sin registro público.

## Implementación

| Qué | Dónde |
|---|---|
| Hash, firma y verificación de JWT | `src/lib/server/auth.ts` |
| ABM de usuarios | `src/lib/server/users.ts` (`usersService`) |
| Guarda global (sesión + rol + host) | `src/hooks.server.ts` |
| Login del backoffice | `src/routes/login/+page.server.ts` |
| Login de las cajas | `src/routes/caja/login/+page.server.ts` |
| ABM en pantalla | `src/routes/(app)/usuarios/` + `src/routes/api/users/` |

---

## Modelo

```prisma
enum UserRole {
  PROPIETARIO
  ADMIN
  CAJERO_LOCAL
  CAJERO_DISTRIBUIDORA
}

model User {
  id           String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  username     String   @unique
  passwordHash String
  role         UserRole @default(ADMIN)
  isActive     Boolean  @default(true)
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
}
```

---

## Sesión: cookie, no Bearer

**No hay endpoint de login.** El login es una **form action** de SvelteKit; el
token viaja en una cookie httpOnly, no en un header.

```
POST /login          (form action)  → backoffice
POST /caja/login     (form action)  → cajas
GET  /logout, /caja/logout          → borran la cookie y redirigen
```

1. La action llama a `login(username, password)`.
2. `login` busca el `User`, verifica `isActive` y compara con `bcrypt.compare`.
3. Si algo falla → `InvalidCredentialsError`, **siempre con el mismo mensaje**
   ("Usuario o contraseña incorrectos"): no se filtra si el usuario existe.
4. Si el rol no corresponde a esa superficie → `fail(403)`, sin setear cookie.
5. Se firma el JWT y se guarda en la cookie `jwt`
   (`httpOnly`, `sameSite: 'lax'`, `path: '/'`).
6. Redirect a la superficie que le toca al rol.

> `InvalidCredentialsError` extiende `Error`, **no** `BusinessError`: es anterior
> a esa clase y no necesita un `status` porque las actions traducen a `fail()`.

### Payload del JWT

```ts
{ sub: userId, username, role }
```

Lo firma `signToken` con `JWT_SECRET` y expira según `JWT_EXPIRES_IN` (12 h por
default). El navegador **no** lo decodifica: la cookie es httpOnly y quien decide
las redirecciones es el servidor.

> **Desalineación conocida:** el token vive 12 h pero la cookie se setea con
> `maxAge` de 7 días. Pasadas las 12 h el token no verifica,
> `hooks.server.ts` borra la cookie y manda al login. Funciona, pero la sesión
> muere por el token, no por la cookie.

### Guarda global

`hooks.server.ts` corre en **cada** request, antes de cualquier ruta:

1. Lee la cookie `jwt`, la verifica y llena `locals.user` (o la borra si es inválida).
2. Aplica el ruteo por host (`caja.*` solo sirve `/caja/*`, `admin.*` lo demás).
3. Sin sesión y ruta no pública → redirect al login que corresponda.
4. Con sesión pero rol equivocado → **redirect** a su superficie, no un 403.

Por eso los servicios y endpoints **no** repiten chequeos de rol: la guarda ya
corrió. `locals.user` está garantizado dentro de una ruta protegida.

---

## Roles y superficies

| Rol | Backoffice `/` | Caja Local `/caja` | Caja Distribuidora `/caja/distribuidora` |
|-----|-------|------------|-------------------|
| `PROPIETARIO` | ✅ | ✅ | ✅ |
| `ADMIN` | ✅ | ✅ | ✅ |
| `CAJERO_LOCAL` | ❌ | ✅ | ❌ |
| `CAJERO_DISTRIBUIDORA` | ❌ | ❌ | ✅ |

Un cajero que entra al backoffice pierde la cookie y va a `/login?error=no_access`.
Un `CAJERO_LOCAL` que entra a `/caja/distribuidora` es redirigido a `/caja`
(y al revés).

Detalle: [`feature-surfaces.md`](feature-surfaces.md).

---

## ABM de usuarios

Pantalla `/usuarios` (solo `PROPIETARIO` / `ADMIN`), sobre endpoints HTTP:

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/users` | Listar (sin `passwordHash`) |
| `POST` | `/api/users` | Crear con `username`, `password`, `role` |
| `PATCH` | `/api/users/[id]` | Cambiar rol, activar/desactivar, resetear password |

No hay borrado: se desactiva (`isActive = false`), y un usuario inactivo no puede
loguear. Así el histórico de caja y de movimientos de stock sigue atribuido.

---

## Seed

`packages/database/prisma/seed.ts` crea (idempotente, con `upsert`):

| Usuario | Rol | Password |
|---|---|---|
| `marisol` | `PROPIETARIO` | `SEED_ADMIN_PASSWORD` (**obligatoria**, el seed falla sin ella) |
| `cajero1` | `CAJERO_LOCAL` | `SEED_CAJERO_PASSWORD`, o la del admin si no está |

---

## Reglas

1. Passwords solo como hash bcrypt. Nunca loguear el password ni devolver el hash.
2. Sin registro público. Los usuarios se crean desde `/usuarios` o el seed.
3. Sin refresh tokens: al expirar se vuelve a loguear.
4. Mensaje de error genérico en el login. No revelar si el usuario existe.
5. Un usuario por persona: la trazabilidad de caja y de stock depende de eso.
6. La autorización vive en `hooks.server.ts`, no repartida por endpoint.

---

## Errores

| Error | Resultado | Cuándo |
|---|---|---|
| `InvalidCredentialsError` | `fail(401)` | Usuario inexistente, inactivo, o password incorrecta |
| `DuplicateUsernameError` | 409 | Crear un usuario con un `username` ya usado |
| `UserNotFoundError` | 404 | `PATCH` sobre un id inexistente |
