import 'dotenv/config';
import express, { type NextFunction, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { requireAuth, requireRole, type AuthRequest } from './src/middleware/auth.ts';
import {
  AppError,
  createProduct,
  createSale,
  getDashboardSummary,
  getProductPriceHistory,
  getSaleById,
  listAuditLogs,
  listProducts,
  listSales,
  listTeamMembers,
  removeTeamMember,
  resolveAuthContext,
  seedSampleCanteenMenu,
  setProductActiveStatus,
  updateBusinessProfile,
  updateProduct,
  updateProductPrice,
  updateSale,
  upsertTeamMember,
} from './src/db/service.ts';
import {
  adjustIngredientStock,
  applyRecipeCostToProduct,
  createCylinderRecord,
  createExpense,
  createGroceryPurchase,
  createIngredient,
  deleteCylinderRecord,
  deleteExpense,
  deleteGroceryPurchase,
  deleteRecipeItem,
  getMonthlyProfitLoss,
  listCylinderRecords,
  listExpenses,
  listGroceryPurchases,
  listIngredients,
  listRecipesOverview,
  listStockMovements,
  updateCylinderRecord,
  updateExpense,
  updateGroceryPurchase,
  updateIngredient,
  upsertRecipeItem,
} from './src/db/stage2-service.ts';
import {
  exportBusinessBackup,
  getReportExport,
  getSheetsExportBundle,
  getSnackRecommendations,
  restoreBusinessBackup,
} from './src/db/stage3-service.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const categoryEnum = z.enum(['Snacks', 'Beverages', 'Bakery', 'Meals', 'Sweets', 'Other']);
const unitEnum = z.enum(['g', 'kg', 'ml', 'L', 'pcs']);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const monthRegex = /^\d{4}-\d{2}$/;

const ingredientSchema = z.object({
  name: z.string().trim().min(1, 'Ingredient name is required').max(100),
  unit: unitEnum,
  costPerUnit: z.coerce.number().min(0).max(100000),
  stockQty: z.coerce.number().min(0).max(10000000).default(0),
  minStock: z.coerce.number().min(0).max(10000000).default(0),
  supplier: z.string().trim().max(120).default(''),
  expiryDate: z.string().regex(isoDateRegex).nullable().optional(),
});

const purchaseCreateSchema = z.object({
  ingredientId: z.coerce.number().int().positive().nullable().optional(),
  newIngredientName: z.string().trim().max(100).optional(),
  unit: unitEnum.default('kg'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero').max(1000000),
  totalCost: z.coerce.number().min(0).max(10000000),
  purchaseDate: z.string().regex(isoDateRegex),
  supplier: z.string().trim().max(120).default(''),
  expiryDate: z.string().regex(isoDateRegex).nullable().optional(),
  minStock: z.coerce.number().min(0).max(1000000).optional(),
  notes: z.string().trim().max(300).default(''),
});

const purchaseUpdateSchema = z.object({
  quantity: z.coerce.number().positive().max(1000000),
  totalCost: z.coerce.number().min(0).max(10000000),
  purchaseDate: z.string().regex(isoDateRegex),
  supplier: z.string().trim().max(120).default(''),
  expiryDate: z.string().regex(isoDateRegex).nullable().optional(),
  notes: z.string().trim().max(300).default(''),
});

const recipeItemSchema = z.object({
  productId: z.coerce.number().int().positive(),
  ingredientId: z.coerce.number().int().positive(),
  qtyPerUnit: z.coerce.number().positive('Quantity per unit must be greater than zero').max(100000),
});

const cylinderSchema = z.object({
  purchaseDate: z.string().regex(isoDateRegex),
  startDate: z.string().regex(isoDateRegex).nullable().optional(),
  replacementDate: z.string().regex(isoDateRegex).nullable().optional(),
  cylinderCount: z.coerce.number().int().min(1).max(100),
  cost: z.coerce.number().min(0).max(1000000),
  supplier: z.string().trim().max(120).default(''),
  estimatedDays: z.coerce.number().int().min(1).max(365).default(15),
  notes: z.string().trim().max(300).default(''),
});

const expenseSchema = z.object({
  name: z.string().trim().min(1, 'Expense name is required').max(120),
  category: z.string().trim().min(1, 'Category is required').max(60),
  amount: z.coerce.number().positive('Amount must be greater than zero').max(10000000),
  expenseDate: z.string().regex(isoDateRegex),
  description: z.string().trim().max(400).default(''),
});

const productSchema = z.object({
  name: z.string().trim().min(1, 'Item name is required').max(100),
  category: categoryEnum,
  prepCost: z.coerce.number().min(0).max(100000),
  sellingPrice: z.coerce.number().min(0).max(100000),
  stockQty: z.coerce.number().min(0).max(1000000).default(0),
  minStock: z.coerce.number().min(0).max(100000).default(10),
  supplier: z.string().trim().max(120).default(''),
  unit: z.string().trim().min(1).max(30).default('pcs'),
  priceReason: z.string().trim().max(160).optional(),
});

const priceUpdateSchema = z.object({
  prepCost: z.coerce.number().min(0).max(100000),
  sellingPrice: z.coerce.number().min(0).max(100000),
  reason: z.string().trim().max(160).default('Price revision'),
});

const saleLineSchema = z.object({
  productId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().min(0).max(100000),
  unitPrice: z.coerce.number().min(0).max(100000).optional(),
});

const saleCreateSchema = z.object({
  clientUuid: z.string().trim().min(6).max(100),
  saleDate: z.string().regex(isoDateRegex, 'Date must be YYYY-MM-DD'),
  entryType: z.enum(['DAILY_CLOSING', 'CASHIER_SHIFT']).default('DAILY_CLOSING'),
  status: z.enum(['DRAFT', 'COMPLETED']).default('COMPLETED'),
  shiftLabel: z.string().trim().max(80).default('Main Closing'),
  notes: z.string().trim().max(500).default(''),
  items: z.array(saleLineSchema).max(500),
});

const saleUpdateSchema = saleCreateSchema.omit({ clientUuid: true });

const businessSchema = z.object({
  name: z.string().trim().min(2, 'Canteen name is required').max(120),
  address: z.string().trim().max(240).default(''),
  phone: z.string().trim().max(40).default(''),
  lowStockDefault: z.coerce.number().int().min(1).max(10000).default(10),
});

const teamInviteSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(160),
  role: z.enum(['MANAGER', 'CASHIER']),
});

