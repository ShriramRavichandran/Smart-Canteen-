import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  businesses,
  businessUsers,
  cylinderRecords,
  expenses,
  groceryPurchases,
  ingredients,
  priceHistory,
  products,
  recipes,
  saleItems,
  sales,
  stockMovements,
  users,
} from './schema.ts';
import type { AuthContext, UserRole } from '../middleware/auth.ts';
import type {
  AuditLogRecord,
  DashboardSummary,
  PriceHistoryRecord,
  ProductCategory,
  ProductRecord,
  SaleEntryType,
  SaleRecord,
  SaleStatus,
  TeamMemberRecord,
} from '../types/api.ts';

function toNum(val: string | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : 0;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function toFixed2(val: number): string {
  return round2(val).toFixed(2);
}

function dateISO(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class AppError extends Error {
  status: number;
  details?: Record<string, unknown>;
  constructor(message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function resolveAuthContext(
  uid: string,
  email: string,
  displayName?: string,
  photoUrl?: string,
): Promise<{ ctx: AuthContext; business: typeof businesses.$inferSelect }> {
  try {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = (displayName ?? '').trim();
    const cleanPhoto = (photoUrl ?? '').trim();

    return await db.transaction(async (tx) => {
      const [userRow] = await tx
        .insert(users)
        .values({
          uid,
          email: cleanEmail,
          displayName: cleanName,
          photoUrl: cleanPhoto,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: cleanEmail,
            displayName: cleanName || sql`${users.displayName}`,
            photoUrl: cleanPhoto || sql`${users.photoUrl}`,
            updatedAt: new Date(),
          },
        })
        .returning();

      // Check existing membership by userId first
      let [membership] = await tx
        .select()
        .from(businessUsers)
        .where(and(eq(businessUsers.userId, userRow.id), eq(businessUsers.isActive, true)))
        .limit(1);

      // Or check email invite
      if (!membership) {
        [membership] = await tx
          .select()
          .from(businessUsers)
          .where(and(eq(businessUsers.email, cleanEmail), eq(businessUsers.isActive, true)))
          .limit(1);

        if (membership) {
          [membership] = await tx
            .update(businessUsers)
            .set({ userId: userRow.id })
            .where(eq(businessUsers.id, membership.id))
            .returning();
        }
      }

      let bizRow: typeof businesses.$inferSelect | undefined;

      if (membership) {
        [bizRow] = await tx
          .select()
          .from(businesses)
          .where(eq(businesses.id, membership.businessId))
          .limit(1);
      }

      if (!membership || !bizRow) {
        const firstName = cleanName ? cleanName.split(' ')[0] : '';
        const defaultName = firstName ? `${firstName}'s Smart Canteen` : 'My Smart Canteen';
        [bizRow] = await tx
          .insert(businesses)
          .values({
            name: defaultName,
            ownerUid: uid,
          })
          .returning();

        [membership] = await tx
          .insert(businessUsers)
          .values({
            businessId: bizRow.id,
            userId: userRow.id,
            email: cleanEmail,
            role: 'OWNER',
            isActive: true,
          })
          .returning();
      }

      return {
        ctx: {
          userId: userRow.id,
          uid,
          email: cleanEmail,
          displayName: userRow.displayName,
          photoUrl: userRow.photoUrl,
          businessId: bizRow.id,
          role: membership.role as UserRole,
        },
        business: bizRow,
      };
    });
  } catch (error) {
    console.error('Database auth resolution failed:', error);
    throw new Error('Unable to load your workspace right now.', { cause: error });
  }
}

export async function updateBusinessProfile(
  ctx: AuthContext,
  data: { name: string; address: string; phone: string; lowStockDefault: number },
) {
  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(businesses)
        .set({
          name: data.name,
          address: data.address,
          phone: data.phone,
          lowStockDefault: data.lowStockDefault,
          updatedAt: new Date(),
        })
        .where(eq(businesses.id, ctx.businessId))
        .returning();

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'UPDATE_BUSINESS',
        entityType: 'BUSINESS',
        entityId: ctx.businessId,
        summary: `Updated canteen profile "${data.name}"`,
      });

      return updated;
    });
  } catch (error) {
    console.error('Failed to update business profile:', error);
    throw new Error('Database update failed. Please try again.', { cause: error });
  }
}

