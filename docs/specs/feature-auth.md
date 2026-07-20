# Feature Spec: AuthModule

## Propósito

Auth mínima: login con usuario + password. Un solo tipo de usuario (operador). Sin roles, sin recovery, sin OAuth.

## Modelos que Posee

- `User`

## Dependencias

- **Importa:** Solo `@sede/database`.
- **Exporta:** `AuthGuard` (global o aplicado a todos los controllers de dominio).

---

## API Endpoints

| Método | Ruta | Auth | Descripción | DTO | Response |
|--------|------|------|-------------|-----|----------|
| `POST` | `/api/auth/login` | público | Login | `LoginDto` | `{ accessToken, user: { id, username } }` |
| `GET` | `/api/auth/me` | JWT | Usuario actual | — | `{ id, username }` |

Todos los demás endpoints del API requieren JWT Bearer. Sin token → `401`. Token inválido/expirado → `401`. User `isActive=false` → `401`.

---

## DTOs

```typescript
class LoginDto {
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  username: string;

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password: string;
}
```

---

## AuthService

```typescript
class AuthService {
  login(dto: LoginDto): Promise<{ accessToken: string; user: { id: string; username: string } }>;
  validateUser(userId: string): Promise<User>; // usado por JwtStrategy
}
```

### Login

1. Buscar `User` por `username` + `isActive=true`.
2. `bcrypt.compare(password, passwordHash)`.
3. Si falla → `InvalidCredentialsException` (HTTP 401). Mismo mensaje genérico (no filtrar "user not found" vs "bad password").
4. Emitir JWT (payload: `{ sub: userId, username }`). Expiry: 12h (env `JWT_EXPIRES_IN`).

### Seed

Al bootstrap (o script `pnpm seed`): crear `admin` si no existe, password desde `SEED_ADMIN_PASSWORD` (requerido en prod).

---

## Reglas

1. Passwords solo como bcrypt hash. Nunca loguear password ni hash en responses.
2. Sin endpoint de registro público. Crear usuarios = seed o script admin (futuro).
3. Sin refresh tokens. Re-login al expirar.

---

## Excepciones

| Excepción | HTTP | Cuándo |
|-----------|------|--------|
| `InvalidCredentialsException` | 401 | Username/password incorrectos o user inactivo |

---

## Swagger

- `@ApiTags('Auth')`
- Endpoints protegidos: `@ApiBearerAuth()`
