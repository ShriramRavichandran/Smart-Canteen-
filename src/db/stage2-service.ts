import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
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
} from './schema.ts';
import { AppError } from './service.ts';
import type { AuthContext } from '../middleware/auth.ts';
import type {
  CylinderRecord,
  ExpenseRecord,
  GroceryPurchaseRecord,
  IngredientRecord,
  IngredientUnit,
  MonthlyProfitLoss,
  ProductCategory,
  ProductRecipeOverview,
  StockMovementRecord,
} from '../types/api.ts';

function toNum(val: string | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : 0;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function toFixed2(val: number): string {
  return round2(val).toFixed(2);
}

function toFixed4(val: number): string {
  return round4(val).toFixed(4);
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDaysISO(baseISO: string, days: number): string {
  const dt = new Date(`${baseISO}T00:00:00`);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function daysBetween(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00`).getTime();
  const b = new Date(`${toISO}T00:00:00`).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

function monthBounds(monthStr: string): { from: string; to: string; prevMonth: string } {
  const [y, m] = monthStr.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const prevDate = new Date(y, m - 2, 1);
  const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
  return {
    from: `${monthStr}-01`,
    to: `${monthStr}-${String(lastDay).padStart(2, '0')}`,
    prevMonth,
  };
}

// ---------- INGREDIENTS & GROCERIES ----------

export async function listIngredients(ctx: AuthContext): Promise<IngredientRecord[]> {
  try {
    const today = todayISO();
    const soon = addDaysISO(today, 14);
    const rows = await db
      .select()
      .from(ingredients)
      .where(eq(ingredients.businessId, ctx.businessId))
      .orderBy(ingredients.name);

    return rows.map((r) => {
      const stockQty = toNum(r.stockQty);
      const minStock = toNum(r.minStock);
      const costPerUnit = toNum(r.costPerUnit);
      const isExpiringSoon = Boolean(r.expiryDate && r.expiryDate <= soon);
      return {
        id: r.id,
        name: r.name,
        unit: r.unit as IngredientUnit,
        costPerUnit,
        stockQty,
        minStock,
        inventoryValue: round2(stockQty * costPerUnit),
        supplier: r.supplier,
        expiryDate: r.expiryDate ?? null,
        isLowStock: stockQty <= minStock,
        isExpiringSoon,
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Failed to list ingredients:', error);
    throw new Error('Failed to load ingredients.', { cause: error });
  }
}

export async function createIngredient(
  ctx: AuthContext,
  input: {
    name: string;
    unit: IngredientUnit;
    costPerUnit: number;
    stockQty: number;
    minStock: number;
    supplier: string;
    expiryDate?: string | null;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(ingredients)
        .values({
          businessId: ctx.businessId,
          name: input.name.trim(),
          unit: input.unit,
          costPerUnit: toFixed4(input.costPerUnit),
          stockQty: toFixed2(input.stockQty),
          minStock: toFixed2(input.minStock),
          supplier: input.supplier.trim(),
          expiryDate: input.expiryDate || null,
        })
        .returning();

      if (input.stockQty > 0) {
        await tx.insert(stockMovements).values({
          businessId: ctx.businessId,
          ingredientId: created.id,
          movementType: 'ADJUSTMENT',
          qtyDelta: toFixed2(input.stockQty),
          costSnapshot: toFixed2(input.stockQty * input.costPerUnit),
          referenceType: 'MANUAL',
          referenceId: created.id,
          movementDate: todayISO(),
          note: 'Opening stock balance',
        });
      }

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'CREATE_INGREDIENT',
        entityType: 'INGREDIENT',
        entityId: created.id,
        summary: `Added ingredient "${created.name}" (${input.stockQty} ${input.unit})`,
      });

      return created;
    });
  } catch (error) {
    console.error('Failed to create ingredient:', error);
    throw new Error('Failed to add ingredient.', { cause: error });
  }
}

export async function updateIngredient(
  ctx: AuthContext,
  ingredientId: number,
  input: {
    name: string;
    unit: IngredientUnit;
    costPerUnit: number;
    minStock: number;
    supplier: string;
    expiryDate?: string | null;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(ingredients)
        .where(and(eq(ingredients.id, ingredientId), eq(ingredients.businessId, ctx.businessId)))
        .limit(1);

      if (!existing) throw new AppError('Ingredient not found.', 404);

      const [updated] = await tx
        .update(ingredients)
        .set({
          name: input.name.trim(),
          unit: input.unit,
          costPerUnit: toFixed4(input.costPerUnit),
          minStock: toFixed2(input.minStock),
          supplier: input.supplier.trim(),
          expiryDate: input.expiryDate || null,
          updatedAt: new Date(),
        })
        .where(eq(ingredients.id, ingredientId))
        .returning();

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'UPDATE_INGREDIENT',
        entityType: 'INGREDIENT',
        entityId: updated.id,
        summary: `Updated ingredient "${updated.name}" (₹${round4(input.costPerUnit)}/${input.unit})`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update ingredient:', error);
    throw new Error('Failed to update ingredient.', { cause: error });
  }
}

export async function adjustIngredientStock(
  ctx: AuthContext,
  ingredientId: number,
  input: { qtyDelta: number; note: string },
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(ingredients)
        .where(and(eq(ingredients.id, ingredientId), eq(ingredients.businessId, ctx.businessId)))
        .limit(1);

      if (!existing) throw new AppError('Ingredient not found.', 404);

      const nextQty = Math.max(0, round2(toNum(existing.stockQty) + input.qtyDelta));
      const actualDelta = round2(nextQty - toNum(existing.stockQty));

      const [updated] = await tx
        .update(ingredients)
        .set({ stockQty: toFixed2(nextQty), updatedAt: new Date() })
        .where(eq(ingredients.id, ingredientId))
        .returning();

      await tx.insert(stockMovements).values({
        businessId: ctx.businessId,
        ingredientId,
        movementType: 'ADJUSTMENT',
        qtyDelta: toFixed2(actualDelta),
        costSnapshot: toFixed2(Math.abs(actualDelta) * toNum(existing.costPerUnit)),
        referenceType: 'MANUAL',
        referenceId: ingredientId,
        movementDate: todayISO(),
        note: input.note.trim() || 'Manual stock adjustment',
      });

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'ADJUST_STOCK',
        entityType: 'INGREDIENT',
        entityId: ingredientId,
        summary: `Adjusted "${existing.name}" stock by ${actualDelta > 0 ? '+' : ''}${actualDelta} ${existing.unit} (${input.note || 'Manual'})`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to adjust ingredient stock:', error);
    throw new Error('Failed to adjust stock.', { cause: error });
  }
}

export async function listStockMovements(
  ctx: AuthContext,
  ingredientId?: number,
): Promise<StockMovementRecord[]> {
  try {
    const cond = ingredientId
      ? and(eq(stockMovements.businessId, ctx.businessId), eq(stockMovements.ingredientId, ingredientId))
      : eq(stockMovements.businessId, ctx.businessId);

    const rows = await db
      .select({
        id: stockMovements.id,
        ingredientId: stockMovements.ingredientId,
        ingredientName: ingredients.name,
        unit: ingredients.unit,
        movementType: stockMovements.movementType,
        qtyDelta: stockMovements.qtyDelta,
        costSnapshot: stockMovements.costSnapshot,
        referenceType: stockMovements.referenceType,
        referenceId: stockMovements.referenceId,
        movementDate: stockMovements.movementDate,
        note: stockMovements.note,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .innerJoin(ingredients, eq(stockMovements.ingredientId, ingredients.id))
      .where(cond)
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(100);

    return rows.map((r) => ({
      id: r.id,
      ingredientId: r.ingredientId,
      ingredientName: r.ingredientName,
      unit: r.unit,
      movementType: r.movementType,
      qtyDelta: toNum(r.qtyDelta),
      costSnapshot: toNum(r.costSnapshot),
      referenceType: r.referenceType,
      referenceId: r.referenceId,
      movementDate: r.movementDate,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list stock movements:', error);
    throw new Error('Failed to load stock movement history.', { cause: error });
  }
}

export async function listGroceryPurchases(
  ctx: AuthContext,
  from?: string,
  to?: string,
): Promise<GroceryPurchaseRecord[]> {
  try {
    const conds = [eq(groceryPurchases.businessId, ctx.businessId)];
    if (from) conds.push(gte(groceryPurchases.purchaseDate, from));
    if (to) conds.push(lte(groceryPurchases.purchaseDate, to));

    const rows = await db
      .select()
      .from(groceryPurchases)
      .where(and(...conds))
      .orderBy(desc(groceryPurchases.purchaseDate), desc(groceryPurchases.createdAt))
      .limit(150);

    return rows.map((r) => ({
      id: r.id,
      ingredientId: r.ingredientId,
      ingredientNameSnapshot: r.ingredientNameSnapshot,
      quantity: toNum(r.quantity),
      unit: r.unit,
      totalCost: toNum(r.totalCost),
      unitCost: toNum(r.unitCost),
      purchaseDate: r.purchaseDate,
      supplier: r.supplier,
      expiryDate: r.expiryDate ?? null,
      notes: r.notes,
      recordedByEmail: r.recordedByEmail,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list grocery purchases:', error);
    throw new Error('Failed to load grocery purchases.', { cause: error });
  }
}

export async function createGroceryPurchase(
  ctx: AuthContext,
  input: {
    ingredientId?: number | null;
    newIngredientName?: string;
    unit: IngredientUnit;
    quantity: number;
    totalCost: number;
    purchaseDate: string;
    supplier: string;
    expiryDate?: string | null;
    minStock?: number;
    notes: string;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      let ingRow: typeof ingredients.$inferSelect | undefined;
      const unitCost = input.quantity > 0 ? round4(input.totalCost / input.quantity) : 0;

      if (input.ingredientId) {
        [ingRow] = await tx
          .select()
          .from(ingredients)
          .where(and(eq(ingredients.id, input.ingredientId), eq(ingredients.businessId, ctx.businessId)))
          .limit(1);
        if (!ingRow) throw new AppError('Selected ingredient not found.', 404);
      } else {
        const cleanName = (input.newIngredientName ?? '').trim();
        if (!cleanName) throw new AppError('Select an ingredient or enter a new grocery name.', 400);

        [ingRow] = await tx
          .insert(ingredients)
          .values({
            businessId: ctx.businessId,
            name: cleanName,
            unit: input.unit,
            costPerUnit: toFixed4(unitCost),
            stockQty: '0',
            minStock: toFixed2(input.minStock ?? Math.max(1, Math.round(input.quantity * 0.25))),
            supplier: input.supplier.trim(),
            expiryDate: input.expiryDate || null,
          })
          .returning();
      }

      // Weighted-average cost calculation
      const prevStock = Math.max(0, toNum(ingRow.stockQty));
      const prevCost = toNum(ingRow.costPerUnit);
      const nextStock = round2(prevStock + input.quantity);
      const weightedCost =
        nextStock > 0
          ? round4((prevStock * prevCost + input.totalCost) / nextStock)
          : unitCost;

      const [purchase] = await tx
        .insert(groceryPurchases)
        .values({
          businessId: ctx.businessId,
          ingredientId: ingRow.id,
          ingredientNameSnapshot: ingRow.name,
          quantity: toFixed2(input.quantity),
          unit: ingRow.unit,
          totalCost: toFixed2(input.totalCost),
          unitCost: toFixed4(unitCost),
          purchaseDate: input.purchaseDate,
          supplier: input.supplier.trim(),
          expiryDate: input.expiryDate || null,
          notes: input.notes.trim(),
          recordedByUserId: ctx.userId,
          recordedByEmail: ctx.email,
        })
        .returning();

      await tx
        .update(ingredients)
        .set({
          stockQty: toFixed2(nextStock),
          costPerUnit: toFixed4(weightedCost),
          supplier: input.supplier.trim() || ingRow.supplier,
          expiryDate: input.expiryDate || ingRow.expiryDate,
          updatedAt: new Date(),
        })
        .where(eq(ingredients.id, ingRow.id));

      await tx.insert(stockMovements).values({
        businessId: ctx.businessId,
        ingredientId: ingRow.id,
        movementType: 'PURCHASE',
        qtyDelta: toFixed2(input.quantity),
        costSnapshot: toFixed2(input.totalCost),
        referenceType: 'PURCHASE',
        referenceId: purchase.id,
        movementDate: input.purchaseDate,
        note: `Purchased from ${input.supplier.trim() || 'supplier'}`,
      });

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'CREATE_PURCHASE',
        entityType: 'GROCERY',
        entityId: purchase.id,
        summary: `Purchased ${input.quantity} ${ingRow.unit} of "${ingRow.name}" for ₹${round2(input.totalCost)}`,
      });

      return purchase;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to record grocery purchase:', error);
    throw new Error('Failed to record grocery purchase.', { cause: error });
  }
}

export async function updateGroceryPurchase(
  ctx: AuthContext,
  purchaseId: number,
  input: {
    quantity: number;
    totalCost: number;
    purchaseDate: string;
    supplier: string;
    expiryDate?: string | null;
    notes: string;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(groceryPurchases)
        .where(and(eq(groceryPurchases.id, purchaseId), eq(groceryPurchases.businessId, ctx.businessId)))
        .limit(1);

      if (!existing) throw new AppError('Purchase record not found.', 404);

      const oldQty = toNum(existing.quantity);
      const deltaQty = round2(input.quantity - oldQty);
      const unitCost = input.quantity > 0 ? round4(input.totalCost / input.quantity) : 0;

      const [updated] = await tx
        .update(groceryPurchases)
        .set({
          quantity: toFixed2(input.quantity),
          totalCost: toFixed2(input.totalCost),
          unitCost: toFixed4(unitCost),
          purchaseDate: input.purchaseDate,
          supplier: input.supplier.trim(),
          expiryDate: input.expiryDate || null,
          notes: input.notes.trim(),
          updatedAt: new Date(),
        })
        .where(eq(groceryPurchases.id, purchaseId))
        .returning();

      if (deltaQty !== 0) {
        await tx
          .update(ingredients)
          .set({
            stockQty: sql`GREATEST(0, ${ingredients.stockQty} + ${toFixed2(deltaQty)}::numeric)`,
            updatedAt: new Date(),
          })
          .where(eq(ingredients.id, existing.ingredientId));

        await tx.insert(stockMovements).values({
          businessId: ctx.businessId,
          ingredientId: existing.ingredientId,
          movementType: 'PURCHASE_EDIT',
          qtyDelta: toFixed2(deltaQty),
          costSnapshot: toFixed2(input.totalCost),
          referenceType: 'PURCHASE',
          referenceId: purchaseId,
          movementDate: input.purchaseDate,
          note: `Edited purchase #${purchaseId}`,
        });
      }

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'UPDATE_PURCHASE',
        entityType: 'GROCERY',
        entityId: purchaseId,
        summary: `Updated "${existing.ingredientNameSnapshot}" purchase: ₹${toNum(existing.totalCost)} → ₹${round2(input.totalCost)}`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update grocery purchase:', error);
    throw new Error('Failed to update purchase.', { cause: error });
  }
}