export async function listProducts(ctx: AuthContext, includeInactive = true): Promise<ProductRecord[]> {
  try {
    const productRows = await db
      .select()
      .from(products)
      .where(
        includeInactive
          ? eq(products.businessId, ctx.businessId)
          : and(eq(products.businessId, ctx.businessId), eq(products.isActive, true)),
      )
      .orderBy(desc(products.isActive), products.category, products.name);

    if (productRows.length === 0) return [];

    const productIds = productRows.map((p) => p.id);

    // Fetch latest price history entries for previous selling prices
    const historyRows = await db
      .select({
        productId: priceHistory.productId,
        oldSellingPrice: priceHistory.oldSellingPrice,
        changedAt: priceHistory.changedAt,
      })
      .from(priceHistory)
      .where(
        and(
          eq(priceHistory.businessId, ctx.businessId),
          inArray(priceHistory.productId, productIds),
        ),
      )
      .orderBy(desc(priceHistory.changedAt), desc(priceHistory.id));

    const prevPriceMap = new Map<number, number | null>();
    for (const h of historyRows) {
      if (!prevPriceMap.has(h.productId) && h.oldSellingPrice !== null) {
        prevPriceMap.set(h.productId, toNum(h.oldSellingPrice));
      }
    }

    // Aggregate total completed sold quantities per product
    const soldRows = await db
      .select({
        productId: saleItems.productId,
        totalQty: sql<string>`COALESCE(SUM(${saleItems.quantity}), 0)`,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .where(
        and(
          eq(saleItems.businessId, ctx.businessId),
          eq(sales.status, 'COMPLETED'),
        ),
      )
      .groupBy(saleItems.productId);

    const soldMap = new Map<number, number>();
    for (const row of soldRows) {
      soldMap.set(row.productId, toNum(row.totalQty));
    }

    return productRows.map((p) => {
      const prepCost = toNum(p.prepCost);
      const sellingPrice = toNum(p.sellingPrice);
      const profitPerItem = round2(sellingPrice - prepCost);
      const marginPercent = sellingPrice > 0 ? round2((profitPerItem / sellingPrice) * 100) : 0;
      return {
        id: p.id,
        name: p.name,
        category: p.category as ProductCategory,
        prepCost,
        sellingPrice,
        previousSellingPrice: prevPriceMap.get(p.id) ?? null,
        profitPerItem,
        marginPercent,
        stockQty: toNum(p.stockQty),
        minStock: toNum(p.minStock),
        supplier: p.supplier,
        unit: p.unit,
        isActive: p.isActive,
        totalSoldQty: soldMap.get(p.id) ?? 0,
        updatedAt: p.updatedAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Failed to list products:', error);
    throw new Error('Failed to load food items.', { cause: error });
  }
}

export async function createProduct(
  ctx: AuthContext,
  input: {
    name: string;
    category: ProductCategory;
    prepCost: number;
    sellingPrice: number;
    stockQty: number;
    minStock: number;
    supplier: string;
    unit: string;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(products)
        .values({
          businessId: ctx.businessId,
          name: input.name.trim(),
          category: input.category,
          prepCost: toFixed2(input.prepCost),
          sellingPrice: toFixed2(input.sellingPrice),
          stockQty: toFixed2(input.stockQty),
          minStock: toFixed2(input.minStock),
          supplier: input.supplier.trim(),
          unit: input.unit.trim() || 'pcs',
          isActive: true,
        })
        .returning();

      await tx.insert(priceHistory).values({
        businessId: ctx.businessId,
        productId: created.id,
        oldPrepCost: null,
        newPrepCost: toFixed2(input.prepCost),
        oldSellingPrice: null,
        newSellingPrice: toFixed2(input.sellingPrice),
        reason: 'Initial price',
        changedByUserId: ctx.userId,
      });

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'CREATE_PRODUCT',
        entityType: 'PRODUCT',
        entityId: created.id,
        summary: `Added "${created.name}" (${created.category}) at ₹${toNum(created.sellingPrice)} selling / ₹${toNum(created.prepCost)} cost`,
      });

      return created;
    });
  } catch (error) {
    console.error('Failed to create product:', error);
    throw new Error('Failed to add food item.', { cause: error });
  }
}

export async function updateProduct(
  ctx: AuthContext,
  productId: number,
  input: {
    name: string;
    category: ProductCategory;
    stockQty: number;
    minStock: number;
    supplier: string;
    unit: string;
    prepCost?: number;
    sellingPrice?: number;
    priceReason?: string;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
        .limit(1);

      if (!existing) throw new AppError('Food item not found.', 404);

      const newPrep = input.prepCost !== undefined ? input.prepCost : toNum(existing.prepCost);
      const newSell = input.sellingPrice !== undefined ? input.sellingPrice : toNum(existing.sellingPrice);
      const priceChanged =
        round2(newPrep) !== round2(toNum(existing.prepCost)) ||
        round2(newSell) !== round2(toNum(existing.sellingPrice));

      const [updated] = await tx
        .update(products)
        .set({
          name: input.name.trim(),
          category: input.category,
          stockQty: toFixed2(input.stockQty),
          minStock: toFixed2(input.minStock),
          supplier: input.supplier.trim(),
          unit: input.unit.trim() || 'pcs',
          prepCost: toFixed2(newPrep),
          sellingPrice: toFixed2(newSell),
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
        .returning();

      if (priceChanged) {
        await tx.insert(priceHistory).values({
          businessId: ctx.businessId,
          productId: updated.id,
          oldPrepCost: existing.prepCost,
          newPrepCost: toFixed2(newPrep),
          oldSellingPrice: existing.sellingPrice,
          newSellingPrice: toFixed2(newSell),
          reason: (input.priceReason ?? '').trim() || 'Price updated',
          changedByUserId: ctx.userId,
        });
      }

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: priceChanged ? 'UPDATE_PRICE' : 'UPDATE_PRODUCT',
        entityType: priceChanged ? 'PRICE' : 'PRODUCT',
        entityId: updated.id,
        summary: priceChanged
          ? `Updated "${updated.name}" price: ₹${toNum(existing.sellingPrice)} → ₹${round2(newSell)} (cost ₹${toNum(existing.prepCost)} → ₹${round2(newPrep)})`
          : `Updated "${updated.name}" details (stock: ${round2(input.stockQty)} ${updated.unit})`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update product:', error);
    throw new Error('Failed to update food item.', { cause: error });
  }
}

export async function updateProductPrice(
  ctx: AuthContext,
  productId: number,
  input: { prepCost: number; sellingPrice: number; reason: string },
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
        .limit(1);

      if (!existing) throw new AppError('Food item not found.', 404);

      const [updated] = await tx
        .update(products)
        .set({
          prepCost: toFixed2(input.prepCost),
          sellingPrice: toFixed2(input.sellingPrice),
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
        .returning();

      await tx.insert(priceHistory).values({
        businessId: ctx.businessId,
        productId,
        oldPrepCost: existing.prepCost,
        newPrepCost: toFixed2(input.prepCost),
        oldSellingPrice: existing.sellingPrice,
        newSellingPrice: toFixed2(input.sellingPrice),
        reason: input.reason.trim() || 'Price revision',
        changedByUserId: ctx.userId,
      });

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'UPDATE_PRICE',
        entityType: 'PRICE',
        entityId: productId,
        summary: `Changed price for "${existing.name}": ₹${toNum(existing.sellingPrice)} → ₹${round2(input.sellingPrice)} (cost ₹${toNum(existing.prepCost)} → ₹${round2(input.prepCost)})`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update product price:', error);
    throw new Error('Failed to update price.', { cause: error });
  }
}

export async function setProductActiveStatus(ctx: AuthContext, productId: number, isActive: boolean) {
  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(products)
        .set({ isActive, updatedAt: new Date() })
        .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
        .returning();

      if (!updated) throw new AppError('Food item not found.', 404);

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: isActive ? 'REACTIVATE_PRODUCT' : 'DEACTIVATE_PRODUCT',
        entityType: 'PRODUCT',
        entityId: updated.id,
        summary: `${isActive ? 'Reactivated' : 'Deactivated'} "${updated.name}"`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to toggle product status:', error);
    throw new Error('Failed to update item status.', { cause: error });
  }
}

export async function getProductPriceHistory(
  ctx: AuthContext,
  productId: number,
): Promise<PriceHistoryRecord[]> {
  try {
    const rows = await db
      .select({
        id: priceHistory.id,
        productId: priceHistory.productId,
        oldPrepCost: priceHistory.oldPrepCost,
        newPrepCost: priceHistory.newPrepCost,
        oldSellingPrice: priceHistory.oldSellingPrice,
        newSellingPrice: priceHistory.newSellingPrice,
        reason: priceHistory.reason,
        changedAt: priceHistory.changedAt,
        changedByEmail: users.email,
      })
      .from(priceHistory)
      .innerJoin(users, eq(priceHistory.changedByUserId, users.id))
      .where(
        and(eq(priceHistory.businessId, ctx.businessId), eq(priceHistory.productId, productId)),
      )
      .orderBy(desc(priceHistory.changedAt), desc(priceHistory.id));

    return rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      oldPrepCost: r.oldPrepCost !== null ? toNum(r.oldPrepCost) : null,
      newPrepCost: toNum(r.newPrepCost),
      oldSellingPrice: r.oldSellingPrice !== null ? toNum(r.oldSellingPrice) : null,
      newSellingPrice: toNum(r.newSellingPrice),
      reason: r.reason,
      changedByEmail: r.changedByEmail,
      changedAt: r.changedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to fetch price history:', error);
    throw new Error('Failed to load price history.', { cause: error });
  }
}

export async function seedSampleCanteenMenu(ctx: AuthContext): Promise<{ inserted: number }> {
  const sampleItems: Array<{
    name: string;
    category: ProductCategory;
    prepCost: number;
    sellingPrice: number;
    stockQty: number;
    minStock: number;
    supplier: string;
    unit: string;
  }> = [
    { name: 'Samosa', category: 'Snacks', prepCost: 6, sellingPrice: 12, stockQty: 45, minStock: 15, supplier: 'In-house Kitchen', unit: 'pcs' },
    { name: 'Veg Puff', category: 'Bakery', prepCost: 9, sellingPrice: 18, stockQty: 30, minStock: 12, supplier: 'Sri Ganesh Bakery', unit: 'pcs' },
    { name: 'Masala Tea', category: 'Beverages', prepCost: 5, sellingPrice: 12, stockQty: 80, minStock: 20, supplier: 'In-house Kitchen', unit: 'cup' },
    { name: 'Filter Coffee', category: 'Beverages', prepCost: 7, sellingPrice: 15, stockQty: 50, minStock: 15, supplier: 'In-house Kitchen', unit: 'cup' },
    { name: 'Veg Sandwich', category: 'Snacks', prepCost: 12, sellingPrice: 25, stockQty: 20, minStock: 8, supplier: 'In-house Kitchen', unit: 'pcs' },
    { name: 'Bread Bajji', category: 'Snacks', prepCost: 5, sellingPrice: 12, stockQty: 35, minStock: 12, supplier: 'In-house Kitchen', unit: 'pcs' },
    { name: 'Bun Butter Jam', category: 'Bakery', prepCost: 8, sellingPrice: 16, stockQty: 18, minStock: 10, supplier: 'Sri Ganesh Bakery', unit: 'pcs' },
    { name: 'Egg Puff', category: 'Bakery', prepCost: 11, sellingPrice: 22, stockQty: 24, minStock: 10, supplier: 'Sri Ganesh Bakery', unit: 'pcs' },
    { name: 'Lemon Juice', category: 'Beverages', prepCost: 5, sellingPrice: 15, stockQty: 40, minStock: 10, supplier: 'In-house Kitchen', unit: 'glass' },
    { name: 'Mini Veg Meals', category: 'Meals', prepCost: 38, sellingPrice: 65, stockQty: 15, minStock: 8, supplier: 'In-house Kitchen', unit: 'plate' },
    { name: 'Mysore Pak', category: 'Sweets', prepCost: 10, sellingPrice: 20, stockQty: 8, minStock: 10, supplier: 'Lakshmi Sweets', unit: 'pcs' },
    { name: 'Salt Biscuits Pack', category: 'Other', prepCost: 7, sellingPrice: 10, stockQty: 28, minStock: 12, supplier: 'Metro Wholesale', unit: 'pack' },
  ];

  try {
    return await db.transaction(async (tx) => {
      const existing = await tx
        .select({ name: products.name })
        .from(products)
        .where(eq(products.businessId, ctx.businessId));

      const existingSet = new Set(existing.map((e) => e.name.trim().toLowerCase()));
      const toInsert = sampleItems.filter((item) => !existingSet.has(item.name.toLowerCase()));

      if (toInsert.length === 0) {
        return { inserted: 0 };
      }

      for (const item of toInsert) {
        const [created] = await tx
          .insert(products)
          .values({
            businessId: ctx.businessId,
            name: item.name,
            category: item.category,
            prepCost: toFixed2(item.prepCost),
            sellingPrice: toFixed2(item.sellingPrice),
            stockQty: toFixed2(item.stockQty),
            minStock: toFixed2(item.minStock),
            supplier: item.supplier,
            unit: item.unit,
            isActive: true,
          })
          .returning();

        await tx.insert(priceHistory).values({
          businessId: ctx.businessId,
          productId: created.id,
          oldPrepCost: null,
          newPrepCost: toFixed2(item.prepCost),
          oldSellingPrice: null,
          newSellingPrice: toFixed2(item.sellingPrice),
          reason: 'Starter menu loaded',
          changedByUserId: ctx.userId,
        });
      }

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'SEED_MENU',
        entityType: 'PRODUCT',
        entityId: null,
        summary: `Loaded ${toInsert.length} starter Indian canteen menu items`,
      });

      return { inserted: toInsert.length };
    });
  } catch (error) {
    console.error('Failed to seed sample menu:', error);
    throw new Error('Failed to load starter menu.', { cause: error });
  }
}

export interface SaleLineInput {
  productId: number;
  quantity: number;
  unitPrice?: number;
}

export async function createSale(
  ctx: AuthContext,
  input: {
    clientUuid: string;
    saleDate: string;
    entryType: SaleEntryType;
    status: SaleStatus;
    shiftLabel: string;
    notes: string;
    items: SaleLineInput[];
  },
): Promise<{ sale: SaleRecord; idempotentReplay: boolean }> {
  try {
    return await db.transaction(async (tx) => {
      // Idempotency check
      const [existingByUuid] = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.businessId, ctx.businessId), eq(sales.clientUuid, input.clientUuid)))
        .limit(1);

      if (existingByUuid) {
        const items = await tx
          .select()
          .from(saleItems)
          .where(eq(saleItems.saleId, existingByUuid.id));
        return { sale: mapSaleRow(existingByUuid, items), idempotentReplay: true };
      }

      // Duplicate completed DAILY_CLOSING guard
      if (input.entryType === 'DAILY_CLOSING' && input.status === 'COMPLETED') {
        const [dupClosing] = await tx
          .select({ id: sales.id })
          .from(sales)
          .where(
            and(
              eq(sales.businessId, ctx.businessId),
              eq(sales.saleDate, input.saleDate),
              eq(sales.entryType, 'DAILY_CLOSING'),
              eq(sales.status, 'COMPLETED'),
            ),
          )
          .limit(1);

        if (dupClosing) {
          throw new AppError(
            `A completed daily closing already exists for ${input.saleDate}. Edit that record or submit a separate cashier shift.`,
            409,
            { existingSaleId: dupClosing.id },
          );
        }
      }

      const activeItems = input.items.filter((i) => i.quantity > 0);
      if (activeItems.length === 0 && input.status === 'COMPLETED') {
        throw new AppError('Enter a sold quantity for at least one item before saving.', 400);
      }

      const productIds = activeItems.map((i) => i.productId);
      const dbProducts =
        productIds.length > 0
          ? await tx
              .select()
              .from(products)
              .where(
                and(eq(products.businessId, ctx.businessId), inArray(products.id, productIds)),
              )
          : [];
      const productMap = new Map(dbProducts.map((p) => [p.id, p]));

      let totalQty = 0;
      let totalRevenue = 0;
      let totalCost = 0;

      const preparedLines: Array<{
        productId: number;
        productNameSnapshot: string;
        categorySnapshot: string;
        quantity: number;
        unitPrice: number;
        unitCost: number;
        lineRevenue: number;
        lineCost: number;
        lineProfit: number;
      }> = [];

      for (const line of activeItems) {
        const prod = productMap.get(line.productId);
        if (!prod) {
          throw new AppError(`Product ID ${line.productId} does not belong to your canteen.`, 400);
        }
        // Only OWNER / MANAGER can override selling price on a sale line
        const canOverridePrice = ctx.role === 'OWNER' || ctx.role === 'MANAGER';
        const unitPrice =
          canOverridePrice && line.unitPrice !== undefined ? round2(line.unitPrice) : toNum(prod.sellingPrice);
        const unitCost = toNum(prod.prepCost);
        const qty = round2(line.quantity);
        const lineRevenue = round2(qty * unitPrice);
        const lineCost = round2(qty * unitCost);
        const lineProfit = round2(lineRevenue - lineCost);

        totalQty += qty;
        totalRevenue += lineRevenue;
        totalCost += lineCost;

        preparedLines.push({
          productId: prod.id,
          productNameSnapshot: prod.name,
          categorySnapshot: prod.category,
          quantity: qty,
          unitPrice,
          unitCost,
          lineRevenue,
          lineCost,
          lineProfit,
        });
      }

      const totalProfit = round2(totalRevenue - totalCost);

      const [saleRow] = await tx
        .insert(sales)
        .values({
          businessId: ctx.businessId,
          clientUuid: input.clientUuid,
          saleDate: input.saleDate,
          entryType: input.entryType,
          status: input.status,
          shiftLabel: input.shiftLabel.trim() || (input.entryType === 'DAILY_CLOSING' ? 'Main Closing' : 'Cashier Shift'),
          notes: input.notes.trim(),
          totalQty: toFixed2(totalQty),
          totalRevenue: toFixed2(totalRevenue),
          totalCost: toFixed2(totalCost),
          totalProfit: toFixed2(totalProfit),
          recordedByUserId: ctx.userId,
          recordedByEmail: ctx.email,
          updatedByUserId: ctx.userId,
        })
        .returning();

      let insertedItems: Array<typeof saleItems.$inferSelect> = [];
      if (preparedLines.length > 0) {
        insertedItems = await tx
          .insert(saleItems)
          .values(
            preparedLines.map((l) => ({
              businessId: ctx.businessId,
              saleId: saleRow.id,
              productId: l.productId,
              productNameSnapshot: l.productNameSnapshot,
              categorySnapshot: l.categorySnapshot,
              quantity: toFixed2(l.quantity),
              unitPrice: toFixed2(l.unitPrice),
              unitCost: toFixed2(l.unitCost),
              lineRevenue: toFixed2(l.lineRevenue),
              lineCost: toFixed2(l.lineCost),
              lineProfit: toFixed2(l.lineProfit),
            })),
          )
          .returning();

        // Deduct product stock and recipe ingredients atomically for completed sales
        if (input.status === 'COMPLETED') {
          for (const l of preparedLines) {
            await tx
              .update(products)
              .set({
                stockQty: sql`GREATEST(0, ${products.stockQty} - ${toFixed2(l.quantity)}::numeric)`,
                updatedAt: new Date(),
              })
              .where(and(eq(products.id, l.productId), eq(products.businessId, ctx.businessId)));
          }

          // Recipe-based raw material deduction + COGS consumption log
          const soldProdIds = preparedLines.map((l) => l.productId);
          const recipeRows = await tx
            .select({
              productId: recipes.productId,
              ingredientId: recipes.ingredientId,
              qtyPerUnit: recipes.qtyPerUnit,
              costPerUnit: ingredients.costPerUnit,
            })
            .from(recipes)
            .innerJoin(ingredients, eq(recipes.ingredientId, ingredients.id))
            .where(
              and(eq(recipes.businessId, ctx.businessId), inArray(recipes.productId, soldProdIds)),
            );

          const soldQtyMap = new Map(preparedLines.map((l) => [l.productId, l.quantity]));
          for (const r of recipeRows) {
            const soldQty = soldQtyMap.get(r.productId) ?? 0;
            const consumeQty = round2(soldQty * toNum(r.qtyPerUnit));
            if (consumeQty <= 0) continue;
            await tx
              .update(ingredients)
              .set({
                stockQty: sql`GREATEST(0, ${ingredients.stockQty} - ${toFixed2(consumeQty)}::numeric)`,
                updatedAt: new Date(),
              })
              .where(and(eq(ingredients.id, r.ingredientId), eq(ingredients.businessId, ctx.businessId)));

            await tx.insert(stockMovements).values({
              businessId: ctx.businessId,
              ingredientId: r.ingredientId,
              movementType: 'SALE_CONSUMPTION',
              qtyDelta: toFixed2(-consumeQty),
              costSnapshot: toFixed2(consumeQty * toNum(r.costPerUnit)),
              referenceType: 'SALE',
              referenceId: saleRow.id,
              movementDate: input.saleDate,
              note: `Used for sale #${saleRow.id}`,
            });
          }
        }
      }

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: input.status === 'DRAFT' ? 'SAVE_SALE_DRAFT' : 'SUBMIT_SALE',
        entityType: 'SALE',
        entityId: saleRow.id,
        summary: `${input.status === 'DRAFT' ? 'Saved draft' : 'Recorded'} ${input.entryType === 'DAILY_CLOSING' ? 'daily closing' : 'cashier shift'} for ${input.saleDate}: ${round2(totalQty)} items, ₹${round2(totalRevenue)} revenue`,
      });

      return { sale: mapSaleRow(saleRow, insertedItems), idempotentReplay: false };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to create sale:', error);
    throw new Error('Failed to save sales entry.', { cause: error });
  }
}

