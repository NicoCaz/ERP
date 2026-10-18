import { numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { products, users } from "./schema";

const uuidPk = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);

/** Cartel físico pendiente cuando admin cambia un precio ya cargado. */
export const priceSignAlerts = pgTable("PriceSignAlert", {
  id: uuidPk(),
  productId: uuid("productId")
    .notNull()
    .references(() => products.id),
  productName: text("productName").notNull(),
  tierName: text("tierName").notNull(),
  oldPrice: numeric("oldPrice", { precision: 12, scale: 2 }).notNull(),
  newPrice: numeric("newPrice", { precision: 12, scale: 2 }).notNull(),
  acknowledgedAt: timestamp("acknowledgedAt", { withTimezone: false }),
  acknowledgedBy: uuid("acknowledgedBy").references(() => users.id),
  createdAt: timestamp("createdAt", { withTimezone: false }).notNull().defaultNow(),
});
