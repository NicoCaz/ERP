import {
  pgTable,
  pgEnum,
  uuid,
  text,
  varchar,
  boolean,
  integer,
  numeric,
  timestamp,
  serial,
  date,
} from "drizzle-orm/pg-core";
import { sql, relations } from "drizzle-orm";

// --- ENUMS ---

export const orderStatusEnum = pgEnum("OrderStatus", [
  "PENDING",
  "CONFIRMED",
  "DELIVERED",
  "CANCELLED",
  "QUOTE",
]);
export const paymentMethodEnum = pgEnum("PaymentMethod", [
  "CASH",
  "CARD",
  "QR",
  "TRANSFER",
  "ACCOUNT",
]);
export const movementTypeEnum = pgEnum("MovementType", [
  "PURCHASE",
  "SALE",
  "ADJUSTMENT",
  "RETURN",
  "PRODUCTION",
  "COST_CORRECTION",
]);
export const transactionTypeEnum = pgEnum("TransactionType", [
  "CHARGE",
  "PAYMENT",
  "CREDIT_NOTE",
  "ADJUSTMENT",
]);
export const deliveryRouteStatusEnum = pgEnum("DeliveryRouteStatus", [
  "PENDING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);
export const expenseCategoryEnum = pgEnum("ExpenseCategory", [
  "FUEL",
  "UTILITIES",
  "RENT",
  "SALARIES",
  "MAINTENANCE",
  "SUPPLIERS",
  "OTHER",
]);
export const expenseStatusEnum = pgEnum("ExpenseStatus", ["ACTIVE", "CANCELLED"]);
export const userRoleEnum = pgEnum("UserRole", [
  "PROPIETARIO",
  "ADMIN",
  "CAJERO_LOCAL",
  "CAJERO_DISTRIBUIDORA",
]);
export const salesChannelEnum = pgEnum("SalesChannel", ["LOCAL", "DISTRIBUIDORA"]);
export const cashSessionStatusEnum = pgEnum("CashSessionStatus", ["OPEN", "CLOSED"]);
export const cashMovementTypeEnum = pgEnum("CashMovementType", [
  "WITHDRAWAL",
  "SUPPLIER",
  "SALARY",
]);
export const cashMovementStatusEnum = pgEnum("CashMovementStatus", ["ACTIVE", "CANCELLED"]);
export const ivaConditionEnum = pgEnum("IvaCondition", [
  "CONSUMIDOR_FINAL",
  "MONOTRIBUTO",
  "RESPONSABLE_INSCRIPTO",
  "EXENTO",
]);
export const offerTypeEnum = pgEnum("OfferType", ["QTY_BREAK", "COMBO"]);
export const invoiceTypeEnum = pgEnum("InvoiceType", ["FACTURA_C"]);
export const invoiceStatusEnum = pgEnum("InvoiceStatus", ["PENDING", "ISSUED", "ERROR"]);
export const containerKindEnum = pgEnum("ContainerKind", ["BOTTLE", "CRATE"]);

const uuidPk = () =>
  uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const timestamps = {
  createdAt: timestamp("createdAt", { withTimezone: false }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { withTimezone: false }).notNull().defaultNow(),
};

// --- CATALOGO ---

export const categories = pgTable("Category", {
  id: uuidPk(),
  name: text("name").notNull(),
  parentId: uuid("parentId"),
  isActive: boolean("isActive").notNull().default(true),
  ...timestamps,
});

export const products = pgTable("Product", {
  id: uuidPk(),
  // opcional: las lineas agrupadoras (ej. "SKYY SABORIZADOS") no tienen EAN propio
  sku: text("sku").unique(),
  name: text("name").notNull(),
  description: text("description"),
  barcode: text("barcode").unique(),
  imageUrl: text("imageUrl"),
  categoryId: uuid("categoryId")
    .notNull()
    .references(() => categories.id),
  unitLabel: text("unitLabel").notNull().default("unidad"),
  minStock: integer("minStock").notNull().default(0),
  isStockManaged: boolean("isStockManaged").notNull().default(true),
  isActive: boolean("isActive").notNull().default(true),
  version: integer("version").notNull().default(0),
  ...timestamps,
});

export const priceTiers = pgTable("PriceTier", {
  id: uuidPk(),
  name: text("name").notNull().unique(),
  isDefault: boolean("isDefault").notNull().default(false),
  isActive: boolean("isActive").notNull().default(true),
  ...timestamps,
});

export const productPrices = pgTable("ProductPrice", {
  id: uuidPk(),
  productId: uuid("productId")
    .notNull()
    .references(() => products.id),
  priceTierId: uuid("priceTierId")
    .notNull()
    .references(() => priceTiers.id),
  price: numeric("price", { precision: 12, scale: 2 }).notNull(),
  ...timestamps,
});

// Precio fijo o descuento (3x2, %, etc.) cuando el carrito cumple las cantidades de todos los OfferItem.
export const offers = pgTable("Offer", {
  id: uuidPk(),
  name: text("name").notNull(),
  type: offerTypeEnum("type").notNull(),
  totalPrice: numeric("totalPrice", { precision: 12, scale: 2 }).notNull().default("0"),
  discountType: text("discountType").notNull().default("FIXED"),
  payQuantity: integer("payQuantity"),
  discountPercent: numeric("discountPercent", { precision: 5, scale: 2 }),
  isActive: boolean("isActive").notNull().default(true),
  ...timestamps,
});

export const offerItems = pgTable("OfferItem", {
  id: uuidPk(),
  offerId: uuid("offerId")
    .notNull()
    .references(() => offers.id, { onDelete: "cascade" }),
  productId: uuid("productId")
    .notNull()
    .references(() => products.id),
  quantity: integer("quantity").notNull(),
});

// --- CLIENTES ---

export const clients = pgTable("Client", {
  id: uuidPk(),
  name: text("name").notNull(),
  businessName: text("businessName"),
  cuit: text("cuit").unique(),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  ivaCondition: ivaConditionEnum("ivaCondition").notNull().default("CONSUMIDOR_FINAL"),
  priceTierId: uuid("priceTierId")
    .notNull()
    .references(() => priceTiers.id),
  isActive: boolean("isActive").notNull().default(true),
  version: integer("version").notNull().default(0),
  /** Nombre corto para buscar deudores en caja. */
  alias: text("alias"),
  /** Vencimiento de la deuda a nivel cliente (YYYY-MM-DD). */
  dueDate: date("dueDate", { mode: "string" }),
  uncollectible: boolean("uncollectible").notNull().default(false),
  /** Idempotencia del alta rápida desde deudores. */
  clientRequestId: text("clientRequestId"),
  ...timestamps,
});

export const accountTransactions = pgTable("AccountTransaction", {
  id: uuidPk(),
  seq: serial("seq").notNull(),
  clientId: uuid("clientId")
    .notNull()
    .references(() => clients.id),
  type: transactionTypeEnum("type").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  balance: numeric("balance", { precision: 12, scale: 2 }).notNull(),
  description: text("description"),
  orderId: uuid("orderId"),
  cashSessionId: uuid("cashSessionId").references(() => cashSessions.id, { onDelete: "set null" }),
  userId: uuid("userId").references(() => users.id, { onDelete: "set null" }),
  /** Clave de idempotencia del navegador para cobros de deuda en caja. */
  clientRequestId: text("clientRequestId"),
  /** Clave estable por fila de origen de una importación; única entre clientes. */
  importKey: text("importKey"),
  /** Medio de un cobro de deuda (CASH o QR); null = efectivo, anterior a esta columna. */
  paymentMethod: paymentMethodEnum("paymentMethod"),
  ...timestamps,
});

/** Envases prestados (+) o devueltos (-) por cliente; no tocan saldo ni efectivo. */
export const containerMovements = pgTable("ContainerMovement", {
  id: uuidPk(),
  seq: serial("seq").notNull(),
  clientId: uuid("clientId")
    .notNull()
    .references(() => clients.id),
  kind: containerKindEnum("kind").notNull(),
  label: text("label").notNull(),
  quantity: integer("quantity").notNull(),
  note: text("note").notNull(),
  cashSessionId: uuid("cashSessionId").references(() => cashSessions.id, { onDelete: "set null" }),
  userId: uuid("userId").references(() => users.id, { onDelete: "set null" }),
  clientRequestId: text("clientRequestId"),
  importKey: text("importKey"),
  ...timestamps,
});

/** Huella de cada acción de deudores aceptada: un reintento distinto con la misma clave es conflicto. */
export const debtorRequests = pgTable("DebtorRequest", {
  clientRequestId: text("clientRequestId").primaryKey(),
  importKey: text("importKey"),
  clientId: uuid("clientId")
    .notNull()
    .references(() => clients.id),
  fingerprint: text("fingerprint").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: false }).notNull().defaultNow(),
});