export async function updateSale(
  ctx: AuthContext,
  saleId: number,
  input: {
    saleDate: string;
    entryType: SaleEntryType;
    status: SaleStatus;
    shiftLabel: string;
    notes: string;
    items: SaleLineInput[];
  },
): Promise<SaleRecord> {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.id, saleId), eq(sales.businessId, ctx.businessId)))
        .limit(1);

      if (!existing) throw new AppError('Sales record not found.', 404);

      if (ctx.role === 'CASHIER' && existing.recordedByUserId !== ctx.userId) {
        throw new AppError('Cashiers can only edit their own sales records.', 403);
      }

      if (input.entryType === 'DAILY_CLOSING' && input.status === 'COMPLETED') {
        const [dup] = await tx
          .select({ id: sales.id })
          .from(sales)
          .where(
            and(
              eq(sales.businessId, ctx.businessId),
              eq(sales.saleDate, input.saleDate),
              eq(sales.entryType, 'DAILY_CLOSING'),
              eq(sales.status, 'COMPLETED'),
            ),
          )
          .limit(1);
        if (dup && dup.id !== saleId) {
          throw new AppError(
            `Another completed daily closing already exists for ${input.saleDate}.`,
            409,
            { existingSaleId: dup.id },
          );
        }
      }

      const oldItems = await tx
        .select()
        .from(saleItems)
        .where(and(eq(saleItems.saleId, saleId), eq(saleItems.businessId, ctx.businessId)));

      // Preserve historical unit prices/costs when editing existing lines on the same sale
      const oldItemMap = new Map(oldItems.map((i) => [i.productId, i]));

      // Revert old stock & recipe ingredient deductions if previous record was COMPLETED
      if (existing.status === 'COMPLETED') {
        for (const old of oldItems) {
          await tx
            .update(products)
            .set({
              stockQty: sql`${products.stockQty} + ${old.quantity}::numeric`,
              updatedAt: new Date(),
            })
            .where(and(eq(products.id, old.productId), eq(products.businessId, ctx.businessId)));
        }

        const prevMovements = await tx
          .select()
          .from(stockMovements)
          .where(
            and(
              eq(stockMovements.businessId, ctx.businessId),
              eq(stockMovements.referenceType, 'SALE'),
              eq(stockMovements.referenceId, saleId),
              eq(stockMovements.movementType, 'SALE_CONSUMPTION'),
            ),
          );

        for (const m of prevMovements) {
          const restoreQty = Math.abs(toNum(m.qtyDelta));
          if (restoreQty <= 0) continue;
          await tx
            .update(ingredients)
            .set({
              stockQty: sql`${ingredients.stockQty} + ${toFixed2(restoreQty)}::numeric`,
              updatedAt: new Date(),
            })
            .where(and(eq(ingredients.id, m.ingredientId), eq(ingredients.businessId, ctx.businessId)));

          await tx.insert(stockMovements).values({
            businessId: ctx.businessId,
            ingredientId: m.ingredientId,
            movementType: 'SALE_REVERSAL',
            qtyDelta: toFixed2(restoreQty),
            costSnapshot: m.costSnapshot,
            referenceType: 'SALE',
            referenceId: saleId,
            movementDate: existing.saleDate,
            note: `Reverted prior sale #${saleId} edit`,
          });
        }
      }

      const activeItems = input.items.filter((i) => i.quantity > 0);
      if (activeItems.length === 0 && input.status === 'COMPLETED') {
        throw new AppError('Enter a sold quantity for at least one item before saving.', 400);
      }

      const productIds = activeItems.map((i) => i.productId);
      const dbProducts =
        productIds.length > 0
          ? await tx
              .select()
              .from(products)
              .where(
                and(eq(products.businessId, ctx.businessId), inArray(products.id, productIds)),
              )
          : [];
      const productMap = new Map(dbProducts.map((p) => [p.id, p]));

      let totalQty = 0;
      let totalRevenue = 0;
      let totalCost = 0;

      const preparedLines: Array<{
        productId: number;
        productNameSnapshot: string;
        categorySnapshot: string;
        quantity: number;
        unitPrice: number;
        unitCost: number;
        lineRevenue: number;
        lineCost: number;
        lineProfit: number;
      }> = [];

      const canOverridePrice = ctx.role === 'OWNER' || ctx.role === 'MANAGER';

      for (const line of activeItems) {
        const prod = productMap.get(line.productId);
        const prevLine = oldItemMap.get(line.productId);
        if (!prod && !prevLine) {
          throw new AppError(`Product ID ${line.productId} not found.`, 400);
        }

        const defaultPrice = prevLine ? toNum(prevLine.unitPrice) : toNum(prod!.sellingPrice);
        const unitPrice =
          canOverridePrice && line.unitPrice !== undefined ? round2(line.unitPrice) : defaultPrice;
        const unitCost = prevLine ? toNum(prevLine.unitCost) : toNum(prod!.prepCost);
        const qty = round2(line.quantity);
        const lineRevenue = round2(qty * unitPrice);
        const lineCost = round2(qty * unitCost);
        const lineProfit = round2(lineRevenue - lineCost);

        totalQty += qty;
        totalRevenue += lineRevenue;
        totalCost += lineCost;

        preparedLines.push({
          productId: line.productId,
          productNameSnapshot: prevLine ? prevLine.productNameSnapshot : prod!.name,
          categorySnapshot: prevLine ? prevLine.categorySnapshot : prod!.category,
          quantity: qty,
          unitPrice,
          unitCost,
          lineRevenue,
          lineCost,
          lineProfit,
        });
      }

      const totalProfit = round2(totalRevenue - totalCost);

      await tx.delete(saleItems).where(eq(saleItems.saleId, saleId));

      let insertedItems: Array<typeof saleItems.$inferSelect> = [];
      if (preparedLines.length > 0) {
        insertedItems = await tx
          .insert(saleItems)
          .values(
            preparedLines.map((l) => ({
              businessId: ctx.businessId,
              saleId,
              productId: l.productId,
              productNameSnapshot: l.productNameSnapshot,
              categorySnapshot: l.categorySnapshot,
              quantity: toFixed2(l.quantity),
              unitPrice: toFixed2(l.unitPrice),
              unitCost: toFixed2(l.unitCost),
              lineRevenue: toFixed2(l.lineRevenue),
              lineCost: toFixed2(l.lineCost),
              lineProfit: toFixed2(l.lineProfit),
            })),
          )
          .returning();

        if (input.status === 'COMPLETED') {
          for (const l of preparedLines) {
            await tx
              .update(products)
              .set({
                stockQty: sql`GREATEST(0, ${products.stockQty} - ${toFixed2(l.quantity)}::numeric)`,
                updatedAt: new Date(),
              })
              .where(and(eq(products.id, l.productId), eq(products.businessId, ctx.businessId)));
          }

          const soldProdIds = preparedLines.map((l) => l.productId);
          const recipeRows = await tx
            .select({
              productId: recipes.productId,
              ingredientId: recipes.ingredientId,
              qtyPerUnit: recipes.qtyPerUnit,
              costPerUnit: ingredients.costPerUnit,
            })
            .from(recipes)
            .innerJoin(ingredients, eq(recipes.ingredientId, ingredients.id))
            .where(
              and(eq(recipes.businessId, ctx.businessId), inArray(recipes.productId, soldProdIds)),
            );

          const soldQtyMap = new Map(preparedLines.map((l) => [l.productId, l.quantity]));
          for (const r of recipeRows) {
            const soldQty = soldQtyMap.get(r.productId) ?? 0;
            const consumeQty = round2(soldQty * toNum(r.qtyPerUnit));
            if (consumeQty <= 0) continue;
            await tx
              .update(ingredients)
              .set({
                stockQty: sql`GREATEST(0, ${ingredients.stockQty} - ${toFixed2(consumeQty)}::numeric)`,
                updatedAt: new Date(),
              })
              .where(and(eq(ingredients.id, r.ingredientId), eq(ingredients.businessId, ctx.businessId)));

            await tx.insert(stockMovements).values({
              businessId: ctx.businessId,
              ingredientId: r.ingredientId,
              movementType: 'SALE_CONSUMPTION',
              qtyDelta: toFixed2(-consumeQty),
              costSnapshot: toFixed2(consumeQty * toNum(r.costPerUnit)),
              referenceType: 'SALE',
              referenceId: saleId,
              movementDate: input.saleDate,
              note: `Used for edited sale #${saleId}`,
            });
          }
        }
      }

      const [updatedSale] = await tx
        .update(sales)
        .set({
          saleDate: input.saleDate,
          entryType: input.entryType,
          status: input.status,
          shiftLabel: input.shiftLabel.trim() || existing.shiftLabel,
          notes: input.notes.trim(),
          totalQty: toFixed2(totalQty),
          totalRevenue: toFixed2(totalRevenue),
          totalCost: toFixed2(totalCost),
          totalProfit: toFixed2(totalProfit),
          updatedByUserId: ctx.userId,
          updatedAt: new Date(),
        })
        .where(eq(sales.id, saleId))
        .returning();

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'EDIT_SALE',
        entityType: 'SALE',
        entityId: saleId,
        summary: `Edited sale #${saleId} (${input.saleDate}): ₹${toNum(existing.totalRevenue)} → ₹${round2(totalRevenue)} (${input.status})`,
      });

      return mapSaleRow(updatedSale, insertedItems);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update sale:', error);
    throw new Error('Failed to update sales entry.', { cause: error });
  }
}

