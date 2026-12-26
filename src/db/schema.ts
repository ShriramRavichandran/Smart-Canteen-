import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const businesses = pgTable('businesses', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  ownerUid: text('owner_uid').notNull(),
  address: text('address').notNull().default(''),
  phone: text('phone').notNull().default(''),
  lowStockDefault: integer('low_stock_default').notNull().default(10),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  photoUrl: text('photo_url').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const businessUsers = pgTable(
  'business_users',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    role: text('role').notNull().default('CASHIER'), // OWNER | MANAGER | CASHIER
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('business_users_biz_email_idx').on(table.businessId, table.email),
    index('business_users_user_idx').on(table.userId),
  ],
);

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    category: text('category').notNull().default('Snacks'), // Snacks | Beverages | Bakery | Meals | Sweets | Other
    prepCost: numeric('prep_cost', { precision: 10, scale: 2 }).notNull(),
    sellingPrice: numeric('selling_price', { precision: 10, scale: 2 }).notNull(),
    stockQty: numeric('stock_qty', { precision: 10, scale: 2 }).notNull().default('0'),
    minStock: numeric('min_stock', { precision: 10, scale: 2 }).notNull().default('10'),
    supplier: text('supplier').notNull().default(''),
    unit: text('unit').notNull().default('pcs'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('products_biz_active_idx').on(table.businessId, table.isActive),
    index('products_biz_name_idx').on(table.businessId, table.name),
  ],
);

export const priceHistory = pgTable(
  'price_history',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    oldPrepCost: numeric('old_prep_cost', { precision: 10, scale: 2 }),
    newPrepCost: numeric('new_prep_cost', { precision: 10, scale: 2 }).notNull(),
    oldSellingPrice: numeric('old_selling_price', { precision: 10, scale: 2 }),
    newSellingPrice: numeric('new_selling_price', { precision: 10, scale: 2 }).notNull(),
    reason: text('reason').notNull().default(''),
    changedByUserId: integer('changed_by_user_id')
      .notNull()
      .references(() => users.id),
    changedAt: timestamp('changed_at').defaultNow().notNull(),
  },
  (table) => [
    index('price_history_product_idx').on(table.businessId, table.productId),
  ],
);

export const sales = pgTable(
  'sales',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    clientUuid: text('client_uuid').notNull().unique(),
    saleDate: text('sale_date').notNull(), // YYYY-MM-DD
    entryType: text('entry_type').notNull().default('DAILY_CLOSING'), // DAILY_CLOSING | CASHIER_SHIFT
    status: text('status').notNull().default('COMPLETED'), // DRAFT | COMPLETED
    shiftLabel: text('shift_label').notNull().default('Main Closing'),
    notes: text('notes').notNull().default(''),
    totalQty: numeric('total_qty', { precision: 12, scale: 2 }).notNull().default('0'),
    totalRevenue: numeric('total_revenue', { precision: 12, scale: 2 }).notNull().default('0'),
    totalCost: numeric('total_cost', { precision: 12, scale: 2 }).notNull().default('0'),
    totalProfit: numeric('total_profit', { precision: 12, scale: 2 }).notNull().default('0'),
    recordedByUserId: integer('recorded_by_user_id')
      .notNull()
      .references(() => users.id),
    recordedByEmail: text('recorded_by_email').notNull(),
    updatedByUserId: integer('updated_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('sales_biz_date_idx').on(table.businessId, table.saleDate),
    index('sales_biz_status_idx').on(table.businessId, table.status),
  ],
);

