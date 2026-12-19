import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { error } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { env } from "./env";
import { ADMIN_ROLES } from "$lib/labels";
import { canUseCajaChannel, type CajaChannel } from "$lib/caja-channel";

export type SessionUser = {
  id: string;
  username: string;
  role: (typeof schema.userRoleEnum.enumValues)[number];
  /** User.tokenVersion when the token was signed; bumping it revokes every older token. */
  tokenVersion?: number;
};

type TokenPayload = { sub: string; username: string; role: SessionUser["role"]; tv?: number };

/**
 * `persistent` tokens (Caja) last 30 days; hooks.server.ts re-signs them on every Caja request,
 * so an active terminal stays open while an abandoned or stolen token expires.
 */
export function signToken(user: SessionUser, persistent = false): string {
  const payload: TokenPayload = { sub: user.id, username: user.username, role: user.role, tv: user.tokenVersion ?? 0 };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: (persistent ? "30d" : env.JWT_EXPIRES_IN) as any });
}

/**
 * Verifica firma + vencimiento y después relee el usuario: uno desactivado (o al
 * que le cambiaron el rol) queda afuera en el próximo request, no cuando vence el
 * token. Null ante cualquier falla. Si la base no responde, tira (falla cerrado).
 * ponytail: una consulta por PK por request; cachear si algún día pesa.
 */
export async function verifyToken(token: string): Promise<SessionUser | null> {
  let sub: unknown;
  let tv: unknown;
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === "object") ({ sub, tv } = decoded);
  } catch {
    return null;
  }
  if (typeof sub !== "string") return null;

  const [user] = await db
    .select({
      id: schema.users.id,
      username: schema.users.username,
      role: schema.users.role,
      isActive: schema.users.isActive,
      tokenVersion: schema.users.tokenVersion,
    })
    .from(schema.users)
    .where(eq(schema.users.id, sub))
    .limit(1);
  // Tokens signed before tokenVersion existed carry no tv: they count as version 0.
  if (!user?.isActive || (typeof tv === "number" ? tv : 0) !== user.tokenVersion) return null;
  return { id: user.id, username: user.username, role: user.role, tokenVersion: user.tokenVersion };
}

export class InvalidCredentialsError extends Error {
  constructor() {
    super("Usuario o contraseña incorrectos.");
  }
}

/** Authenticates a username/password pair, returns a signed JWT + the user. */
export async function login(
  username: string,
  password: string,
): Promise<{ accessToken: string; user: SessionUser }> {
  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.username, username))
    .limit(1);

  if (!user || !user.isActive) throw new InvalidCredentialsError();

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) throw new InvalidCredentialsError();

  const sessionUser: SessionUser = { id: user.id, username: user.username, role: user.role, tokenVersion: user.tokenVersion };
  return { accessToken: signToken(sessionUser), user: sessionUser };
}

/** Defensa en profundidad para /api/*: hooks.server.ts ya saca a los no-admin del backoffice. */
export function requireAdmin(locals: App.Locals) {
  if (!locals.user || !ADMIN_ROLES.includes(locals.user.role)) error(403, "No tenés permisos.");
}

/** /caja/api/*: the channel comes from the client, the role decides if it may use it. */
export function requireCajaChannel(locals: App.Locals, channel: CajaChannel) {
  if (!locals.user || !canUseCajaChannel(locals.user.role, channel)) error(403, "Tu usuario no tiene acceso a esta caja.");
}