export async function deleteGroceryPurchase(ctx: AuthContext, purchaseId: number) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(groceryPurchases)
        .where(and(eq(groceryPurchases.id, purchaseId), eq(groceryPurchases.businessId, ctx.businessId)))
        .limit(1);

      if (!existing) throw new AppError('Purchase record not found.', 404);

      await tx.delete(groceryPurchases).where(eq(groceryPurchases.id, purchaseId));

      await tx
        .update(ingredients)
        .set({
          stockQty: sql`GREATEST(0, ${ingredients.stockQty} - ${existing.quantity}::numeric)`,
          updatedAt: new Date(),
        })
        .where(eq(ingredients.id, existing.ingredientId));

      await tx.insert(stockMovements).values({
        businessId: ctx.businessId,
        ingredientId: existing.ingredientId,
        movementType: 'PURCHASE_DELETE',
        qtyDelta: toFixed2(-toNum(existing.quantity)),
        costSnapshot: toFixed2(toNum(existing.totalCost)),
        referenceType: 'PURCHASE',
        referenceId: purchaseId,
        movementDate: todayISO(),
        note: `Deleted purchase #${purchaseId}`,
      });

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'DELETE_PURCHASE',
        entityType: 'GROCERY',
        entityId: purchaseId,
        summary: `Deleted "${existing.ingredientNameSnapshot}" purchase (${existing.quantity} ${existing.unit}, ₹${toNum(existing.totalCost)})`,
      });
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to delete grocery purchase:', error);
    throw new Error('Failed to delete purchase.', { cause: error });
  }
}

