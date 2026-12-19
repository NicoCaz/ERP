import bcrypt from 'bcrypt';
import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';
import { userChangeError, userCreateError } from '$lib/user-role-policy';

type UserRole = (typeof schema.userRoleEnum.enumValues)[number];

// Todas las columnas menos el hash y la versión de token: nunca salen de este archivo.
const { passwordHash: _, tokenVersion: __, ...USER_COLUMNS } = getTableColumns(schema.users);

export const usersService = {
  async findAll() {
    return db.select(USER_COLUMNS).from(schema.users).orderBy(asc(schema.users.createdAt));
  },

  async create(data: { username: string; password: string; role: UserRole }, actor: { id: string; role: string }) {
    const denied = userCreateError(actor, data.role);
    if (denied) throw new BusinessError(denied, 403, 'USER_CHANGE_FORBIDDEN');
    const existing = await db.query.users.findFirst({ where: eq(schema.users.username, data.username) });
    if (existing) throw new BusinessError('El nombre de usuario ya existe.', 409, 'DUPLICATE_USERNAME');

    const passwordHash = await bcrypt.hash(data.password, 10);
    const [user] = await db
      .insert(schema.users)
      .values({ username: data.username, passwordHash, role: data.role })
      .returning(USER_COLUMNS);
    return user;
  },

  /** `actor` is the session user; role/activation changes are checked against the role policy. */
  async update(
    id: string,
    data: { role?: UserRole; isActive?: boolean; password?: string },
    actor: { id: string; role: string }
  ) {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.role !== undefined) patch.role = data.role;
    if (data.isActive !== undefined) patch.isActive = data.isActive;
    if (data.password) patch.passwordHash = await bcrypt.hash(data.password, 10);
    // New password or deactivation revokes every session already issued for this user.
    if (data.password || data.isActive === false) patch.tokenVersion = sql`${schema.users.tokenVersion} + 1`;

    return db.transaction(async (tx) => {
      {
        // Every change (role, activation, password) goes through the policy.
        // Lock the active owners first, in id order, so two concurrent demotions cannot both see "2 owners left".
        const owners = await tx
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(and(eq(schema.users.role, 'PROPIETARIO'), eq(schema.users.isActive, true)))
          .orderBy(asc(schema.users.id))
          .for('update');
        const [target] = await tx
          .select({ id: schema.users.id, role: schema.users.role, isActive: schema.users.isActive })
          .from(schema.users)
          .where(eq(schema.users.id, id))
          .for('update');
        if (!target) throw new BusinessError('Usuario no encontrado.', 404, 'USER_NOT_FOUND');
        const denied = userChangeError(actor, target, data, owners.length);
        if (denied) throw new BusinessError(denied, 403, 'USER_CHANGE_FORBIDDEN');
      }

      const [updated] = await tx
        .update(schema.users)
        .set(patch)
        .where(eq(schema.users.id, id))
        .returning(USER_COLUMNS);
      if (!updated) throw new BusinessError('Usuario no encontrado.', 404, 'USER_NOT_FOUND');
      return updated;
    });
  },
};
