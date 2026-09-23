import bcrypt from 'bcrypt';
import { asc, eq, getTableColumns } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';

type UserRole = (typeof schema.userRoleEnum.enumValues)[number];

// Todas las columnas menos el hash: nunca sale de este archivo.
const { passwordHash: _, ...USER_COLUMNS } = getTableColumns(schema.users);

export const usersService = {
  async findAll() {
    return db.select(USER_COLUMNS).from(schema.users).orderBy(asc(schema.users.createdAt));
  },

  async create(data: { username: string; password: string; role: UserRole }) {
    const existing = await db.query.users.findFirst({ where: eq(schema.users.username, data.username) });
    if (existing) throw new BusinessError('El nombre de usuario ya existe.', 409, 'DUPLICATE_USERNAME');

    const passwordHash = await bcrypt.hash(data.password, 10);
    const [user] = await db
      .insert(schema.users)
      .values({ username: data.username, passwordHash, role: data.role })
      .returning(USER_COLUMNS);
    return user;
  },

  async update(id: string, data: { role?: UserRole; isActive?: boolean; password?: string }) {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.role !== undefined) patch.role = data.role;
    if (data.isActive !== undefined) patch.isActive = data.isActive;
    if (data.password) patch.passwordHash = await bcrypt.hash(data.password, 10);

    const [updated] = await db
      .update(schema.users)
      .set(patch)
      .where(eq(schema.users.id, id))
      .returning(USER_COLUMNS);
    if (!updated) throw new BusinessError('Usuario no encontrado.', 404, 'USER_NOT_FOUND');
    return updated;
  },
};