// ---------- RECIPES & INGREDIENT COSTING ----------

export async function listRecipesOverview(ctx: AuthContext): Promise<ProductRecipeOverview[]> {
  try {
    const productRows = await db
      .select()
      .from(products)
      .where(and(eq(products.businessId, ctx.businessId), eq(products.isActive, true)))
      .orderBy(products.category, products.name);

    const recipeRows = await db
      .select({
        id: recipes.id,
        productId: recipes.productId,
        ingredientId: recipes.ingredientId,
        qtyPerUnit: recipes.qtyPerUnit,
        ingredientName: ingredients.name,
        unit: ingredients.unit,
        costPerUnit: ingredients.costPerUnit,
        stockQty: ingredients.stockQty,
      })
      .from(recipes)
      .innerJoin(ingredients, eq(recipes.ingredientId, ingredients.id))
      .where(eq(recipes.businessId, ctx.businessId))
      .orderBy(ingredients.name);

    const byProduct = new Map<number, typeof recipeRows>();
    for (const row of recipeRows) {
      const list = byProduct.get(row.productId) ?? [];
      list.push(row);
      byProduct.set(row.productId, list);
    }

    return productRows.map((p) => {
      const rRows = byProduct.get(p.id) ?? [];
      let calculatedCost = 0;
      let maxServings: number | null = null;
      let hasShortage = false;

      const lines = rRows.map((r) => {
        const qtyPerUnit = toNum(r.qtyPerUnit);
        const costPerUnit = toNum(r.costPerUnit);
        const availableStock = toNum(r.stockQty);
        const lineCost = round2(qtyPerUnit * costPerUnit);
        calculatedCost += lineCost;

        const possible = qtyPerUnit > 0 ? Math.floor(availableStock / qtyPerUnit) : 0;
        if (maxServings === null || possible < maxServings) maxServings = possible;
        const isShortage = availableStock < qtyPerUnit;
        if (isShortage) hasShortage = true;

        return {
          id: r.id,
          productId: r.productId,
          ingredientId: r.ingredientId,
          ingredientName: r.ingredientName,
          unit: r.unit,
          qtyPerUnit,
          costPerUnit,
          lineCost,
          availableStock,
          isShortage,
        };
      });

      return {
        productId: p.id,
        productName: p.name,
        category: p.category as ProductCategory,
        currentPrepCost: toNum(p.prepCost),
        sellingPrice: toNum(p.sellingPrice),
        unit: p.unit,
        lines,
        calculatedCost: round2(calculatedCost),
        maxServings,
        hasShortage,
      };
    });
  } catch (error) {
    console.error('Failed to load recipes:', error);
    throw new Error('Failed to load recipes.', { cause: error });
  }
}

