# UI Spec: Layouts y Pantallas de Acceso

## Propósito

Estructura de layouts de la app y cómo entra cada superficie. Sobre SvelteKit 2,
Svelte 5 (runes), Tailwind 4 y shadcn-svelte.

---

## Árbol de layouts

```
src/routes/
  +layout.svelte              # raíz: solo importa app.css. Sin UI
  login/+page.svelte          # login del backoffice
  logout/+server.ts
  (app)/
    +layout.svelte            # sidebar + header  → backoffice
    +page.svelte              # dashboard
    …                         # catalogo, inventario, clientes, ventas, etc.
  caja/
    login/+page.svelte        # login de las cajas
    logout/+server.ts
    (local)/
      +layout.svelte          # header mínimo, alto fijo → Caja Local
      +page.svelte
    distribuidora/
      +layout.svelte          # header mínimo         → Caja Distribuidora
      +page.svelte
    api/                      # endpoints del POS
```

El layout raíz **no dibuja nada**: solo carga `app.css` y renderiza los hijos. Es
lo que permite que login, backoffice y cajas tengan chrome completamente distinto
sin pelearse.

Los grupos `(app)` y `(local)` existen para eso: agrupan sin agregar segmento a la
URL. `(app)/+page.svelte` es `/`, `(local)/+page.svelte` es `/caja`.

---

## Pantallas de acceso

### `/login` — backoffice

- `src/routes/login/+page.svelte` + `login-form.svelte`
- **Form action**, no fetch: postea a `?/default` en `+page.server.ts`.
- Con sesión activa, el `load` redirige a `/`.
- Solo `PROPIETARIO` y `ADMIN`: otro rol recibe `fail(403)` y no se setea cookie.
- `?error=no_access` muestra "Esta pantalla es solo para administradores" — es a
  donde caen los cajeros que entran al backoffice.

### `/caja/login` — cajas

- Mismo mecanismo de form action.
- Redirige según el rol: `CAJERO_DISTRIBUIDORA` → `/caja/distribuidora`, el resto → `/caja`.

Las dos setean la misma cookie httpOnly `jwt`. Detalle en
[`feature-auth.md`](feature-auth.md).

---

## Layout del backoffice — `(app)`

- `Sidebar.Provider` + `AppSidebar` + `Sidebar.Inset` (patrón `sidebar-03` de shadcn-svelte).
- Header con `Sidebar.Trigger`, nombre del negocio y `NavUser` (usuario, rol y salir).
- La navegación está en **un solo lugar**: `SECTIONS` y `MORE` de `src/lib/components/app-sidebar.svelte`.
  Una pantalla nueva se agrega ahí o no existe para el usuario (`src/lib/menu.test.ts` lo controla).

Lo de todos los días va directo, sin desplegables: Inicio y Abrir caja · Ventas (ventas y pedidos, repartos,
clientes, deudores) · Mercadería (productos, ofertas, compras, stock, contar, reponer) · Plata (cierre, gastos,
empleados, reportes). Lo ocasional va en "Más opciones". Las altas salen del botón de cada listado.

---

## Layouts de las cajas

Deliberadamente **mínimos**: header de 44 px con el nombre de la caja, el usuario
y "Salir". Sin sidebar, sin navegación.

- `h-svh` con `overflow-hidden`: el POS no scrollea. Todo entra en una pantalla.
- `print:hidden` en el chrome y `print:block` en el contenido: al imprimir un
  ticket sale el ticket, no la aplicación.
- Todo el trabajo se hace con teclado y escáner. El foco vuelve al buscador
  después de cada acción, y los atajos (F1–F8) están en un handler global.

---

## Reglas de UI

- **Svelte 5 runes obligatorio:** `$props()`, `$state()`, `$derived()`. Nada de
  `export let` ni stores legacy. Si un bloque generado trae sintaxis vieja, se adapta.
- **Componentes en `src/lib/components/ui/`** — todos vienen de shadcn-svelte.
  Antes de escribir uno a mano: `pnpm dlx shadcn-svelte@latest add <componente>`.
- **Tailwind 4:** solo plugin de Vite. **No hay `tailwind.config.ts`** ni
  `postcss.config.js`; los tokens viven en `app.css`.
- **Backoffice vs cajas:** el backoffice usa los componentes de `ui/`. Las cajas
  usan HTML con clases Tailwind directas, a propósito: son pantallas de alta
  frecuencia, con foco y atajos muy específicos, y los primitivos genéricos
  estorbaban. No mezclar los dos estilos dentro de una misma superficie.
- **Estados de carga, vacío y error** en toda UI que pide datos.
- **Accesibilidad:** labels, navegación por teclado y ARIA en lo interactivo. Los
  modales de la caja llevan `role="dialog"`, `aria-modal` y cierran con `Esc`.

> `pnpm check` arrastra 12 errores y 36 warnings preexistentes, varios de a11y en
> los modales del backoffice. El criterio no es llegar a cero: es no subir ese número.

---

## Pendiente

- `static/robots.txt` permite indexar todo. No importa mucho porque la app está
  detrás del login, pero **las dos pantallas de login son públicas e indexables**.
  Un `Disallow: /` sería más apropiado para un ERP interno.
