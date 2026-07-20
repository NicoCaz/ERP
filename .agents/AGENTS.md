# Sede de Bebidas OS — Reglas del Proyecto

## Arquitectura

Monorepo gestionado con **pnpm workspaces** y **Turborepo** para un sistema ERP/POS híbrido.

### Estructura

```
apps/
  backend/         → API REST con NestJS
  erp-frontend/    → Panel de gestión / Distribuidora (B2B) con SvelteKit
  pos-frontend/    → Punto de venta (B2C) offline-first con SvelteKit
packages/
  database/        → Esquema de Prisma y cliente de PostgreSQL (@sede/database)
```

### Convenciones de paquetes

- Los paquetes compartidos viven en `packages/` y se nombran con el scope `@sede/` (ej: `@sede/database`).
- Las aplicaciones viven en `apps/` y no usan scope en su nombre.
- Todas las dependencias compartidas deben importarse desde los paquetes internos, nunca duplicarse entre apps.

## Stack tecnológico

- **Backend:** NestJS (Node.js), TypeScript strict mode.
- **Frontend ERP:** SvelteKit, Svelte 5, TypeScript, Tailwind CSS.
- **Frontend POS:** SvelteKit, Svelte 5, TypeScript, Tailwind CSS. Offline-first.
- **Base de datos:** PostgreSQL + Prisma ORM. El schema vive en `packages/database/prisma/schema.prisma`.
- **Monorepo:** pnpm workspaces + Turborepo.

---

## Reglas de comportamiento del agente

- **Cero charla innecesaria:** Respondé directamente con el código o la explicación técnica.
- **Estado guiado por Markdown:** Si existe un archivo `plan.md`, `ARCHITECTURE.md` o `TODO.md` en el contexto, leelo antes de proponer cambios y actualizalo marcando las tareas completadas `[x]`.
- **Piensa antes de codear:** Para tareas complejas, generá un plan de implementación paso a paso antes de escribir código.
- **Evita refactorizaciones ocultas:** Modificá estrictamente lo que se pide. No formatees ni cambies código adyacente a menos que sea estrictamente necesario para que la feature compile.
- Antes de crear un archivo nuevo, verificá si ya existe uno similar en el proyecto.
- Al modificar el schema de Prisma, siempre mencioná que se debe correr la migración.
- Al agregar dependencias, instalalas en el workspace correcto con `pnpm add <dep> --filter <workspace>`.
- No instales dependencias en la raíz salvo que sean herramientas de desarrollo globales (turbo, prettier, typescript).
- Siempre escribí en español en los comentarios y documentación del proyecto, salvo nombres de código.

---

## Reglas de código

### TypeScript (General)

- Nivel de estrictez máximo (`"strict": true` en `tsconfig.json`).
- Evitar el uso de `any` bajo cualquier circunstancia. Usar `unknown` y Type Guards si el tipo es impredecible.
- Preferir `const` sobre `let`. No usar `var`.
- Nombres de variables y funciones en **camelCase**.
- Nombres de clases, interfaces y types en **PascalCase**.
- Nombres de archivos en **kebab-case** (ej: `user-service.ts`).
- Nombres de constantes globales en **UPPER_SNAKE_CASE**.
- Preferir `type` sobre `interface` para props de componentes en Svelte, e `interface` para la inyección de dependencias en NestJS.

### Backend (NestJS)

- **Arquitectura modular:** Agrupar por dominio de negocio (ej. `InventoryModule`, `SalesModule`), no por tipo de archivo.
- **Inyección de dependencias:** Usar siempre inyección por constructor.
- **DTOs y validación:** Todo endpoint REST debe tener un DTO validado con `class-validator` y `class-transformer`.
- **Swagger/OpenAPI:** Los endpoints deben documentarse con decoradores de Swagger.
- **Concurrencia de inventario:** Para cualquier mutación en el inventario, es obligatorio utilizar transacciones de Prisma y aplicar Optimistic Locking verificando el campo `version`.
- **Manejo de errores:** No devolver errores genéricos (HTTP 500) para reglas de negocio. Usar excepciones personalizadas (ej. `InsufficientStockException`) mapeadas a códigos HTTP 400/409.
- Las consultas a la base de datos se hacen exclusivamente a través de `@sede/database`.
- Seguir los patrones existentes de NestJS (módulo + controlador + servicio).

### Frontend (SvelteKit + Svelte 5)

- **Svelte 5 Runes obligatorio:** Usar `$state`, `$derived`, `$effect`, `$props`. Prohibido usar `export let` o los Svelte Stores legacy (`writable`, `readable`) a menos que se interactúe con una librería legacy.
- **Carga de datos:** Usar los Loaders de SvelteKit (`+page.ts` / `+page.server.ts`) para lectura y Server Actions (`+page.server.ts`) para escrituras.
- **Estilos y UI:** Usar Tailwind CSS. Para componentes complejos, priorizar la estructura de `shadcn-svelte`.
- **Servicios:** Las llamadas a la API deben centralizarse en archivos de servicio (`src/lib/services/`).
- **POS offline-first:** Aislar la lógica de estado local (RxDB/PGlite) en módulos separados. La UI debe reaccionar al estado local, no esperar la respuesta del servidor en tiempo real.
- El POS debe optimizarse para pantallas táctiles y rendimiento en dispositivos limitados.
- Usar la estructura de SvelteKit (`+page.svelte`, `+layout.svelte`, `+server.ts`).

### Base de datos (PostgreSQL + Prisma)

- El schema de Prisma es la fuente de verdad para el modelo de datos.
- **Nomenclatura:** Modelos en `PascalCase` y singular (ej. `Product`, `Order`). Campos en `camelCase`.
- **Campos obligatorios:** Toda tabla transaccional debe tener `createdAt` y `updatedAt` con valores por defecto.
- **Soft deletes:** No eliminar registros transaccionales (órdenes, tickets, movimientos de stock). Usar un campo `isActive` o un estado `status = 'CANCELLED'`.
- **Tipos de datos críticos:** Usar siempre `Decimal` de Prisma (y `Decimal.js` en TS) para precios y dinero. Nunca usar `Float` ni `Number` nativo para operaciones financieras.
- Usar relaciones explícitas en el schema (no IDs sueltos sin `@relation`).
- Las migraciones se ejecutan desde `packages/database` con `pnpm prisma migrate dev`.

---

## Comandos útiles

| Comando | Descripción |
|---------|-------------|
| `pnpm dev` | Levanta todos los servicios en paralelo |
| `pnpm build` | Build de producción de todo el monorepo |
| `pnpm lint` | Lint en todos los workspaces |
| `pnpm format` | Formatea con Prettier |