export async function upsertRecipeItem(
  ctx: AuthContext,
  input: { productId: number; ingredientId: number; qtyPerUnit: number },
) {
  try {
    return await db.transaction(async (tx) => {
      const [prod] = await tx
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(and(eq(products.id, input.productId), eq(products.businessId, ctx.businessId)))
        .limit(1);
      if (!prod) throw new AppError('Food item not found.', 404);

      const [ing] = await tx
        .select({ id: ingredients.id, name: ingredients.name, unit: ingredients.unit })
        .from(ingredients)
        .where(and(eq(ingredients.id, input.ingredientId), eq(ingredients.businessId, ctx.businessId)))
        .limit(1);
      if (!ing) throw new AppError('Ingredient not found.', 404);

      const [saved] = await tx
        .insert(recipes)
        .values({
          businessId: ctx.businessId,
          productId: input.productId,
          ingredientId: input.ingredientId,
          qtyPerUnit: input.qtyPerUnit.toFixed(3),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [recipes.businessId, recipes.productId, recipes.ingredientId],
          set: {
            qtyPerUnit: input.qtyPerUnit.toFixed(3),
            updatedAt: new Date(),
          },
        })
        .returning();

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'UPDATE_RECIPE',
        entityType: 'RECIPE',
        entityId: saved.id,
        summary: `Set ${input.qtyPerUnit} ${ing.unit} of "${ing.name}" per "${prod.name}"`,
      });

      return saved;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to save recipe ingredient:', error);
    throw new Error('Failed to save recipe line.', { cause: error });
  }
}

