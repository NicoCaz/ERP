# Feature Spec: Superficies (Tres UIs) y Roles

## Propósito

El sistema opera tanto el **local minorista** como la **distribuidora mayorista**, con tres superficies claramente separadas que comparten el mismo backend pero presentan funcionalidades distintas según el rol del usuario.

---

## Superficies

### 1. Admin / Backoffice (`erp-frontend`)

- **App:** `apps/erp-frontend` (SvelteKit)
- **Puerto dev:** 5173
- **Roles permitidos:** `PROPIETARIO`, `ADMIN`
- **Funcionalidad:** Catálogo, inventario, clientes B2B, pedidos B2B, logística, repartidores, gastos, reportes, configuración ARCA, gestión de usuarios/roles.
- **Restricción:** Los cajeros (`CAJERO_LOCAL`, `CAJERO_DISTRIBUIDORA`) **no** deben ver esta superficie. Si un cajero intenta acceder, se lo redirige a su caja.

### 2. Caja Local / POS Minorista (`pos-frontend`)

- **App:** `apps/pos-frontend` (SvelteKit)
- **Puerto dev:** 5174
- **Roles permitidos:** `CAJERO_LOCAL`, `PROPIETARIO`, `ADMIN`
- **Funcionalidad:** Venta rápida estilo cobrando.app (búsqueda por barcode/nombre, carrito, cobro efectivo/tarjeta, sesión de caja). Cliente default = Consumidor Final. Sin costos, sin márgenes, sin reportes admin.
- **Spec detallado:** [`feature-pos.md`](feature-pos.md)

### 3. Caja Distribuidora

- **App:** Ruta `/distribuidora` dentro de `apps/pos-frontend`
- **Roles permitidos:** `CAJERO_DISTRIBUIDORA`, `PROPIETARIO`, `ADMIN`
- **Funcionalidad:** Misma mecánica de sesión de caja, pero para canal mayorista: cliente obligatorio (no Consumidor Final), precio por tier / precio especial, cuenta corriente + límite de crédito, remito, Factura C frecuente. Reutiliza el flujo de Order/ledger existente adaptado a una shell de caja.

---

## Modelo de Roles

```typescript
enum UserRole {
  PROPIETARIO       // Acceso total a las tres superficies
  ADMIN             // Acceso total (sin config de owner)
  CAJERO_LOCAL      // Solo caja local (POS minorista)
  CAJERO_DISTRIBUIDORA // Solo caja distribuidora
}
```

### Permisos por Superficie

| Rol | Admin | Caja Local | Caja Distribuidora |
|-----|-------|------------|-------------------|
| `PROPIETARIO` | ✅ | ✅ | ✅ |
| `ADMIN` | ✅ | ✅ | ✅ |
| `CAJERO_LOCAL` | ❌ | ✅ | ❌ |
| `CAJERO_DISTRIBUIDORA` | ❌ | ❌ | ✅ |

### JWT Payload

```typescript
interface JwtPayload {
  sub: string;       // userId (UUID)
  username: string;
  role: UserRole;
}
```

El frontend decodifica el JWT para determinar a qué superficie redirigir después del login.

---

## Flujo de Login

1. El usuario ingresa credenciales en la página de login del frontend correspondiente.
2. El backend emite un JWT con `role` incluido.
3. El frontend decodifica el JWT y redirige:
   - `PROPIETARIO` / `ADMIN` → Admin dashboard (`erp-frontend` `/`)
   - `CAJERO_LOCAL` → POS local (`pos-frontend` `/`)
   - `CAJERO_DISTRIBUIDORA` → Caja distribuidora (`pos-frontend` `/distribuidora`)
4. Si un usuario intenta acceder a una superficie no autorizada, el middleware del frontend lo redirige a su superficie correcta.

---

## Guards del Backend

### RolesGuard

```typescript
@Injectable()
class RolesGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean;
}
```

- Decorador `@Roles(...roles: UserRole[])` en controllers/handlers.
- Si no se especifica `@Roles`, cualquier usuario autenticado puede acceder.
- Si el rol del usuario no está en la lista → HTTP 403 Forbidden.

### Endpoints por Superficie

| Grupo | Roles Requeridos |
|-------|-----------------|
| Catálogo, Inventario, Clientes, Reportes, Logística | `PROPIETARIO`, `ADMIN` |
| Pedidos B2B (`/api/orders`) | `PROPIETARIO`, `ADMIN`, `CAJERO_DISTRIBUIDORA` |
| POS sale (`/api/pos/sales`) | `PROPIETARIO`, `ADMIN`, `CAJERO_LOCAL` |
| Cash sessions (`/api/cash-sessions`) | Todos los roles autenticados |
| Auth (`/api/auth/*`) | Público (login) o cualquier autenticado (me) |

---

## Campo `User.role` en el Schema

```prisma
enum UserRole {
  PROPIETARIO
  ADMIN
  CAJERO_LOCAL
  CAJERO_DISTRIBUIDORA
}

model User {
  // ... campos existentes
  role UserRole @default(ADMIN)
}
```

---

## Reglas

1. **Separación estricta:** Un cajero local nunca ve navegación ni datos de admin o distribuidora.
2. **Sin mezcla de UI:** Cada superficie tiene su propio layout. No hay un sidebar universal con todas las opciones.
3. **Backend agnóstico a la superficie:** El backend valida roles, no "desde qué app viene el request". Las tres superficies hablan al mismo API.
4. **Redirección, no bloqueo:** Si un usuario autenticado accede a una superficie incorrecta, se lo redirige en lugar de mostrar un error.
