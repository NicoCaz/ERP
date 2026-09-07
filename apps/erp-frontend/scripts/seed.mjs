// Seed idempotente de la base. Sin ORM: SQL contra postgres-js, el mismo driver
// que usa la app.
//
//   DATABASE_URL=... SEED_ADMIN_PASSWORD=... node scripts/seed.mjs
import postgres from 'postgres';
import bcrypt from 'bcrypt';

const { DATABASE_URL, SEED_ADMIN_PASSWORD, SEED_CAJERO_PASSWORD } = process.env;

if (!DATABASE_URL) throw new Error('DATABASE_URL es requerido.');
if (!SEED_ADMIN_PASSWORD) {
  throw new Error('SEED_ADMIN_PASSWORD es requerido. Seteálo antes de correr el seed.');
}

const SISTEMA_CATEGORY_ID = '00000000-0000-0000-0000-000000000001';
const sql = postgres(DATABASE_URL, { max: 1, prepare: false });

async function upsertUser(username, password, role) {
  const passwordHash = await bcrypt.hash(password, 10);
  const [user] = await sql`
    INSERT INTO "User" ("username", "passwordHash", "role", "isActive")
    VALUES (${username}, ${passwordHash}, ${role}::"UserRole", true)
    ON CONFLICT ("username")
      DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash",
                    "role"         = EXCLUDED."role",
                    "updatedAt"    = now()
    RETURNING "username", "role"
  `;
  console.log(`Usuario seeded: ${user.username} (${user.role})`);
}

async function main() {
  await upsertUser('marisol', SEED_ADMIN_PASSWORD, 'PROPIETARIO');
  await upsertUser('cajero1', SEED_CAJERO_PASSWORD || SEED_ADMIN_PASSWORD, 'CAJERO_LOCAL');

  // Listas de precios: Local (default del POS) y Mayorista (B2B). Cualquier otra
  // queda desactivada.
  const [localTier] = await sql`
    INSERT INTO "PriceTier" ("name", "isDefault", "isActive")
    VALUES ('Local', true, true)
    ON CONFLICT ("name") DO UPDATE SET "isDefault" = true, "updatedAt" = now()
    RETURNING "id"
  `;
  await sql`
    INSERT INTO "PriceTier" ("name", "isDefault", "isActive")
    VALUES ('Mayorista', false, true)
    ON CONFLICT ("name") DO NOTHING
  `;
  await sql`
    UPDATE "PriceTier" SET "isActive" = false, "updatedAt" = now()
    WHERE "name" NOT IN ('Local', 'Mayorista') AND "isActive" = true
  `;
  console.log('PriceTiers seeded: Local (default POS), Mayorista (B2B)');

  await sql`
    INSERT INTO "Client" ("name", "cuit", "ivaCondition", "priceTierId", "isActive")
    VALUES ('Consumidor Final', '00000000000', 'CONSUMIDOR_FINAL'::"IvaCondition", ${localTier.id}, true)
    ON CONFLICT ("cuit")
      DO UPDATE SET "ivaCondition" = 'CONSUMIDOR_FINAL'::"IvaCondition",
                    "priceTierId"  = ${localTier.id},
                    "updatedAt"    = now()
  `;
  console.log('Cliente Consumidor Final seeded');

  // Categoría "Sistema" + producto genérico para cobrar montos sueltos en el POS.
  await sql`
    INSERT INTO "Category" ("id", "name", "isActive")
    VALUES (${SISTEMA_CATEGORY_ID}::uuid, 'Sistema', false)
    ON CONFLICT ("id") DO NOTHING
  `;
  await sql`
    INSERT INTO "Product" ("sku", "name", "categoryId", "unitLabel", "isStockManaged", "isActive")
    VALUES ('MONTO-AJUSTE', 'Monto Ajuste', ${SISTEMA_CATEGORY_ID}::uuid, '$', false, true)
    ON CONFLICT ("sku")
      DO UPDATE SET "isStockManaged" = false, "updatedAt" = now()
  `;
  console.log('Producto "Monto Ajuste" seeded (isStockManaged=false)');

  const [settings] = await sql`SELECT "id" FROM "Settings" LIMIT 1`;
  if (!settings) {
    await sql`
      INSERT INTO "Settings" ("businessName", "address", "ticketFooter")
      VALUES ('Sede de Bebidas', 'Mar del Plata', 'Gracias por su compra')
    `;
    console.log('Settings por defecto seeded');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