export async function deleteRecipeItem(ctx: AuthContext, recipeId: number) {
  try {
    await db
      .delete(recipes)
      .where(and(eq(recipes.id, recipeId), eq(recipes.businessId, ctx.businessId)));
  } catch (error) {
    console.error('Failed to delete recipe line:', error);
    throw new Error('Failed to remove ingredient from recipe.', { cause: error });
  }
}

export async function applyRecipeCostToProduct(ctx: AuthContext, productId: number) {
  try {
    return await db.transaction(async (tx) => {
      const [prod] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.businessId, ctx.businessId)))
        .limit(1);
      if (!prod) throw new AppError('Food item not found.', 404);

      const recipeRows = await tx
        .select({
          qtyPerUnit: recipes.qtyPerUnit,
          costPerUnit: ingredients.costPerUnit,
        })
        .from(recipes)
        .innerJoin(ingredients, eq(recipes.ingredientId, ingredients.id))
        .where(and(eq(recipes.businessId, ctx.businessId), eq(recipes.productId, productId)));

      if (recipeRows.length === 0) {
        throw new AppError('Add at least one ingredient to this recipe before syncing cost.', 400);
      }

      const calculated = round2(
        recipeRows.reduce((sum, r) => sum + toNum(r.qtyPerUnit) * toNum(r.costPerUnit), 0),
      );

      await tx
        .update(products)
        .set({ prepCost: toFixed2(calculated), updatedAt: new Date() })
        .where(eq(products.id, productId));

      await tx.insert(priceHistory).values({
        businessId: ctx.businessId,
        productId,
        oldPrepCost: prod.prepCost,
        newPrepCost: toFixed2(calculated),
        oldSellingPrice: prod.sellingPrice,
        newSellingPrice: prod.sellingPrice,
        reason: 'Synced prep cost from recipe ingredients',
        changedByUserId: ctx.userId,
      });

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'SYNC_RECIPE_COST',
        entityType: 'PRICE',
        entityId: productId,
        summary: `Synced "${prod.name}" prep cost from recipe: ₹${toNum(prod.prepCost)} → ₹${calculated}`,
      });

      return { newPrepCost: calculated };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to sync recipe cost:', error);
    throw new Error('Failed to apply recipe cost.', { cause: error });
  }
}

// ---------- LPG CYLINDERS (SYNCED TO EXPENSES WITHOUT DOUBLE-COUNTING) ----------

export async function listCylinderRecords(ctx: AuthContext): Promise<CylinderRecord[]> {
  try {
    const today = todayISO();
    const rows = await db
      .select()
      .from(cylinderRecords)
      .where(eq(cylinderRecords.businessId, ctx.businessId))
      .orderBy(desc(cylinderRecords.purchaseDate), desc(cylinderRecords.id));

    return rows.map((r) => {
      const baseDate = r.startDate || r.purchaseDate;
      const estimatedReplacementDate = r.replacementDate
        ? null
        : addDaysISO(baseDate, r.estimatedDays * r.cylinderCount);
      const daysRemaining = estimatedReplacementDate
        ? daysBetween(today, estimatedReplacementDate)
        : null;
      return {
        id: r.id,
        purchaseDate: r.purchaseDate,
        startDate: r.startDate ?? null,
        replacementDate: r.replacementDate ?? null,
        cylinderCount: r.cylinderCount,
        cost: toNum(r.cost),
        supplier: r.supplier,
        estimatedDays: r.estimatedDays,
        notes: r.notes,
        estimatedReplacementDate,
        daysRemaining,
        createdAt: r.createdAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Failed to list cylinder records:', error);
    throw new Error('Failed to load LPG cylinder records.', { cause: error });
  }
}

export async function createCylinderRecord(
  ctx: AuthContext,
  input: {
    purchaseDate: string;
    startDate?: string | null;
    replacementDate?: string | null;
    cylinderCount: number;
    cost: number;
    supplier: string;
    estimatedDays: number;
    notes: string;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [rec] = await tx
        .insert(cylinderRecords)
        .values({
          businessId: ctx.businessId,
          purchaseDate: input.purchaseDate,
          startDate: input.startDate || input.purchaseDate,
          replacementDate: input.replacementDate || null,
          cylinderCount: input.cylinderCount,
          cost: toFixed2(input.cost),
          supplier: input.supplier.trim(),
          estimatedDays: input.estimatedDays,
          notes: input.notes.trim(),
          recordedByUserId: ctx.userId,
        })
        .returning();

      // Sync single linked Operating Expense row so P&L never double-counts LPG
      await tx.insert(expenses).values({
        businessId: ctx.businessId,
        name: `LPG Cylinder (${input.cylinderCount})`,
        category: 'LPG Cylinder',
        amount: toFixed2(input.cost),
        expenseDate: input.purchaseDate,
        description: input.supplier.trim()
          ? `Supplier: ${input.supplier.trim()}${input.notes ? ` · ${input.notes.trim()}` : ''}`
          : input.notes.trim(),
        sourceType: 'CYLINDER',
        sourceId: rec.id,
        recordedByUserId: ctx.userId,
        recordedByEmail: ctx.email,
      });

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'CREATE_CYLINDER',
        entityType: 'CYLINDER',
        entityId: rec.id,
        summary: `Recorded ${input.cylinderCount} LPG cylinder(s) for ₹${round2(input.cost)} (${input.purchaseDate})`,
      });

      return rec;
    });
  } catch (error) {
    console.error('Failed to record cylinder:', error);
    throw new Error('Failed to save LPG cylinder record.', { cause: error });
  }
}