// --- INVENTARIO ---

export const inventory = pgTable("Inventory", {
  id: uuidPk(),
  productId: uuid("productId")
    .notNull()
    .unique()
    .references(() => products.id),
  quantity: integer("quantity").notNull().default(0),
  avgCost: numeric("avgCost", { precision: 12, scale: 2 }).notNull().default("0"),
  version: integer("version").notNull().default(0),
  ...timestamps,
});

export const purchaseReceipts = pgTable("PurchaseReceipt", {
  id: uuidPk(),
  reference: text("reference"),
  imageBase64: text("imageBase64").notNull(),
  ...timestamps,
});

export const stockMovements = pgTable("StockMovement", {
  id: uuidPk(),
  productId: uuid("productId")
    .notNull()
    .references(() => products.id),
  type: movementTypeEnum("type").notNull(),
  quantity: integer("quantity").notNull(),
  unitCost: numeric("unitCost", { precision: 12, scale: 2 }),
  reference: text("reference"),
  userId: uuid("userId"),
  receiptId: uuid("receiptId").references(() => purchaseReceipts.id, { onDelete: "set null" }),
  ...timestamps,
});

// --- VENTAS ---

export const orders = pgTable("Order", {
  id: uuidPk(),
  orderNumber: serial("orderNumber").notNull(),
  clientId: uuid("clientId")
    .notNull()
    .references(() => clients.id),
  status: orderStatusEnum("status").notNull().default("PENDING"),
  channel: salesChannelEnum("channel").notNull().default("DISTRIBUIDORA"),
  priceTierId: uuid("priceTierId")
    .notNull()
    .references(() => priceTiers.id),
  subtotal: numeric("subtotal", { precision: 12, scale: 2 }).notNull(),
  total: numeric("total", { precision: 12, scale: 2 }).notNull(),
  deliveryRouteId: uuid("deliveryRouteId"),
  cashSessionId: uuid("cashSessionId"),
  notes: text("notes"),
  /** Browser-generated idempotency key: a retried checkout returns the same order. */
  clientRequestId: text("clientRequestId"),
  /** Only on a QUOTE: how the client will pay and the delivery surcharge its prices include. */
  quotePaymentMethod: paymentMethodEnum("quotePaymentMethod"),
  quoteSurchargePct: numeric("quoteSurchargePct", { precision: 4, scale: 2 }),
  /** A walk-in's label, not a legal name or a customer record. */
  quoteName: text("quoteName"),
  version: integer("version").notNull().default(0),
  ...timestamps,
});