function mapSaleRow(
  row: typeof sales.$inferSelect,
  items?: Array<typeof saleItems.$inferSelect>,
): SaleRecord {
  return {
    id: row.id,
    clientUuid: row.clientUuid,
    saleDate: row.saleDate,
    entryType: row.entryType as SaleEntryType,
    status: row.status as SaleStatus,
    shiftLabel: row.shiftLabel,
    notes: row.notes,
    totalQty: toNum(row.totalQty),
    totalRevenue: toNum(row.totalRevenue),
    totalCost: toNum(row.totalCost),
    totalProfit: toNum(row.totalProfit),
    recordedByEmail: row.recordedByEmail,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: items?.map((i) => ({
      id: i.id,
      productId: i.productId,
      productNameSnapshot: i.productNameSnapshot,
      categorySnapshot: i.categorySnapshot,
      quantity: toNum(i.quantity),
      unitPrice: toNum(i.unitPrice),
      unitCost: toNum(i.unitCost),
      lineRevenue: toNum(i.lineRevenue),
      lineCost: toNum(i.lineCost),
      lineProfit: toNum(i.lineProfit),
    })),
  };
}

export async function listSales(
  ctx: AuthContext,
  filters: { from?: string; to?: string; saleDate?: string },
): Promise<SaleRecord[]> {
  try {
    const conditions = [eq(sales.businessId, ctx.businessId)];
    if (filters.saleDate) conditions.push(eq(sales.saleDate, filters.saleDate));
    if (filters.from) conditions.push(gte(sales.saleDate, filters.from));
    if (filters.to) conditions.push(lte(sales.saleDate, filters.to));
    if (ctx.role === 'CASHIER') {
      conditions.push(eq(sales.recordedByUserId, ctx.userId));
    }

    const rows = await db
      .select()
      .from(sales)
      .where(and(...conditions))
      .orderBy(desc(sales.saleDate), desc(sales.createdAt))
      .limit(100);

    return rows.map((r) => mapSaleRow(r));
  } catch (error) {
    console.error('Failed to list sales:', error);
    throw new Error('Failed to load sales records.', { cause: error });
  }
}