export async function updateCylinderRecord(
  ctx: AuthContext,
  id: number,
  input: {
    purchaseDate: string;
    startDate?: string | null;
    replacementDate?: string | null;
    cylinderCount: number;
    cost: number;
    supplier: string;
    estimatedDays: number;
    notes: string;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(cylinderRecords)
        .where(and(eq(cylinderRecords.id, id), eq(cylinderRecords.businessId, ctx.businessId)))
        .limit(1);
      if (!existing) throw new AppError('Cylinder record not found.', 404);

      const [updated] = await tx
        .update(cylinderRecords)
        .set({
          purchaseDate: input.purchaseDate,
          startDate: input.startDate || null,
          replacementDate: input.replacementDate || null,
          cylinderCount: input.cylinderCount,
          cost: toFixed2(input.cost),
          supplier: input.supplier.trim(),
          estimatedDays: input.estimatedDays,
          notes: input.notes.trim(),
          updatedAt: new Date(),
        })
        .where(eq(cylinderRecords.id, id))
        .returning();

      await tx
        .update(expenses)
        .set({
          name: `LPG Cylinder (${input.cylinderCount})`,
          amount: toFixed2(input.cost),
          expenseDate: input.purchaseDate,
          description: input.supplier.trim()
            ? `Supplier: ${input.supplier.trim()}${input.notes ? ` · ${input.notes.trim()}` : ''}`
            : input.notes.trim(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(expenses.businessId, ctx.businessId),
            eq(expenses.sourceType, 'CYLINDER'),
            eq(expenses.sourceId, id),
          ),
        );

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'UPDATE_CYLINDER',
        entityType: 'CYLINDER',
        entityId: id,
        summary: `Updated LPG cylinder #${id} (${input.purchaseDate}, ₹${round2(input.cost)})`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update cylinder record:', error);
    throw new Error('Failed to update LPG cylinder record.', { cause: error });
  }
}

export async function deleteCylinderRecord(ctx: AuthContext, id: number) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(cylinderRecords)
        .where(and(eq(cylinderRecords.id, id), eq(cylinderRecords.businessId, ctx.businessId)))
        .limit(1);
      if (!existing) throw new AppError('Cylinder record not found.', 404);

      await tx
        .delete(expenses)
        .where(
          and(
            eq(expenses.businessId, ctx.businessId),
            eq(expenses.sourceType, 'CYLINDER'),
            eq(expenses.sourceId, id),
          ),
        );
      await tx.delete(cylinderRecords).where(eq(cylinderRecords.id, id));

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'DELETE_CYLINDER',
        entityType: 'CYLINDER',
        entityId: id,
        summary: `Deleted LPG cylinder #${id} (₹${toNum(existing.cost)})`,
      });
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to delete cylinder record:', error);
    throw new Error('Failed to delete LPG cylinder record.', { cause: error });
  }
}

// ---------- OPERATING EXPENSES ----------

export async function listExpenses(
  ctx: AuthContext,
  filters: { from?: string; to?: string; category?: string },
): Promise<ExpenseRecord[]> {
  try {
    const conds = [eq(expenses.businessId, ctx.businessId)];
    if (filters.from) conds.push(gte(expenses.expenseDate, filters.from));
    if (filters.to) conds.push(lte(expenses.expenseDate, filters.to));
    if (filters.category && filters.category !== 'ALL') {
      conds.push(eq(expenses.category, filters.category));
    }

    const rows = await db
      .select()
      .from(expenses)
      .where(and(...conds))
      .orderBy(desc(expenses.expenseDate), desc(expenses.id))
      .limit(200);

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      amount: toNum(r.amount),
      expenseDate: r.expenseDate,
      description: r.description,
      sourceType: r.sourceType as 'MANUAL' | 'CYLINDER',
      sourceId: r.sourceId ?? null,
      recordedByEmail: r.recordedByEmail,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list expenses:', error);
    throw new Error('Failed to load expenses.', { cause: error });
  }
}