export const orderItems = pgTable("OrderItem", {
  id: uuidPk(),
  orderId: uuid("orderId")
    .notNull()
    .references(() => orders.id),
  productId: uuid("productId")
    .notNull()
    .references(() => products.id),
  quantity: integer("quantity").notNull(),
  listPrice: numeric("listPrice", { precision: 12, scale: 2 }).notNull(),
  unitPrice: numeric("unitPrice", { precision: 12, scale: 2 }).notNull(),
  unitCost: numeric("unitCost", { precision: 12, scale: 2 }).notNull(),
  subtotal: numeric("subtotal", { precision: 12, scale: 2 }).notNull(),
  description: text("description"),
  unitSurcharge: numeric("unitSurcharge", { precision: 12, scale: 2 }).notNull().default("0"),
  surchargeReason: text("surchargeReason"),
  priceChangedById: uuid("priceChangedById").references(() => users.id, { onDelete: "set null" }),
});

export const payments = pgTable("Payment", {
  id: uuidPk(),
  orderId: uuid("orderId")
    .notNull()
    .references(() => orders.id),
  method: paymentMethodEnum("method").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  surcharge: numeric("surcharge", { precision: 12, scale: 2 }).notNull().default("0"),
  ...timestamps,
});

// --- LOGISTICA ---

