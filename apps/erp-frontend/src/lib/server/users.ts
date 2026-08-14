import bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';

export const DuplicateUsernameError = () =>
  new BusinessError('El nombre de usuario ya existe.', 409, 'DUPLICATE_USERNAME');
export const UserNotFoundError = () => new BusinessError('Usuario no encontrado.', 404, 'USER_NOT_FOUND');

type UserRole = (typeof schema.userRoleEnum.enumValues)[number];

const USER_RETURNING = {
  id: schema.users.id,
  username: schema.users.username,
  role: schema.users.role,
  isActive: schema.users.isActive,
  createdAt: schema.users.createdAt,
  updatedAt: schema.users.updatedAt,
};

export const usersService = {
  async findAll() {
    return db.query.users.findMany({
      columns: { id: true, username: true, role: true, isActive: true, createdAt: true, updatedAt: true },
      orderBy: (u, { asc }) => asc(u.createdAt),
    });
  },

  async create(data: { username: string; password: string; role: UserRole }) {
    const existing = await db.query.users.findFirst({ where: eq(schema.users.username, data.username) });
    if (existing) throw DuplicateUsernameError();

    const passwordHash = await bcrypt.hash(data.password, 10);
    const [user] = await db
      .insert(schema.users)
      .values({ username: data.username, passwordHash, role: data.role })
      .returning(USER_RETURNING);
    return user;
  },

  async update(id: string, data: { role?: UserRole; isActive?: boolean; password?: string }) {
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, id) });
    if (!user) throw UserNotFoundError();

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.role !== undefined) patch.role = data.role;
    if (data.isActive !== undefined) patch.isActive = data.isActive;
    if (data.password) patch.passwordHash = await bcrypt.hash(data.password, 10);

    const [updated] = await db
      .update(schema.users)
      .set(patch)
      .where(eq(schema.users.id, id))
      .returning(USER_RETURNING);
    return updated;
  },
};
