import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { error } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { env } from "./env";
import { ADMIN_ROLES } from "$lib/labels";

export type SessionUser = {
  id: string;
  username: string;
  role: (typeof schema.userRoleEnum.enumValues)[number];
};

type TokenPayload = { sub: string; username: string; role: SessionUser["role"] };

export function signToken(user: SessionUser): string {
  const payload: TokenPayload = { sub: user.id, username: user.username, role: user.role };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as any });
}

/** Verifies signature + expiry. Returns null on any failure (bad sig, expired, malformed). */
export function verifyToken(token: string): SessionUser | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as any;
    if (!decoded || typeof decoded !== "object") return null;
    const id = decoded.sub || decoded.id;
    if (!id || typeof id !== "string") return null;
    const role = decoded.role;
    if (!role || typeof role !== "string") return null;
    const username =
      decoded.username ||
      decoded.name ||
      (typeof decoded.email === "string" ? decoded.email.split("@")[0] : "") ||
      "Usuario";
    return { id, username, role };
  } catch {
    return null;
  }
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

  const sessionUser: SessionUser = { id: user.id, username: user.username, role: user.role };
  return { accessToken: signToken(sessionUser), user: sessionUser };
}

/** Defensa en profundidad para /api/*: hooks.server.ts ya saca a los no-admin del backoffice. */
export function requireAdmin(locals: App.Locals) {
  if (!locals.user || !ADMIN_ROLES.includes(locals.user.role)) error(403, "No tenés permisos.");
}