export const drivers = pgTable("Driver", {
  id: uuidPk(),
  name: text("name").notNull(),
  phone: text("phone"),
  isActive: boolean("isActive").notNull().default(true),
  ...timestamps,
});

export const deliveryRoutes = pgTable("DeliveryRoute", {
  id: uuidPk(),
  date: timestamp("date", { withTimezone: false }).notNull(),
  driverId: uuid("driverId")
    .notNull()
    .references(() => drivers.id),
  vehiclePlate: text("vehiclePlate"),
  status: deliveryRouteStatusEnum("status").notNull().default("PENDING"),
  notes: text("notes"),
  version: integer("version").notNull().default(0),
  ...timestamps,
});

// --- GASTOS OPERATIVOS ---

export const expenses = pgTable("Expense", {
  id: uuidPk(),
  category: expenseCategoryEnum("category").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  description: text("description").notNull(),
  status: expenseStatusEnum("status").notNull().default("ACTIVE"),
  date: timestamp("date", { withTimezone: false }).notNull().defaultNow(),
  ...timestamps,
});

// --- AUTH ---

export const users = pgTable("User", {
  id: uuidPk(),
  username: text("username").notNull().unique(),
  passwordHash: text("passwordHash").notNull(),
  role: userRoleEnum("role").notNull().default("ADMIN"),
  isActive: boolean("isActive").notNull().default(true),
  tokenVersion: integer("tokenVersion").notNull().default(0),
  ...timestamps,
});

// --- SESIONES DE CAJA ---