const reportTypeEnum = z.enum(['sales', 'products', 'groceries', 'expenses', 'cylinders', 'profit']);

const syncBatchSchema = z.object({
  sales: z.array(saleCreateSchema).min(1).max(100),
});

const backupRestoreSchema = z.object({
  format: z.literal('smart-canteen-backup'),
  version: z.literal(1),
  exportedAt: z.string(),
  business: z.object({
    name: z.string().trim().min(1).max(120),
    address: z.string().max(240).default(''),
    phone: z.string().max(40).default(''),
    lowStockDefault: z.coerce.number().int().min(1).max(10000).default(10),
  }),
  products: z.array(
    z.object({
      oldId: z.number().int().positive(),
      name: z.string().min(1).max(120),
      category: z.string().min(1).max(40),
      prepCost: z.number().min(0),
      sellingPrice: z.number().min(0),
      stockQty: z.number().min(0),
      minStock: z.number().min(0),
      supplier: z.string().default(''),
      unit: z.string().default('pcs'),
      isActive: z.boolean(),
    }),
  ).max(5000),
  priceHistory: z.array(
    z.object({
      productOldId: z.number().int().positive(),
      oldPrepCost: z.number().nullable(),
      newPrepCost: z.number(),
      oldSellingPrice: z.number().nullable(),
      newSellingPrice: z.number(),
      reason: z.string().default(''),
      changedAt: z.string(),
    }),
  ).max(20000).default([]),
  ingredients: z.array(
    z.object({
      oldId: z.number().int().positive(),
      name: z.string().min(1).max(120),
      unit: z.string().min(1).max(20),
      costPerUnit: z.number().min(0),
      stockQty: z.number().min(0),
      minStock: z.number().min(0),
      supplier: z.string().default(''),
      expiryDate: z.string().nullable(),
    }),
  ).max(5000).default([]),
  recipes: z.array(
    z.object({
      productOldId: z.number().int().positive(),
      ingredientOldId: z.number().int().positive(),
      qtyPerUnit: z.number().positive(),
    }),
  ).max(20000).default([]),
  groceryPurchases: z.array(
    z.object({
      ingredientOldId: z.number().int().positive(),
      ingredientNameSnapshot: z.string(),
      quantity: z.number().positive(),
      unit: z.string(),
      totalCost: z.number().min(0),
      unitCost: z.number().min(0),
      purchaseDate: z.string().regex(isoDateRegex),
      supplier: z.string().default(''),
      expiryDate: z.string().nullable(),
      notes: z.string().default(''),
    }),
  ).max(20000).default([]),
  sales: z.array(
    z.object({
      oldId: z.number().int().positive(),
      clientUuid: z.string().min(6).max(120),
      saleDate: z.string().regex(isoDateRegex),
      entryType: z.string(),
      status: z.string(),
      shiftLabel: z.string().default('Main Closing'),
      notes: z.string().default(''),
      totalQty: z.number().min(0),
      totalRevenue: z.number().min(0),
      totalCost: z.number().min(0),
      totalProfit: z.number(),
      recordedByEmail: z.string().default(''),
      items: z.array(
        z.object({
          productOldId: z.number().int().positive(),
          productNameSnapshot: z.string(),
          categorySnapshot: z.string(),
          quantity: z.number().min(0),
          unitPrice: z.number().min(0),
          unitCost: z.number().min(0),
          lineRevenue: z.number().min(0),
          lineCost: z.number().min(0),
          lineProfit: z.number(),
        }),
      ),
    }),
  ).max(20000).default([]),
  cylinderRecords: z.array(
    z.object({
      oldId: z.number().int().positive(),
      purchaseDate: z.string().regex(isoDateRegex),
      startDate: z.string().nullable(),
      replacementDate: z.string().nullable(),
      cylinderCount: z.number().int().min(1),
      cost: z.number().min(0),
      supplier: z.string().default(''),
      estimatedDays: z.number().int().min(1),
      notes: z.string().default(''),
    }),
  ).max(5000).default([]),
  expenses: z.array(
    z.object({
      name: z.string().min(1).max(140),
      category: z.string().min(1).max(80),
      amount: z.number().positive(),
      expenseDate: z.string().regex(isoDateRegex),
      description: z.string().default(''),
      sourceType: z.string().default('MANUAL'),
      sourceOldId: z.number().int().positive().nullable(),
    }),
  ).max(20000).default([]),
});