export async function getSaleById(ctx: AuthContext, saleId: number): Promise<SaleRecord> {
  try {
    const [row] = await db
      .select()
      .from(sales)
      .where(and(eq(sales.id, saleId), eq(sales.businessId, ctx.businessId)))
      .limit(1);

    if (!row) throw new AppError('Sales record not found.', 404);
    if (ctx.role === 'CASHIER' && row.recordedByUserId !== ctx.userId) {
      throw new AppError('You can only view your own sales records.', 403);
    }

    const items = await db
      .select()
      .from(saleItems)
      .where(and(eq(saleItems.saleId, saleId), eq(saleItems.businessId, ctx.businessId)))
      .orderBy(saleItems.id);

    return mapSaleRow(row, items);
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to get sale:', error);
    throw new Error('Failed to load sales record.', { cause: error });
  }
}

export async function getDashboardSummary(
  ctx: AuthContext,
  fromDate: string,
  toDate: string,
): Promise<DashboardSummary> {
  try {
    const now = new Date();
    const todayStr = dateISO(now);
    const monthStartStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

    // All completed sales for today + month + selected range
    const earliest = [fromDate, monthStartStr, todayStr].sort()[0];
    const latest = [toDate, todayStr].sort().reverse()[0];

    const completedSales = await db
      .select()
      .from(sales)
      .where(
        and(
          eq(sales.businessId, ctx.businessId),
          eq(sales.status, 'COMPLETED'),
          gte(sales.saleDate, earliest),
          lte(sales.saleDate, latest),
        ),
      );

    const todayAgg = { revenue: 0, cost: 0, profit: 0, qty: 0, entriesCount: 0 };
    const monthAgg = { revenue: 0, cost: 0, profit: 0, qty: 0 };
    const rangeAgg = { revenue: 0, cost: 0, profit: 0, qty: 0 };
    const rangeDaySet = new Set<string>();
    const dailyMap = new Map<string, { revenue: number; cost: number; profit: number; qty: number }>();

    const rangeSaleIds: number[] = [];

    for (const s of completedSales) {
      const rev = toNum(s.totalRevenue);
      const cost = toNum(s.totalCost);
      const profit = toNum(s.totalProfit);
      const qty = toNum(s.totalQty);

      if (s.saleDate === todayStr) {
        todayAgg.revenue += rev;
        todayAgg.cost += cost;
        todayAgg.profit += profit;
        todayAgg.qty += qty;
        todayAgg.entriesCount += 1;
      }

      if (s.saleDate >= monthStartStr && s.saleDate <= todayStr) {
        monthAgg.revenue += rev;
        monthAgg.cost += cost;
        monthAgg.profit += profit;
        monthAgg.qty += qty;
      }

      if (s.saleDate >= fromDate && s.saleDate <= toDate) {
        rangeAgg.revenue += rev;
        rangeAgg.cost += cost;
        rangeAgg.profit += profit;
        rangeAgg.qty += qty;
        rangeDaySet.add(s.saleDate);
        rangeSaleIds.push(s.id);

        const prev = dailyMap.get(s.saleDate) ?? { revenue: 0, cost: 0, profit: 0, qty: 0 };
        prev.revenue += rev;
        prev.cost += cost;
        prev.profit += profit;
        prev.qty += qty;
        dailyMap.set(s.saleDate, prev);
      }
    }

    // Build contiguous daily trend up to 31 days
    const dailyTrend: DashboardSummary['dailyTrend'] = [];
    const start = new Date(`${fromDate}T00:00:00`);
    const end = new Date(`${toDate}T00:00:00`);
    const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays >= 0 && diffDays <= 45) {
      const cursor = new Date(start);
      while (cursor <= end) {
        const iso = dateISO(cursor);
        const dayData = dailyMap.get(iso) ?? { revenue: 0, cost: 0, profit: 0, qty: 0 };
        dailyTrend.push({
          date: iso,
          label: cursor.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
          revenue: round2(dayData.revenue),
          cost: round2(dayData.cost),
          profit: round2(dayData.profit),
          qty: round2(dayData.qty),
        });
        cursor.setDate(cursor.getDate() + 1);
      }
    } else {
      for (const [iso, d] of Array.from(dailyMap.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
        const dt = new Date(`${iso}T00:00:00`);
        dailyTrend.push({
          date: iso,
          label: dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
          revenue: round2(d.revenue),
          cost: round2(d.cost),
          profit: round2(d.profit),
          qty: round2(d.qty),
        });
      }
    }

    // Product-wise and category-wise breakdown for selected range
    const productAgg = new Map<
      number,
      { productId: number; name: string; category: string; qty: number; revenue: number; cost: number; profit: number }
    >();
    const catAgg = new Map<string, { category: string; revenue: number; profit: number; qty: number }>();

    if (rangeSaleIds.length > 0) {
      const lines = await db
        .select()
        .from(saleItems)
        .where(
          and(
            eq(saleItems.businessId, ctx.businessId),
            inArray(saleItems.saleId, rangeSaleIds),
          ),
        );

      for (const l of lines) {
        const qty = toNum(l.quantity);
        const rev = toNum(l.lineRevenue);
        const cost = toNum(l.lineCost);
        const profit = toNum(l.lineProfit);

        const p = productAgg.get(l.productId) ?? {
          productId: l.productId,
          name: l.productNameSnapshot,
          category: l.categorySnapshot,
          qty: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
        };
        p.qty += qty;
        p.revenue += rev;
        p.cost += cost;
        p.profit += profit;
        productAgg.set(l.productId, p);

        const c = catAgg.get(l.categorySnapshot) ?? {
          category: l.categorySnapshot,
          revenue: 0,
          profit: 0,
          qty: 0,
        };
        c.revenue += rev;
        c.profit += profit;
        c.qty += qty;
        catAgg.set(l.categorySnapshot, c);
      }
    }

    const productPerf = Array.from(productAgg.values())
      .map((p) => ({
        ...p,
        qty: round2(p.qty),
        revenue: round2(p.revenue),
        cost: round2(p.cost),
        profit: round2(p.profit),
      }))
      .sort((a, b) => b.revenue - a.revenue);

    const bestSellers = [...productPerf]
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5)
      .map(({ productId, name, category, qty, revenue, profit }) => ({
        productId,
        name,
        category,
        qty,
        revenue,
        profit,
      }));

    const leastSellers = [...productPerf]
      .sort((a, b) => a.qty - b.qty)
      .slice(0, 5)
      .map(({ productId, name, category, qty, revenue, profit }) => ({
        productId,
        name,
        category,
        qty,
        revenue,
        profit,
      }));

    const allProducts = await db
      .select()
      .from(products)
      .where(eq(products.businessId, ctx.businessId));

    const activeProducts = allProducts.filter((p) => p.isActive);
    const lowStockItems = activeProducts
      .filter((p) => toNum(p.stockQty) <= toNum(p.minStock))
      .sort((a, b) => toNum(a.stockQty) - toNum(b.stockQty))
      .map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        stockQty: toNum(p.stockQty),
        minStock: toNum(p.minStock),
        unit: p.unit,
      }));

    const outOfStockCount = activeProducts.filter((p) => toNum(p.stockQty) <= 0).length;

    // Stage 2: Expenses, Groceries, Ingredient Shortages & LPG Cylinder Reminder
    const [monthExpenseRows, monthPurchaseRows, ingRows, latestCylinders] = await Promise.all([
      db
        .select()
        .from(expenses)
        .where(
          and(
            eq(expenses.businessId, ctx.businessId),
            gte(expenses.expenseDate, monthStartStr),
            lte(expenses.expenseDate, todayStr),
          ),
        ),
      db
        .select()
        .from(groceryPurchases)
        .where(
          and(
            eq(groceryPurchases.businessId, ctx.businessId),
            gte(groceryPurchases.purchaseDate, monthStartStr),
            lte(groceryPurchases.purchaseDate, todayStr),
          ),
        ),
      db.select().from(ingredients).where(eq(ingredients.businessId, ctx.businessId)),
      db
        .select()
        .from(cylinderRecords)
        .where(eq(cylinderRecords.businessId, ctx.businessId))
        .orderBy(desc(cylinderRecords.purchaseDate), desc(cylinderRecords.id))
        .limit(5),
    ]);

    const todayExpenses = round2(
      monthExpenseRows
        .filter((e) => e.expenseDate === todayStr)
        .reduce((s, e) => s + toNum(e.amount), 0),
    );
    const monthExpenses = round2(monthExpenseRows.reduce((s, e) => s + toNum(e.amount), 0));
    const monthCylinderSpend = round2(
      monthExpenseRows
        .filter((e) => e.sourceType === 'CYLINDER' || e.category === 'LPG Cylinder')
        .reduce((s, e) => s + toNum(e.amount), 0),
    );
    const monthGrocerySpend = round2(
      monthPurchaseRows.reduce((s, p) => s + toNum(p.totalCost), 0),
    );
    const lowStockIngredientsCount = ingRows.filter(
      (i) => toNum(i.stockQty) <= toNum(i.minStock),
    ).length;

    const activeCyl = latestCylinders.find((c) => !c.replacementDate);
    let nextCylinderReminder: DashboardSummary['nextCylinderReminder'] = null;
    if (activeCyl) {
      const startIso = activeCyl.startDate || activeCyl.purchaseDate;
      const dt = new Date(`${startIso}T00:00:00`);
      dt.setDate(dt.getDate() + activeCyl.estimatedDays * activeCyl.cylinderCount);
      const estDate = dateISO(dt);
      const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
      const daysRemaining = Math.round((dt.getTime() - todayMs) / (1000 * 60 * 60 * 24));
      nextCylinderReminder = {
        estimatedReplacementDate: estDate,
        daysRemaining,
        supplier: activeCyl.supplier,
      };
    }

    const todayNetProfit = round2(todayAgg.profit - todayExpenses);
    const monthNetProfit = round2(monthAgg.profit - monthExpenses);

    return {
      range: { from: fromDate, to: toDate },
      today: {
        revenue: round2(todayAgg.revenue),
        cost: round2(todayAgg.cost),
        profit: round2(todayAgg.profit),
        expenses: todayExpenses,
        netProfit: todayNetProfit,
        qty: round2(todayAgg.qty),
        entriesCount: todayAgg.entriesCount,
      },
      month: {
        revenue: round2(monthAgg.revenue),
        cost: round2(monthAgg.cost),
        profit: round2(monthAgg.profit),
        expenses: monthExpenses,
        netProfit: monthNetProfit,
        grocerySpend: monthGrocerySpend,
        cylinderSpend: monthCylinderSpend,
        qty: round2(monthAgg.qty),
        marginPercent: monthAgg.revenue > 0 ? round2((monthNetProfit / monthAgg.revenue) * 100) : 0,
      },
      selectedRange: {
        revenue: round2(rangeAgg.revenue),
        cost: round2(rangeAgg.cost),
        profit: round2(rangeAgg.profit),
        qty: round2(rangeAgg.qty),
        marginPercent: rangeAgg.revenue > 0 ? round2((rangeAgg.profit / rangeAgg.revenue) * 100) : 0,
        daysRecorded: rangeDaySet.size,
      },
      counts: {
        activeProducts: activeProducts.length,
        totalProducts: allProducts.length,
        lowStockCount: lowStockItems.length,
        outOfStockCount,
        lowStockIngredientsCount,
      },
      nextCylinderReminder,
      dailyTrend,
      productPerformance: productPerf.slice(0, 10),
      bestSellers,
      leastSellers,
      lowStockItems,
      categoryBreakdown: Array.from(catAgg.values())
        .map((c) => ({ ...c, revenue: round2(c.revenue), profit: round2(c.profit), qty: round2(c.qty) }))
        .sort((a, b) => b.revenue - a.revenue),
    };
  } catch (error) {
    console.error('Failed to build dashboard summary:', error);
    throw new Error('Failed to load dashboard summary.', { cause: error });
  }
}