export const cashSessions = pgTable("CashSession", {
  id: uuidPk(),
  userId: uuid("userId")
    .notNull()
    .references(() => users.id),
  channel: salesChannelEnum("channel").notNull(),
  cajaNumber: integer("cajaNumber").notNull().default(1),
  status: cashSessionStatusEnum("status").notNull().default("OPEN"),
  openingCash: numeric("openingCash", { precision: 12, scale: 2 }).notNull(),
  closingCash: numeric("closingCash", { precision: 12, scale: 2 }),
  openedAt: timestamp("openedAt", { withTimezone: false }).notNull().defaultNow(),
  closedAt: timestamp("closedAt", { withTimezone: false }),
  reconciliationAmount: numeric("reconciliationAmount", { precision: 12, scale: 2 }),
  reconciliationNote: text("reconciliationNote"),
  reconciledAt: timestamp("reconciledAt", { withTimezone: false }),
  reconciledByUserId: uuid("reconciledByUserId").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

/** Accepted form submits; see `$lib/server/submit-key`. */
export const submitKeys = pgTable("SubmitKey", {
  key: uuid("key").primaryKey(),
  createdAt: timestamp("createdAt", { precision: 3 }).notNull().defaultNow(),
});

export const cashEmployees = pgTable("CashEmployee", {
  id: uuidPk(),
  name: text("name").notNull(),
  isActive: boolean("isActive").notNull().default(true),
  ...timestamps,
});

export const cashMovements = pgTable("CashMovement", {
  id: uuidPk(),
  cashSessionId: uuid("cashSessionId")
    .notNull()
    .references(() => cashSessions.id),
  type: cashMovementTypeEnum("type").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  description: text("description").notNull(),
  payee: text("payee"),
  expenseId: uuid("expenseId").unique().references(() => expenses.id),
  status: cashMovementStatusEnum("status").notNull().default("ACTIVE"),
  ...timestamps,
});

// --- FACTURACION ARCA ---

export const invoices = pgTable("Invoice", {
  id: uuidPk(),
  orderId: uuid("orderId")
    .notNull()
    .references(() => orders.id),
  type: invoiceTypeEnum("type").notNull().default("FACTURA_C"),
  status: invoiceStatusEnum("status").notNull().default("PENDING"),
  puntoDeVenta: integer("puntoDeVenta").notNull(),
  numero: integer("numero"),
  cae: text("cae"),
  caeVto: timestamp("caeVto", { withTimezone: false }),
  cuit: text("cuit").notNull(),
  importeTotal: numeric("importeTotal", { precision: 12, scale: 2 }).notNull(),
  arcaRequest: text("arcaRequest"),
  arcaResponse: text("arcaResponse"),
  arcaErrorMsg: text("arcaErrorMsg"),
  // true = CAE simulado (adapter fake). Default true: sin origen declarado se
  // asume simulado, nunca real.
  isMock: boolean("isMock").notNull().default(true),
  ...timestamps,
});

// --- CONFIGURACION ---

export const settings = pgTable("Settings", {
  id: uuidPk(),
  businessName: text("businessName").notNull().default("Sede de Bebidas"),
  address: text("address"),
  phone: text("phone"),
  ticketFooter: text("ticketFooter"),
  whatsappNumber: text("whatsappNumber"),
  cardSurchargePercent: numeric("cardSurchargePercent", { precision: 5, scale: 2 })
    .notNull()
    .default("0"),
  ...timestamps,
});

// --- RELATIONS (for db.query.*.with) ---

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  parent: one(categories, {
    fields: [categories.parentId],
    references: [categories.id],
    relationName: "categoryTree",
  }),
  children: many(categories, { relationName: "categoryTree" }),
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, {
    fields: [products.categoryId],
    references: [categories.id],
  }),
  prices: many(productPrices),
  inventory: one(inventory, {
    fields: [products.id],
    references: [inventory.productId],
  }),
  stockMovements: many(stockMovements),
  orderItems: many(orderItems),
  offerItems: many(offerItems),
}));

export const priceTiersRelations = relations(priceTiers, ({ many }) => ({
  productPrices: many(productPrices),
  clients: many(clients),
  orders: many(orders),
}));

export const productPricesRelations = relations(productPrices, ({ one }) => ({
  product: one(products, { fields: [productPrices.productId], references: [products.id] }),
  priceTier: one(priceTiers, {
    fields: [productPrices.priceTierId],
    references: [priceTiers.id],
  }),
}));

export const offersRelations = relations(offers, ({ many }) => ({
  items: many(offerItems),
}));

export const offerItemsRelations = relations(offerItems, ({ one }) => ({
  offer: one(offers, { fields: [offerItems.offerId], references: [offers.id] }),
  product: one(products, { fields: [offerItems.productId], references: [products.id] }),
}));

export const clientsRelations = relations(clients, ({ one, many }) => ({
  priceTier: one(priceTiers, { fields: [clients.priceTierId], references: [priceTiers.id] }),
  orders: many(orders),
  accountTransactions: many(accountTransactions),
}));