export async function createExpense(
  ctx: AuthContext,
  input: {
    name: string;
    category: string;
    amount: number;
    expenseDate: string;
    description: string;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(expenses)
        .values({
          businessId: ctx.businessId,
          name: input.name.trim(),
          category: input.category.trim(),
          amount: toFixed2(input.amount),
          expenseDate: input.expenseDate,
          description: input.description.trim(),
          sourceType: 'MANUAL',
          recordedByUserId: ctx.userId,
          recordedByEmail: ctx.email,
        })
        .returning();

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'CREATE_EXPENSE',
        entityType: 'EXPENSE',
        entityId: created.id,
        summary: `Added expense "${created.name}" (${created.category}) for ₹${round2(input.amount)}`,
      });

      return created;
    });
  } catch (error) {
    console.error('Failed to create expense:', error);
    throw new Error('Failed to save expense.', { cause: error });
  }
}

export async function updateExpense(
  ctx: AuthContext,
  id: number,
  input: {
    name: string;
    category: string;
    amount: number;
    expenseDate: string;
    description: string;
  },
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.businessId, ctx.businessId)))
        .limit(1);
      if (!existing) throw new AppError('Expense record not found.', 404);
      if (existing.sourceType === 'CYLINDER') {
        throw new AppError('LPG cylinder expenses are managed from the Cylinders section.', 400);
      }

      const [updated] = await tx
        .update(expenses)
        .set({
          name: input.name.trim(),
          category: input.category.trim(),
          amount: toFixed2(input.amount),
          expenseDate: input.expenseDate,
          description: input.description.trim(),
          updatedAt: new Date(),
        })
        .where(eq(expenses.id, id))
        .returning();

      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'UPDATE_EXPENSE',
        entityType: 'EXPENSE',
        entityId: id,
        summary: `Updated expense "${updated.name}": ₹${toNum(existing.amount)} → ₹${round2(input.amount)}`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update expense:', error);
    throw new Error('Failed to update expense.', { cause: error });
  }
}

export async function deleteExpense(ctx: AuthContext, id: number) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.businessId, ctx.businessId)))
        .limit(1);
      if (!existing) throw new AppError('Expense record not found.', 404);
      if (existing.sourceType === 'CYLINDER') {
        throw new AppError('Delete this entry from the Cylinders section.', 400);
      }

      await tx.delete(expenses).where(eq(expenses.id, id));
      await tx.insert(auditLogs).values({
        businessId: ctx.businessId,
        userId: ctx.userId,
        userEmail: ctx.email,
        userRole: ctx.role,
        action: 'DELETE_EXPENSE',
        entityType: 'EXPENSE',
        entityId: id,
        summary: `Deleted expense "${existing.name}" (₹${toNum(existing.amount)})`,
      });
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to delete expense:', error);
    throw new Error('Failed to delete expense.', { cause: error });
  }
}

// ---------- STRICT MONTHLY PROFIT & LOSS ----------

