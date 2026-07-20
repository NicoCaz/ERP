# UI Spec: Layout Principal y Autenticación

## Propósito
Definir la estructura de pantallas y componentes base del Frontend, implementados sobre SvelteKit y Shadcn-Svelte. Esta especificación guía la implementación del contenedor (`sidebar-03`) y la pantalla de acceso (`login-03`).

## Rutas y Estructura

### 1. Pantalla de Login (`/login`)
- **Ruta SvelteKit:** `src/routes/login/+page.svelte`
- **Bloque UI:** `login-03` (Shadcn-Svelte)
- **Estado (Svelte Runes):**
  - Formulario estático por ahora, a la espera de ser integrado con las "Server Actions" (`?/login`) de SvelteKit.
- **Flujo:** Si el usuario está autenticado, será redirigido al dashboard (`/`).

### 2. Layout Principal (Protegido)
- **Ruta SvelteKit:** `src/routes/+layout.svelte`
- **Bloque UI:** `sidebar-03` (Shadcn-Svelte)
- **Componentes:**
  - `AppSidebar`: Barra lateral de navegación con links a Dashboard, Ventas, Catálogo e Inventario.
  - `SidebarProvider`: Proveedor de estado global para abrir/cerrar el sidebar.
  - Área principal de contenido (donde se renderizan las páginas mediante `<slot />` o `{@render children()}`).
- **Comportamiento:** 
  - Todo componente bajo `/` (a excepción de `/login` si lo sacamos fuera de este layout usando la funcionalidad `(auth)/login` o similar, aunque en SvelteKit estándar el root layout aplica a todo. Crearemos un `(app)` route group para el dashboard si es necesario, para que el login no tenga el sidebar).

## Diseño de Carpetas (SvelteKit)
```
src/
  routes/
    +layout.svelte        # Providers globales (si aplican)
    login/
      +page.svelte        # login-03 UI
    (app)/
      +layout.svelte      # sidebar-03 UI
      +page.svelte        # Dashboard content
```

## Reglas de Componentes (UI Kit)
- Todo componente reutilizable debe estar en `src/lib/components/ui`.
- Se prioriza SIEMPRE el uso de comandos `pnpm dlx shadcn-svelte@latest add <componente>` antes de crear clases manuales con Tailwind.
- Svelte 5 Runes son mandatorios: se debe adaptar cualquier bloque pre-generado que use exportaciones legacy (`export let`) al nuevo sistema (`$props()`, `$state()`) en caso de que shadcn-svelte aún genere sintaxis legacy.