export async function listAuditLogs(ctx: AuthContext): Promise<AuditLogRecord[]> {
  try {
    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.businessId, ctx.businessId))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(120);

    return rows.map((r) => ({
      id: r.id,
      userEmail: r.userEmail,
      userRole: r.userRole,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      summary: r.summary,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to fetch audit logs:', error);
    throw new Error('Failed to load audit log.', { cause: error });
  }
}

export async function listTeamMembers(ctx: AuthContext): Promise<TeamMemberRecord[]> {
  try {
    const rows = await db
      .select()
      .from(businessUsers)
      .where(and(eq(businessUsers.businessId, ctx.businessId), eq(businessUsers.isActive, true)))
      .orderBy(businessUsers.role, businessUsers.email);

    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role as UserRole,
      isActive: r.isActive,
      joined: r.userId !== null,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list team members:', error);
    throw new Error('Failed to load team members.', { cause: error });
  }
}

export async function upsertTeamMember(
  ctx: AuthContext,
  input: { email: string; role: 'MANAGER' | 'CASHIER' },
): Promise<TeamMemberRecord> {
  const cleanEmail = input.email.trim().toLowerCase();
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(businessUsers)
        .where(and(eq(businessUsers.businessId, ctx.businessId), eq(businessUsers.email, cleanEmail)))
        .limit(1);

      if (existing && existing.role === 'OWNER') {
        throw new AppError('The business owner role cannot be modified.', 400);
      }

      const [matchedUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);

      const [saved] = await tx
        .insert(businessUsers)
        .values({
          businessId: ctx.businessId,
          userId: matchedUser?.id ?? null,
          email: cleanEmail,
          role: input.role,
          isActive: true,
        })
        .onConflictDoUpdate({
          target: [businessUsers.businessId, businessUsers.email],
          set: {
            role: input.role,
            isActive: true,
            userId: matchedUser?.id ?? sql`${businessUsers.userId}`,
          },
        })
        .returning();

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'INVITE_USER',
        entityType: 'USER',
        entityId: saved.id,
        summary: `Assigned ${input.role} access to ${cleanEmail}`,
      });

      return {
        id: saved.id,
        email: saved.email,
        role: saved.role as UserRole,
        isActive: saved.isActive,
        joined: saved.userId !== null,
        createdAt: saved.createdAt.toISOString(),
      };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to add team member:', error);
    throw new Error('Failed to save team member.', { cause: error });
  }
}

export async function removeTeamMember(ctx: AuthContext, memberId: number) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(businessUsers)
        .where(and(eq(businessUsers.id, memberId), eq(businessUsers.businessId, ctx.businessId)))
        .limit(1);

      if (!existing) throw new AppError('Team member not found.', 404);
      if (existing.role === 'OWNER') throw new AppError('Cannot remove the owner account.', 400);

      await tx
        .update(businessUsers)
        .set({ isActive: false })
        .where(eq(businessUsers.id, memberId));

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'REMOVE_USER',
        entityType: 'USER',
        entityId: memberId,
        summary: `Removed ${existing.email} (${existing.role}) from canteen access`,
      });
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to remove team member:', error);
    throw new Error('Failed to remove team member.', { cause: error });
  }
}