export const accountTransactionsRelations = relations(accountTransactions, ({ one }) => ({
  client: one(clients, { fields: [accountTransactions.clientId], references: [clients.id] }),
  order: one(orders, { fields: [accountTransactions.orderId], references: [orders.id] }),
  cashSession: one(cashSessions, {
    fields: [accountTransactions.cashSessionId],
    references: [cashSessions.id],
  }),
  user: one(users, { fields: [accountTransactions.userId], references: [users.id] }),
}));

export const containerMovementsRelations = relations(containerMovements, ({ one }) => ({
  client: one(clients, { fields: [containerMovements.clientId], references: [clients.id] }),
  cashSession: one(cashSessions, {
    fields: [containerMovements.cashSessionId],
    references: [cashSessions.id],
  }),
  user: one(users, { fields: [containerMovements.userId], references: [users.id] }),
}));

export const inventoryRelations = relations(inventory, ({ one }) => ({
  product: one(products, { fields: [inventory.productId], references: [products.id] }),
}));

export const stockMovementsRelations = relations(stockMovements, ({ one }) => ({
  product: one(products, { fields: [stockMovements.productId], references: [products.id] }),
  user: one(users, { fields: [stockMovements.userId], references: [users.id] }),
  receipt: one(purchaseReceipts, { fields: [stockMovements.receiptId], references: [purchaseReceipts.id] }),
}));

export const purchaseReceiptsRelations = relations(purchaseReceipts, ({ many }) => ({
  stockMovements: many(stockMovements),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  client: one(clients, { fields: [orders.clientId], references: [clients.id] }),
  priceTier: one(priceTiers, { fields: [orders.priceTierId], references: [priceTiers.id] }),
  deliveryRoute: one(deliveryRoutes, {
    fields: [orders.deliveryRouteId],
    references: [deliveryRoutes.id],
  }),
  cashSession: one(cashSessions, {
    fields: [orders.cashSessionId],
    references: [cashSessions.id],
  }),
  items: many(orderItems),
  payments: many(payments),
  accountTransactions: many(accountTransactions),
  invoices: many(invoices),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(products, { fields: [orderItems.productId], references: [products.id] }),
  priceChangedBy: one(users, { fields: [orderItems.priceChangedById], references: [users.id] }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  order: one(orders, { fields: [payments.orderId], references: [orders.id] }),
}));

export const driversRelations = relations(drivers, ({ many }) => ({
  routes: many(deliveryRoutes),
}));

export const deliveryRoutesRelations = relations(deliveryRoutes, ({ one, many }) => ({
  driver: one(drivers, { fields: [deliveryRoutes.driverId], references: [drivers.id] }),
  orders: many(orders),
}));

export const usersRelations = relations(users, ({ many }) => ({
  cashSessions: many(cashSessions, { relationName: "cashSessionUser" }),
  reconciledCashSessions: many(cashSessions, { relationName: "cashSessionReconciledBy" }),
  stockMovements: many(stockMovements),
}));

export const cashSessionsRelations = relations(cashSessions, ({ one, many }) => ({
  user: one(users, {
    fields: [cashSessions.userId],
    references: [users.id],
    relationName: "cashSessionUser",
  }),
  reconciledBy: one(users, {
    fields: [cashSessions.reconciledByUserId],
    references: [users.id],
    relationName: "cashSessionReconciledBy",
  }),
  orders: many(orders),
  movements: many(cashMovements),
  accountTransactions: many(accountTransactions),
}));

export const cashMovementsRelations = relations(cashMovements, ({ one }) => ({
  cashSession: one(cashSessions, {
    fields: [cashMovements.cashSessionId],
    references: [cashSessions.id],
  }),
  expense: one(expenses, {
    fields: [cashMovements.expenseId],
    references: [expenses.id],
  }),
}));

export const expensesRelations = relations(expenses, ({ one }) => ({
  cashMovement: one(cashMovements, {
    fields: [expenses.id],
    references: [cashMovements.expenseId],
  }),
}));

export const invoicesRelations = relations(invoices, ({ one }) => ({
  order: one(orders, { fields: [invoices.orderId], references: [orders.id] }),
}));
