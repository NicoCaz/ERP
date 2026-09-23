# Feature Spec: Superficies y Roles

## Propósito

El sistema opera el **local minorista** y la **distribuidora mayorista**. Son tres
superficies separadas, con distinto propósito y distinto rol — pero **una sola
aplicación**.

> El diseño original tenía tres apps (`backend` NestJS + `erp-frontend` +
> `pos-frontend`). Se descartó: todo vive en `apps/erp-frontend` y se separa por
> ruta, rol y hostname. No queda ningún contrato de API entre apps que mantener.

---

## Superficies

### 1. Admin / Backoffice — `/`

- **Rutas:** `src/routes/(app)/`
- **Roles:** `PROPIETARIO`, `ADMIN`
- **Funcionalidad:** catálogo, ofertas, inventario, clientes B2B, pedidos B2B,
  logística, gastos, pagos a empleados, reportes, usuarios, configuración.
- **Cómo habla con el servidor:** `+page.server.ts` — `load` para leer y form
  actions para escribir, llamando a los servicios directo. Casi sin HTTP.
- **Layout:** sidebar (`src/lib/components/app-sidebar.svelte`).

### 2. Caja Local / POS Minorista — `/caja`

- **Rutas:** `src/routes/caja/(local)/`
- **Roles:** `PROPIETARIO`, `ADMIN`, `CAJERO_LOCAL`
- **Funcionalidad:** venta rápida estilo cobrando.app — escáner, carrito, cobro en
  efectivo/tarjeta/QR, sesión de caja, retiros, resúmenes del día. Cliente fijo
  Consumidor Final. Sin costos, sin márgenes, sin reportes de admin.
- **Cómo habla con el servidor:** SPA. `fetch` a `/caja/api/*` vía
  `src/lib/services/pos.service.ts`.
- **Spec:** [`feature-pos.md`](feature-pos.md)

### 3. Caja Distribuidora — `/caja/distribuidora`

- **Rutas:** `src/routes/caja/distribuidora/`
- **Roles:** `PROPIETARIO`, `ADMIN`, `CAJERO_DISTRIBUIDORA`
- **Funcionalidad:** misma mecánica de sesión de caja, pero mayorista: cliente
  B2B obligatorio, precios de la lista Mayorista, cobro en efectivo / tarjeta /
  transferencia / **cuenta corriente**, y checkbox de Factura C.
- **Cómo habla con el servidor:** SPA. `fetch` a `/caja/api/orders`; los
  clientes vienen del `load` de `caja/distribuidora/+page.server.ts`.
- Reusa `orderService.createOrder`, el mismo que los pedidos B2B del backoffice.

> **Sin límite de crédito.** El diseño original lo mencionaba; no se implementó.
> La cuenta corriente registra deuda, sin tope ni bloqueo automático.

---

## Roles

```prisma
enum UserRole {
  PROPIETARIO           // Acceso total a las tres superficies
  ADMIN                 // Acceso total
  CAJERO_LOCAL          // Solo caja local
  CAJERO_DISTRIBUIDORA  // Solo caja distribuidora
}
```

| Rol | Backoffice | Caja Local | Caja Distribuidora |
|-----|-------|------------|-------------------|
| `PROPIETARIO` | ✅ | ✅ | ✅ |
| `ADMIN` | ✅ | ✅ | ✅ |
| `CAJERO_LOCAL` | ❌ | ✅ | ❌ |
| `CAJERO_DISTRIBUIDORA` | ❌ | ❌ | ✅ |

---

## Cómo se separan, en concreto

Toda la separación vive en `src/hooks.server.ts`, en este orden:

### 1. Sesión

Lee la cookie `jwt`, la verifica y llena `locals.user`. Si es inválida o expiró,
borra la cookie.

### 2. Host

Un mismo deploy responde a dos hostnames:

| Host | Sirve | Lo demás |
|------|-------|----------|
| `caja.sededebebidas.com.ar` | solo `/caja/*` (`/` → redirect a `/caja`) | 404 |
| `admin.sededebebidas.com.ar` | todo menos `/caja/*` | 404 |
| Cualquier otro (dev, preview) | todo | — |

En desarrollo las tres superficies responden en `localhost:5173`. La separación
por host es de producción.

### 3. Rol

| Situación | Qué pasa |
|---|---|
| Sin sesión en ruta protegida | Redirect a `/login` o `/caja/login` |
| Rol sin acceso a la caja | Borra la cookie, redirect a `/caja/login` |
| `CAJERO_LOCAL` en `/caja/distribuidora` | Redirect a `/caja` |
| `CAJERO_DISTRIBUIDORA` fuera de distribuidora | Redirect a `/caja/distribuidora` |
| Cajero en el backoffice | Borra la cookie, redirect a `/login?error=no_access` |

Rutas públicas: `/login`, `/logout`, `/caja/login`, `/caja/logout`.

**Redirección, no bloqueo:** un usuario autenticado en la superficie equivocada
va a la suya, no ve un 403.

---

## Reglas

1. **Separación estricta:** un cajero nunca ve navegación ni datos de admin.
2. **Sin mezcla de UI:** cada superficie tiene su layout. No hay un sidebar
   universal con todo adentro.
3. **La autorización vive en un solo lugar.** `hooks.server.ts` la resuelve antes
   de cualquier ruta; los servicios no repiten chequeos de rol. Consecuencia: una
   ruta nueva bajo `(app)/` o `caja/` hereda la guarda sola, pero una ruta nueva
   **fuera** de esos árboles queda protegida solo por el chequeo genérico de
   sesión.
4. **El servidor decide las redirecciones.** La cookie es httpOnly: el navegador
   no puede leer el rol.
5. **Un solo deploy.** Las tres superficies comparten proceso, base y build.