export async function getMonthlyProfitLoss(
  ctx: AuthContext,
  monthStr: string,
): Promise<MonthlyProfitLoss> {
  try {
    const cur = monthBounds(monthStr);
    const prev = monthBounds(cur.prevMonth);

    const [curSales, prevSales, curExpenses, prevExpenses, curPurchases, curMovements, ingRows] =
      await Promise.all([
        db
          .select()
          .from(sales)
          .where(
            and(
              eq(sales.businessId, ctx.businessId),
              eq(sales.status, 'COMPLETED'),
              gte(sales.saleDate, cur.from),
              lte(sales.saleDate, cur.to),
            ),
          ),
        db
          .select()
          .from(sales)
          .where(
            and(
              eq(sales.businessId, ctx.businessId),
              eq(sales.status, 'COMPLETED'),
              gte(sales.saleDate, prev.from),
              lte(sales.saleDate, prev.to),
            ),
          ),
        db
          .select()
          .from(expenses)
          .where(
            and(
              eq(expenses.businessId, ctx.businessId),
              gte(expenses.expenseDate, cur.from),
              lte(expenses.expenseDate, cur.to),
            ),
          ),
        db
          .select()
          .from(expenses)
          .where(
            and(
              eq(expenses.businessId, ctx.businessId),
              gte(expenses.expenseDate, prev.from),
              lte(expenses.expenseDate, prev.to),
            ),
          ),
        db
          .select()
          .from(groceryPurchases)
          .where(
            and(
              eq(groceryPurchases.businessId, ctx.businessId),
              gte(groceryPurchases.purchaseDate, cur.from),
              lte(groceryPurchases.purchaseDate, cur.to),
            ),
          ),
        db
          .select()
          .from(stockMovements)
          .where(
            and(
              eq(stockMovements.businessId, ctx.businessId),
              gte(stockMovements.movementDate, cur.from),
              lte(stockMovements.movementDate, cur.to),
            ),
          ),
        db.select().from(ingredients).where(eq(ingredients.businessId, ctx.businessId)),
      ]);

    const curRevenue = round2(curSales.reduce((s, r) => s + toNum(r.totalRevenue), 0));
    const curCogs = round2(curSales.reduce((s, r) => s + toNum(r.totalCost), 0));
    const curQtySold = round2(curSales.reduce((s, r) => s + toNum(r.totalQty), 0));
    const curSalesDays = new Set(curSales.map((r) => r.saleDate)).size;

    const prevRevenue = round2(prevSales.reduce((s, r) => s + toNum(r.totalRevenue), 0));
    const prevCogs = round2(prevSales.reduce((s, r) => s + toNum(r.totalCost), 0));

    const curOpEx = round2(curExpenses.reduce((s, r) => s + toNum(r.amount), 0));
    const prevOpEx = round2(prevExpenses.reduce((s, r) => s + toNum(r.amount), 0));
    const cylinderExpenses = round2(
      curExpenses
        .filter((e) => e.sourceType === 'CYLINDER' || e.category === 'LPG Cylinder')
        .reduce((s, e) => s + toNum(e.amount), 0),
    );

    const groceryCashPurchases = round2(curPurchases.reduce((s, p) => s + toNum(p.totalCost), 0));

    const recipeConsumptionValue = round2(
      curMovements.reduce((sum, m) => {
        if (m.movementType === 'SALE_CONSUMPTION') return sum + toNum(m.costSnapshot);
        if (m.movementType === 'SALE_REVERSAL') return sum - toNum(m.costSnapshot);
        return sum;
      }, 0),
    );

    const inventoryAssetValue = round2(
      ingRows.reduce((s, i) => s + Math.max(0, toNum(i.stockQty)) * toNum(i.costPerUnit), 0),
    );

    const curGrossProfit = round2(curRevenue - curCogs);
    // Strict Operating Profit: NEVER subtract groceryCashPurchases here (avoid double counting COGS!)
    const curNetOperatingProfit = round2(curRevenue - curCogs - curOpEx);
    const curMargin = curRevenue > 0 ? round2((curNetOperatingProfit / curRevenue) * 100) : 0;

    // Separate Cash Flow view
    const operatingCashFlow = round2(curRevenue - groceryCashPurchases - curOpEx);

    const prevNetOperatingProfit = round2(prevRevenue - prevCogs - prevOpEx);
    const prevMargin = prevRevenue > 0 ? round2((prevNetOperatingProfit / prevRevenue) * 100) : 0;

    // Expense breakdown by category
    const expCatMap = new Map<string, number>();
    for (const e of curExpenses) {
      expCatMap.set(e.category, (expCatMap.get(e.category) ?? 0) + toNum(e.amount));
    }
    const expenseBreakdown = Array.from(expCatMap.entries())
      .map(([category, amount]) => ({
        category,
        amount: round2(amount),
        sharePercent: curOpEx > 0 ? round2((amount / curOpEx) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    // Product profitability
    const saleIds = curSales.map((s) => s.id);
    const prodAgg = new Map<
      number,
      { productId: number; name: string; category: string; qty: number; revenue: number; cost: number; profit: number }
    >();
    if (saleIds.length > 0) {
      const items = await db
        .select()
        .from(saleItems)
        .where(and(eq(saleItems.businessId, ctx.businessId), inArray(saleItems.saleId, saleIds)));

      for (const l of items) {
        const entry = prodAgg.get(l.productId) ?? {
          productId: l.productId,
          name: l.productNameSnapshot,
          category: l.categorySnapshot,
          qty: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
        };
        entry.qty += toNum(l.quantity);
        entry.revenue += toNum(l.lineRevenue);
        entry.cost += toNum(l.lineCost);
        entry.profit += toNum(l.lineProfit);
        prodAgg.set(l.productId, entry);
      }
    }

    const profitProducts = Array.from(prodAgg.values()).map((p) => ({
      ...p,
      qty: round2(p.qty),
      revenue: round2(p.revenue),
      cost: round2(p.cost),
      profit: round2(p.profit),
      marginPercent: p.revenue > 0 ? round2((p.profit / p.revenue) * 100) : 0,
    }));

    return {
      month: monthStr,
      previousMonth: cur.prevMonth,
      current: {
        revenue: curRevenue,
        cogs: curCogs,
        recipeConsumptionValue: Math.max(0, recipeConsumptionValue),
        grossProfit: curGrossProfit,
        operatingExpenses: curOpEx,
        netOperatingProfit: curNetOperatingProfit,
        profitMarginPercent: curMargin,
        groceryCashPurchases,
        cylinderExpenses,
        operatingCashFlow,
        qtySold: curQtySold,
        salesDays: curSalesDays,
      },
      previous: {
        revenue: prevRevenue,
        cogs: prevCogs,
        operatingExpenses: prevOpEx,
        netOperatingProfit: prevNetOperatingProfit,
        profitMarginPercent: prevMargin,
      },
      inventoryAssetValue,
      expenseBreakdown,
      topProfitableProducts: [...profitProducts].sort((a, b) => b.profit - a.profit).slice(0, 6),
      leastProfitableProducts: [...profitProducts].sort((a, b) => a.profit - b.profit).slice(0, 6),
    };
  } catch (error) {
    console.error('Failed to calculate monthly P&L:', error);
    throw new Error('Failed to load Profit & Loss analysis.', { cause: error });
  }
}