function handleError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof AppError) {
    res.status(error.status).json({ error: error.message, ...(error.details ?? {}) });
    return;
  }
  if (error instanceof z.ZodError) {
    const first = error.issues[0];
    res.status(400).json({ error: first?.message ?? 'Invalid input data.' });
    return;
  }
  console.error(fallbackMessage, error);
  res.status(500).json({ error: fallbackMessage });
}

function parsePositiveId(raw: string): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function todayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function daysAgoStr(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

async function attachBusinessContext(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const decoded = req.user!;
    const { ctx } = await resolveAuthContext(
      decoded.uid,
      decoded.email ?? '',
      typeof decoded.name === 'string' ? decoded.name : undefined,
      typeof decoded.picture === 'string' ? decoded.picture : undefined,
    );
    req.authCtx = ctx;
    next();
  } catch (error) {
    handleError(res, error, 'Unable to load workspace context.');
  }
}

async function startServer() {
  const app = express();
  const allowedOrigins = new Set(
    (process.env.CORS_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
      res.vary('Origin');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use('/api/backup/restore', express.json({ limit: '6mb' }));
  app.use(express.json({ limit: '1mb' }));

  // Lightweight health endpoint (no DB probe at startup)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Protected API middleware chain
  const api = express.Router();
  api.use(requireAuth, attachBusinessContext);

  api.get('/me', async (req: AuthRequest, res) => {
    try {
      const decoded = req.user!;
      const { ctx, business } = await resolveAuthContext(
        decoded.uid,
        decoded.email ?? '',
        typeof decoded.name === 'string' ? decoded.name : undefined,
        typeof decoded.picture === 'string' ? decoded.picture : undefined,
      );
      res.json({
        user: {
          id: ctx.userId,
          email: ctx.email,
          displayName: ctx.displayName,
          photoUrl: ctx.photoUrl,
          role: ctx.role,
        },
        business: {
          id: business.id,
          name: business.name,
          address: business.address,
          phone: business.phone,
          lowStockDefault: business.lowStockDefault,
        },
      });
    } catch (error) {
      handleError(res, error, 'Failed to load profile.');
    }
  });

  api.put('/business', requireRole(['OWNER']), async (req: AuthRequest, res) => {
    try {
      const parsed = businessSchema.parse(req.body);
      const updated = await updateBusinessProfile(req.authCtx!, parsed);
      res.json({ business: updated });
    } catch (error) {
      handleError(res, error, 'Failed to update canteen settings.');
    }
  });

  api.get('/dashboard', async (req: AuthRequest, res) => {
    try {
      const rawFrom = typeof req.query.from === 'string' && isoDateRegex.test(req.query.from)
        ? req.query.from
        : daysAgoStr(13);
      const rawTo = typeof req.query.to === 'string' && isoDateRegex.test(req.query.to)
        ? req.query.to
        : todayStr();
      const [from, to] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom];
      const summary = await getDashboardSummary(req.authCtx!, from, to);
      res.json(summary);
    } catch (error) {
      handleError(res, error, 'Failed to load dashboard summary.');
    }
  });

  api.get('/products', async (req: AuthRequest, res) => {
    try {
      const activeOnly = req.query.activeOnly === 'true';
      const rows = await listProducts(req.authCtx!, !activeOnly);
      res.json({ products: rows });
    } catch (error) {
      handleError(res, error, 'Failed to load food items.');
    }
  });

  api.post('/products', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const parsed = productSchema.parse(req.body);
      const created = await createProduct(req.authCtx!, parsed);
      res.status(201).json({ product: created });
    } catch (error) {
      handleError(res, error, 'Failed to add food item.');
    }
  });

  api.post('/products/seed-sample', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const result = await seedSampleCanteenMenu(req.authCtx!);
      res.json(result);
    } catch (error) {
      handleError(res, error, 'Failed to load sample menu.');
    }
  });

  api.put('/products/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }
      const parsed = productSchema.parse(req.body);
      const updated = await updateProduct(req.authCtx!, id, parsed);
      res.json({ product: updated });
    } catch (error) {
      handleError(res, error, 'Failed to update food item.');
    }
  });

  api.put('/products/:id/price', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }
      const parsed = priceUpdateSchema.parse(req.body);
      const updated = await updateProductPrice(req.authCtx!, id, parsed);
      res.json({ product: updated });
    } catch (error) {
      handleError(res, error, 'Failed to update product price.');
    }
  });

  api.patch('/products/:id/status', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }
      const parsed = z.object({ isActive: z.boolean() }).parse(req.body);
      const updated = await setProductActiveStatus(req.authCtx!, id, parsed.isActive);
      res.json({ product: updated });
    } catch (error) {
      handleError(res, error, 'Failed to change item status.');
    }
  });

  api.get('/products/:id/price-history', async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }
      const history = await getProductPriceHistory(req.authCtx!, id);
      res.json({ history });
    } catch (error) {
      handleError(res, error, 'Failed to load price history.');
    }
  });

  api.get('/sales', async (req: AuthRequest, res) => {
    try {
      const from = typeof req.query.from === 'string' && isoDateRegex.test(req.query.from) ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' && isoDateRegex.test(req.query.to) ? req.query.to : undefined;
      const saleDate = typeof req.query.date === 'string' && isoDateRegex.test(req.query.date) ? req.query.date : undefined;
      const rows = await listSales(req.authCtx!, { from, to, saleDate });
      res.json({ sales: rows });
    } catch (error) {
      handleError(res, error, 'Failed to load sales records.');
    }
  });

  api.get('/sales/:id', async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid sale ID.' });
        return;
      }
      const sale = await getSaleById(req.authCtx!, id);
      res.json({ sale });
    } catch (error) {
      handleError(res, error, 'Failed to load sales entry.');
    }
  });

  api.post('/sales', async (req: AuthRequest, res) => {
    try {
      const parsed = saleCreateSchema.parse(req.body);
      const { sale, idempotentReplay } = await createSale(req.authCtx!, parsed);
      res.status(idempotentReplay ? 200 : 201).json({ sale, idempotentReplay });
    } catch (error) {
      handleError(res, error, 'Failed to save sales entry.');
    }
  });

  api.put('/sales/:id', async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid sale ID.' });
        return;
      }
      const parsed = saleUpdateSchema.parse(req.body);
      const sale = await updateSale(req.authCtx!, id, parsed);
      res.json({ sale });
    } catch (error) {
      handleError(res, error, 'Failed to update sales entry.');
    }
  });

  api.get('/audit-logs', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const logs = await listAuditLogs(req.authCtx!);
      res.json({ logs });
    } catch (error) {
      handleError(res, error, 'Failed to load audit log.');
    }
  });

  api.get('/team', requireRole(['OWNER']), async (req: AuthRequest, res) => {
    try {
      const members = await listTeamMembers(req.authCtx!);
      res.json({ members });
    } catch (error) {
      handleError(res, error, 'Failed to load team access list.');
    }
  });

  api.post('/team', requireRole(['OWNER']), async (req: AuthRequest, res) => {
    try {
      const parsed = teamInviteSchema.parse(req.body);
      const member = await upsertTeamMember(req.authCtx!, parsed);
      res.status(201).json({ member });
    } catch (error) {
      handleError(res, error, 'Failed to add team member.');
    }
  });

  api.delete('/team/:id', requireRole(['OWNER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid member ID.' });
        return;
      }
      await removeTeamMember(req.authCtx!, id);
      res.json({ removed: true });
    } catch (error) {
      handleError(res, error, 'Failed to remove team member.');
    }
  });

  // Stage 2: Ingredients & Stock Movements
  api.get('/ingredients', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const rows = await listIngredients(req.authCtx!);
      res.json({ ingredients: rows });
    } catch (error) {
      handleError(res, error, 'Failed to load ingredients.');
    }
  });

  api.post('/ingredients', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const parsed = ingredientSchema.parse(req.body);
      const created = await createIngredient(req.authCtx!, parsed);
      res.status(201).json({ ingredient: created });
    } catch (error) {
      handleError(res, error, 'Failed to add ingredient.');
    }
  });

  api.put('/ingredients/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid ingredient ID.' });
        return;
      }
      const parsed = ingredientSchema.omit({ stockQty: true }).parse(req.body);
      const updated = await updateIngredient(req.authCtx!, id, parsed);
      res.json({ ingredient: updated });
    } catch (error) {
      handleError(res, error, 'Failed to update ingredient.');
    }
  });

  api.post('/ingredients/:id/adjust', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid ingredient ID.' });
        return;
      }
      const parsed = z
        .object({
          qtyDelta: z.coerce.number().min(-1000000).max(1000000),
          note: z.string().trim().max(200).default(''),
        })
        .parse(req.body);
      const updated = await adjustIngredientStock(req.authCtx!, id, parsed);
      res.json({ ingredient: updated });
    } catch (error) {
      handleError(res, error, 'Failed to adjust stock.');
    }
  });

  api.get('/stock-movements', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const rawId = typeof req.query.ingredientId === 'string' ? parsePositiveId(req.query.ingredientId) : null;
      const rows = await listStockMovements(req.authCtx!, rawId ?? undefined);
      res.json({ movements: rows });
    } catch (error) {
      handleError(res, error, 'Failed to load stock movements.');
    }
  });

  // Stage 2: Grocery Purchases
  api.get('/purchases', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const from = typeof req.query.from === 'string' && isoDateRegex.test(req.query.from) ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' && isoDateRegex.test(req.query.to) ? req.query.to : undefined;
      const rows = await listGroceryPurchases(req.authCtx!, from, to);
      res.json({ purchases: rows });
    } catch (error) {
      handleError(res, error, 'Failed to load grocery purchases.');
    }
  });

  api.post('/purchases', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const parsed = purchaseCreateSchema.parse(req.body);
      const created = await createGroceryPurchase(req.authCtx!, parsed);
      res.status(201).json({ purchase: created });
    } catch (error) {
      handleError(res, error, 'Failed to record grocery purchase.');
    }
  });

  api.put('/purchases/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid purchase ID.' });
        return;
      }
      const parsed = purchaseUpdateSchema.parse(req.body);
      const updated = await updateGroceryPurchase(req.authCtx!, id, parsed);
      res.json({ purchase: updated });
    } catch (error) {
      handleError(res, error, 'Failed to update purchase.');
    }
  });

  api.delete('/purchases/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid purchase ID.' });
        return;
      }
      await deleteGroceryPurchase(req.authCtx!, id);
      res.json({ deleted: true });
    } catch (error) {
      handleError(res, error, 'Failed to delete purchase.');
    }
  });

  // Stage 2: Recipes
  api.get('/recipes', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const rows = await listRecipesOverview(req.authCtx!);
      res.json({ recipes: rows });
    } catch (error) {
      handleError(res, error, 'Failed to load recipes.');
    }
  });

  api.post('/recipes', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const parsed = recipeItemSchema.parse(req.body);
      const saved = await upsertRecipeItem(req.authCtx!, parsed);
      res.status(201).json({ recipe: saved });
    } catch (error) {
      handleError(res, error, 'Failed to save recipe ingredient.');
    }
  });

  api.delete('/recipes/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid recipe ID.' });
        return;
      }
      await deleteRecipeItem(req.authCtx!, id);
      res.json({ deleted: true });
    } catch (error) {
      handleError(res, error, 'Failed to remove recipe ingredient.');
    }
  });

  api.post('/recipes/:productId/apply-cost', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const productId = parsePositiveId(req.params.productId);
      if (!productId) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }
      const result = await applyRecipeCostToProduct(req.authCtx!, productId);
      res.json(result);
    } catch (error) {
      handleError(res, error, 'Failed to apply recipe cost.');
    }
  });

  // Stage 2: LPG Cylinders
  api.get('/cylinders', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const rows = await listCylinderRecords(req.authCtx!);
      res.json({ cylinders: rows });
    } catch (error) {
      handleError(res, error, 'Failed to load LPG cylinder records.');
    }
  });

  api.post('/cylinders', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const parsed = cylinderSchema.parse(req.body);
      const created = await createCylinderRecord(req.authCtx!, parsed);
      res.status(201).json({ cylinder: created });
    } catch (error) {
      handleError(res, error, 'Failed to record LPG cylinder.');
    }
  });

  api.put('/cylinders/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid cylinder ID.' });
        return;
      }
      const parsed = cylinderSchema.parse(req.body);
      const updated = await updateCylinderRecord(req.authCtx!, id, parsed);
      res.json({ cylinder: updated });
    } catch (error) {
      handleError(res, error, 'Failed to update LPG cylinder.');
    }
  });

  api.delete('/cylinders/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid cylinder ID.' });
        return;
      }
      await deleteCylinderRecord(req.authCtx!, id);
      res.json({ deleted: true });
    } catch (error) {
      handleError(res, error, 'Failed to delete LPG cylinder.');
    }
  });

  // Stage 2: Operating Expenses
  api.get('/expenses', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const from = typeof req.query.from === 'string' && isoDateRegex.test(req.query.from) ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' && isoDateRegex.test(req.query.to) ? req.query.to : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const rows = await listExpenses(req.authCtx!, { from, to, category });
      res.json({ expenses: rows });
    } catch (error) {
      handleError(res, error, 'Failed to load expenses.');
    }
  });

  api.post('/expenses', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const parsed = expenseSchema.parse(req.body);
      const created = await createExpense(req.authCtx!, parsed);
      res.status(201).json({ expense: created });
    } catch (error) {
      handleError(res, error, 'Failed to save expense.');
    }
  });

  api.put('/expenses/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid expense ID.' });
        return;
      }
      const parsed = expenseSchema.parse(req.body);
      const updated = await updateExpense(req.authCtx!, id, parsed);
      res.json({ expense: updated });
    } catch (error) {
      handleError(res, error, 'Failed to update expense.');
    }
  });

  api.delete('/expenses/:id', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid expense ID.' });
        return;
      }
      await deleteExpense(req.authCtx!, id);
      res.json({ deleted: true });
    } catch (error) {
      handleError(res, error, 'Failed to delete expense.');
    }
  });

  // Stage 2: Strict Monthly Profit & Loss
  api.get('/reports/profit', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const now = new Date();
      const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const rawMonth = typeof req.query.month === 'string' && monthRegex.test(req.query.month)
        ? req.query.month
        : defaultMonth;
      const report = await getMonthlyProfitLoss(req.authCtx!, rawMonth);
      res.json(report);
    } catch (error) {
      handleError(res, error, 'Failed to load Profit & Loss report.');
    }
  });

  // Stage 3: UUID-idempotent batch offline sales sync
  api.post('/sync/sales', async (req: AuthRequest, res) => {
    try {
      const parsed = syncBatchSchema.parse(req.body);
      const results: Array<{ clientUuid: string; ok: boolean; idempotentReplay?: boolean; error?: string }> = [];
      for (const entry of parsed.sales) {
        try {
          const { idempotentReplay } = await createSale(req.authCtx!, entry);
          results.push({ clientUuid: entry.clientUuid, ok: true, idempotentReplay });
        } catch (err: unknown) {
          results.push({
            clientUuid: entry.clientUuid,
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to sync sale record.',
          });
        }
      }
      res.json({ results });
    } catch (error) {
      handleError(res, error, 'Failed to sync offline sales.');
    }
  });

  // Stage 3: Smart Snack Suggestions (predictions explicitly flagged)
  api.get('/recommendations', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const data = await getSnackRecommendations(req.authCtx!);
      res.json(data);
    } catch (error) {
      handleError(res, error, 'Failed to generate snack suggestions.');
    }
  });

  // Stage 3: Reports Export Data (CSV / Excel / PDF printable)
  api.get('/reports/export', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const parsedType = reportTypeEnum.safeParse(req.query.type);
      if (!parsedType.success) {
        res.status(400).json({ error: 'Invalid report type.' });
        return;
      }
      const rawFrom = typeof req.query.from === 'string' && isoDateRegex.test(req.query.from)
        ? req.query.from
        : daysAgoStr(29);
      const rawTo = typeof req.query.to === 'string' && isoDateRegex.test(req.query.to)
        ? req.query.to
        : todayStr();
      const [from, to] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom];
      const report = await getReportExport(req.authCtx!, parsedType.data, from, to);
      res.json(report);
    } catch (error) {
      handleError(res, error, 'Failed to build export report.');
    }
  });

  // Stage 3: Google Sheets Export Bundle
  api.get('/sheets/export-bundle', requireRole(['OWNER', 'MANAGER']), async (req: AuthRequest, res) => {
    try {
      const rawFrom = typeof req.query.from === 'string' && isoDateRegex.test(req.query.from)
        ? req.query.from
        : daysAgoStr(29);
      const rawTo = typeof req.query.to === 'string' && isoDateRegex.test(req.query.to)
        ? req.query.to
        : todayStr();
      const [from, to] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom];
      const bundle = await getSheetsExportBundle(req.authCtx!, from, to);
      res.json(bundle);
    } catch (error) {
      handleError(res, error, 'Failed to prepare Google Sheets data.');
    }
  });

  // Stage 3: Owner Manual JSON Backup & Restore
  api.get('/backup', requireRole(['OWNER']), async (req: AuthRequest, res) => {
    try {
      const snapshot = await exportBusinessBackup(req.authCtx!);
      res.json(snapshot);
    } catch (error) {
      handleError(res, error, 'Failed to export business backup.');
    }
  });

  api.post('/backup/restore', requireRole(['OWNER']), async (req: AuthRequest, res) => {
    try {
      const parsed = backupRestoreSchema.parse(req.body);
      const result = await restoreBusinessBackup(req.authCtx!, parsed);
      res.json(result);
    } catch (error) {
      handleError(res, error, 'Failed to restore backup file.');
    }
  });

  app.use('/api', api);

  // Unknown API route 404
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Smart Canteen server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