export const saleItems = pgTable(
  'sale_items',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    saleId: integer('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    categorySnapshot: text('category_snapshot').notNull(),
    quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 10, scale: 2 }).notNull(),
    lineRevenue: numeric('line_revenue', { precision: 12, scale: 2 }).notNull(),
    lineCost: numeric('line_cost', { precision: 12, scale: 2 }).notNull(),
    lineProfit: numeric('line_profit', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [
    index('sale_items_sale_idx').on(table.saleId),
    index('sale_items_biz_product_idx').on(table.businessId, table.productId),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    userEmail: text('user_email').notNull(),
    userRole: text('user_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(), // PRODUCT | PRICE | SALE | BUSINESS | USER
    entityId: integer('entity_id'),
    summary: text('summary').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_biz_created_idx').on(table.businessId, table.createdAt),
  ],
);

export const ingredients = pgTable(
  'ingredients',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    unit: text('unit').notNull().default('kg'), // g | kg | ml | L | pcs
    costPerUnit: numeric('cost_per_unit', { precision: 12, scale: 4 }).notNull().default('0'),
    stockQty: numeric('stock_qty', { precision: 12, scale: 2 }).notNull().default('0'),
    minStock: numeric('min_stock', { precision: 12, scale: 2 }).notNull().default('0'),
    supplier: text('supplier').notNull().default(''),
    expiryDate: text('expiry_date'), // YYYY-MM-DD nullable
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('ingredients_biz_name_idx').on(table.businessId, table.name),
  ],
);

export const groceryPurchases = pgTable(
  'grocery_purchases',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    ingredientId: integer('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'restrict' }),
    ingredientNameSnapshot: text('ingredient_name_snapshot').notNull(),
    quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull(),
    unit: text('unit').notNull(),
    totalCost: numeric('total_cost', { precision: 12, scale: 2 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 12, scale: 4 }).notNull(),
    purchaseDate: text('purchase_date').notNull(), // YYYY-MM-DD
    supplier: text('supplier').notNull().default(''),
    expiryDate: text('expiry_date'),
    notes: text('notes').notNull().default(''),
    recordedByUserId: integer('recorded_by_user_id')
      .notNull()
      .references(() => users.id),
    recordedByEmail: text('recorded_by_email').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('grocery_purchases_biz_date_idx').on(table.businessId, table.purchaseDate),
    index('grocery_purchases_ingredient_idx').on(table.ingredientId),
  ],
);

export const recipes = pgTable(
  'recipes',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    ingredientId: integer('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'restrict' }),
    qtyPerUnit: numeric('qty_per_unit', { precision: 12, scale: 3 }).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('recipes_biz_prod_ing_idx').on(table.businessId, table.productId, table.ingredientId),
    index('recipes_product_idx').on(table.productId),
  ],
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    ingredientId: integer('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'cascade' }),
    movementType: text('movement_type').notNull(), // PURCHASE | SALE_CONSUMPTION | SALE_REVERSAL | ADJUSTMENT | PURCHASE_EDIT | PURCHASE_DELETE
    qtyDelta: numeric('qty_delta', { precision: 12, scale: 2 }).notNull(),
    costSnapshot: numeric('cost_snapshot', { precision: 12, scale: 2 }).notNull().default('0'),
    referenceType: text('reference_type').notNull(), // PURCHASE | SALE | MANUAL
    referenceId: integer('reference_id'),
    movementDate: text('movement_date').notNull(),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('stock_movements_biz_ing_idx').on(table.businessId, table.ingredientId),
    index('stock_movements_biz_date_idx').on(table.businessId, table.movementDate),
  ],
);

export const cylinderRecords = pgTable(
  'cylinder_records',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    purchaseDate: text('purchase_date').notNull(), // YYYY-MM-DD
    startDate: text('start_date'),
    replacementDate: text('replacement_date'),
    cylinderCount: integer('cylinder_count').notNull().default(1),
    cost: numeric('cost', { precision: 12, scale: 2 }).notNull(),
    supplier: text('supplier').notNull().default(''),
    estimatedDays: integer('estimated_days').notNull().default(15),
    notes: text('notes').notNull().default(''),
    recordedByUserId: integer('recorded_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('cylinder_records_biz_date_idx').on(table.businessId, table.purchaseDate),
  ],
);

export const expenses = pgTable(
  'expenses',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    category: text('category').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    expenseDate: text('expense_date').notNull(), // YYYY-MM-DD
    description: text('description').notNull().default(''),
    sourceType: text('source_type').notNull().default('MANUAL'), // MANUAL | CYLINDER
    sourceId: integer('source_id'),
    recordedByUserId: integer('recorded_by_user_id')
      .notNull()
      .references(() => users.id),
    recordedByEmail: text('recorded_by_email').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('expenses_biz_date_idx').on(table.businessId, table.expenseDate),
    index('expenses_biz_source_idx').on(table.businessId, table.sourceType, table.sourceId),
  ],
);
