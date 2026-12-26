import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  businesses,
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
import type { AuthContext } from '../middleware/auth.ts';
import { AppError } from './service.ts';
import { getMonthlyProfitLoss } from './stage2-service.ts';
import type {
  BackupSnapshot,
  ProductCategory,
  RecommendationsResponse,
  ReportExportData,
  ReportType,
  SheetsExportBundle,
  SnackRecommendation,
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

function normalize(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function daysAgoISO(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function todayISO(): string {
  const dt = new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

interface CandidateTemplate {
  id: string;
  name: string;
  category: ProductCategory;
  baseCost: number;
  basePrice: number;
  demand: 'High' | 'Medium' | 'Seasonal';
  baseDailyUnits: number;
  ingredients: string[];
  keywords: string[];
  rationale: string;
}

const SNACK_CATALOG: CandidateTemplate[] = [
  {
    id: 'bread-pakora',
    name: 'Bread Pakora',
    category: 'Snacks',
    baseCost: 8,
    basePrice: 20,
    demand: 'High',
    baseDailyUnits: 35,
    ingredients: ['Bread', 'Besan', 'Potato', 'Oil', 'Spices'],
    keywords: ['bread', 'besan', 'gram flour', 'potato', 'aloo', 'oil'],
    rationale: 'Reuses core frying oil, potato filling, and besan batter with strong tea-time pairing.',
  },
  {
    id: 'bun-maska',
    name: 'Bun Maska',
    category: 'Bakery',
    baseCost: 9,
    basePrice: 25,
    demand: 'High',
    baseDailyUnits: 30,
    ingredients: ['Bun', 'Butter', 'Sugar'],
    keywords: ['bun', 'pav', 'bread', 'butter', 'sugar', 'milk'],
    rationale: 'High-margin breakfast & evening companion to masala chai with minimal cooking gas usage.',
  },
  {
    id: 'masala-maggi',
    name: 'Masala Maggi',
    category: 'Meals',
    baseCost: 14,
    basePrice: 35,
    demand: 'High',
    baseDailyUnits: 28,
    ingredients: ['Noodles', 'Onion', 'Tomato', 'Oil', 'Spices'],
    keywords: ['maggi', 'noodles', 'onion', 'tomato', 'oil', 'masala', 'spices'],
    rationale: 'Quick 4-minute prep drives impulse orders during late-afternoon and evening rushes.',
  },
  {
    id: 'cold-coffee',
    name: 'Cold Coffee',
    category: 'Beverages',
    baseCost: 16,
    basePrice: 45,
    demand: 'Seasonal',
    baseDailyUnits: 24,
    ingredients: ['Milk', 'Coffee', 'Sugar', 'Ice'],
    keywords: ['milk', 'coffee', 'sugar', 'ice', 'chocolate'],
    rationale: 'Lifts average bill value alongside snacks using existing milk and sugar inventory.',
  },
  {
    id: 'veg-puff',
    name: 'Veg Cheese Puff',
    category: 'Bakery',
    baseCost: 11,
    basePrice: 28,
    demand: 'Medium',
    baseDailyUnits: 22,
    ingredients: ['Puff Sheet', 'Potato', 'Onion', 'Cheese', 'Spices'],
    keywords: ['puff', 'potato', 'aloo', 'onion', 'cheese', 'flour', 'maida'],
    rationale: 'Zero-frying bakery item that complements beverage combos without adding fryer load.',
  },
  {
    id: 'onion-bhajiya',
    name: 'Onion Pakoda (Bhajiya)',
    category: 'Snacks',
    baseCost: 7,
    basePrice: 20,
    demand: 'High',
    baseDailyUnits: 32,
    ingredients: ['Onion', 'Besan', 'Oil', 'Green Chilli', 'Spices'],
    keywords: ['onion', 'besan', 'gram flour', 'oil', 'chilli', 'spices'],
    rationale: 'Low ingredient cost and fast batch frying make it one of the highest margin evening snacks.',
  },
  {
    id: 'lemon-iced-tea',
    name: 'Lemon Iced Tea',
    category: 'Beverages',
    baseCost: 7,
    basePrice: 25,
    demand: 'Seasonal',
    baseDailyUnits: 26,
    ingredients: ['Tea Powder', 'Sugar', 'Lemon', 'Ice'],
    keywords: ['tea', 'chai', 'sugar', 'lemon', 'ice'],
    rationale: 'Uses your existing tea powder and sugar stock to deliver over 70% gross margin.',
  },
  {
    id: 'paneer-sandwich',
    name: 'Grilled Paneer Sandwich',
    category: 'Snacks',
    baseCost: 22,
    basePrice: 55,
    demand: 'Medium',
    baseDailyUnits: 18,
    ingredients: ['Bread', 'Paneer', 'Butter', 'Onion', 'Tomato', 'Chutney'],
    keywords: ['bread', 'paneer', 'butter', 'onion', 'tomato', 'chutney', 'mint'],
    rationale: 'Premium ticket item that raises total revenue per customer during lunch hours.',
  },
  {
    id: 'poha-plate',
    name: 'Kanda Poha',
    category: 'Meals',
    baseCost: 10,
    basePrice: 25,
    demand: 'High',
    baseDailyUnits: 30,
    ingredients: ['Poha', 'Onion', 'Peanuts', 'Oil', 'Lemon', 'Coriander'],
    keywords: ['poha', 'onion', 'peanut', 'oil', 'lemon', 'turmeric'],
    rationale: 'Fast morning bulk prep item that boosts early-shift footfall and chai cross-sales.',
  },
  {
    id: 'gulab-jamun',
    name: 'Warm Gulab Jamun (2 pcs)',
    category: 'Sweets',
    baseCost: 12,
    basePrice: 30,
    demand: 'Medium',
    baseDailyUnits: 20,
    ingredients: ['Khoya', 'Sugar', 'Cardamom', 'Milk', 'Ghee'],
    keywords: ['sugar', 'milk', 'ghee', 'cardamom', 'maida', 'khoya'],
    rationale: 'Easy dessert upsell after meal plates with minimal active counter prep time.',
  },
];

export async function getSnackRecommendations(ctx: AuthContext): Promise<RecommendationsResponse> {
  const from = daysAgoISO(29);
  const to = todayISO();

  const [bizProducts, bizIngredients, recentSales] = await Promise.all([
    db.select().from(products).where(eq(products.businessId, ctx.businessId)),
    db.select().from(ingredients).where(eq(ingredients.businessId, ctx.businessId)),
    db
      .select({
        saleDate: sales.saleDate,
        productId: saleItems.productId,
        category: saleItems.categorySnapshot,
        qty: saleItems.quantity,
        revenue: saleItems.lineRevenue,
        profit: saleItems.lineProfit,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .where(
        and(
          eq(sales.businessId, ctx.businessId),
          eq(sales.status, 'COMPLETED'),
          gte(sales.saleDate, from),
          lte(sales.saleDate, to),
        ),
      ),
  ]);

  const existingNames = new Set(bizProducts.map((p) => normalize(p.name)));
  const ingredientNamesNormalized = bizIngredients.map((i) => ({
    display: i.name,
    norm: normalize(i.name),
  }));

  const categoryProfitMap = new Map<string, number>();
  const uniqueDates = new Set<string>();
  let totalRecentQty = 0;

  for (const row of recentSales) {
    uniqueDates.add(row.saleDate);
    totalRecentQty += toNum(row.qty);
    categoryProfitMap.set(row.category, (categoryProfitMap.get(row.category) ?? 0) + toNum(row.profit));
  }

  const topCurrentCategory =
    Array.from(categoryProfitMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const activeProducts = bizProducts.filter((p) => p.isActive);
  const avgCurrentMarginPercent = activeProducts.length
    ? round2(
        activeProducts.reduce((sum, p) => {
          const sp = toNum(p.sellingPrice);
          const pc = toNum(p.prepCost);
          return sum + (sp > 0 ? ((sp - pc) / sp) * 100 : 0);
        }, 0) / activeProducts.length,
      )
    : 0;

  const salesDays = Math.max(uniqueDates.size, 1);
  const avgUnitsPerDayAll = totalRecentQty / salesDays;
  const volumeScale =
    uniqueDates.size > 0
      ? Math.max(0.45, Math.min(2.2, avgUnitsPerDayAll / Math.max(activeProducts.length * 18, 35)))
      : 1;

  const suggestions: SnackRecommendation[] = SNACK_CATALOG.map((cand) => {
    const matched = new Set<string>();
    for (const ing of ingredientNamesNormalized) {
      if (cand.keywords.some((kw) => ing.norm.includes(kw) || kw.includes(ing.norm))) {
        matched.add(ing.display);
      }
    }

    const sharedIngredientPercent = Math.min(
      100,
      Math.round((matched.size / Math.max(cand.ingredients.length, 1)) * 100),
    );
    const estCost = round2(cand.baseCost);
    const suggestedPrice = round2(cand.basePrice);
    const estProfit = round2(suggestedPrice - estCost);
    const marginPercent = suggestedPrice > 0 ? round2((estProfit / suggestedPrice) * 100) : 0;

    const alreadyOnMenu = Array.from(existingNames).some(
      (n) => n.includes(normalize(cand.name)) || normalize(cand.name).includes(n),
    );

    const estDailyUnits = Math.max(8, Math.round(cand.baseDailyUnits * volumeScale));
    const estMonthlyProfit = round2(estDailyUnits * estProfit * 26);

    const categoryBoost = topCurrentCategory === cand.category ? ` Matches your strongest category (${cand.category}).` : '';
    const invNote =
      matched.size > 0
        ? ` Shares ${matched.size} stocked ingredient(s): ${Array.from(matched).slice(0, 3).join(', ')}.`
        : ' Requires adding new pantry items before launching.';

    return {
      id: cand.id,
      name: cand.name,
      category: cand.category,
      estimatedCost: estCost,
      suggestedPrice,
      estimatedProfitPerItem: estProfit,
      marginPercent,
      expectedDemand: cand.demand,
      estimatedDailyUnits: estDailyUnits,
      estimatedMonthlyProfit: estMonthlyProfit,
      requiredIngredients: cand.ingredients,
      matchedInventoryIngredients: Array.from(matched),
      sharedIngredientPercent,
      reason: `${cand.rationale}${categoryBoost}${invNote}`,
      alreadyOnMenu,
      isPrediction: true as const,
    };
  })
    .sort((a, b) => {
      if (a.alreadyOnMenu !== b.alreadyOnMenu) return a.alreadyOnMenu ? 1 : -1;
      const scoreA = a.sharedIngredientPercent * 1.4 + a.marginPercent * 0.9 + (a.expectedDemand === 'High' ? 20 : 0);
      const scoreB = b.sharedIngredientPercent * 1.4 + b.marginPercent * 0.9 + (b.expectedDemand === 'High' ? 20 : 0);
      return scoreB - scoreA;
    });

  return {
    disclaimer:
      'All demand levels, daily unit counts, and monthly profit figures below are predictions based on typical Indian canteen benchmarks and your recorded history — not guaranteed results.',
    analyzedProducts: activeProducts.length,
    analyzedSalesDays: uniqueDates.size,
    stockedIngredientsCount: bizIngredients.length,
    topCurrentCategory,
    avgCurrentMarginPercent,
    suggestions,
  };
}

export async function getReportExport(
  ctx: AuthContext,
  type: ReportType,
  from: string,
  to: string,
): Promise<ReportExportData> {
  const generatedAt = new Date().toISOString();

  if (type === 'sales') {
    const rowsDb = await db
      .select()
      .from(sales)
      .where(
        and(
          eq(sales.businessId, ctx.businessId),
          gte(sales.saleDate, from),
          lte(sales.saleDate, to),
        ),
      )
      .orderBy(desc(sales.saleDate), desc(sales.id));

    let totalQty = 0;
    let totalRev = 0;
    let totalCost = 0;
    let totalProfit = 0;
    for (const r of rowsDb) {
      if (r.status === 'COMPLETED') {
        totalQty += toNum(r.totalQty);
        totalRev += toNum(r.totalRevenue);
        totalCost += toNum(r.totalCost);
        totalProfit += toNum(r.totalProfit);
      }
    }

    return {
      type,
      title: 'Sales Report',
      from,
      to,
      generatedAt,
      columns: ['Date', 'Shift / Label', 'Entry Type', 'Status', 'Qty Sold', 'Revenue (INR)', 'Est. Cost (INR)', 'Est. Profit (INR)', 'Recorded By'],
      rows: rowsDb.map((r) => [
        r.saleDate,
        r.shiftLabel,
        r.entryType === 'DAILY_CLOSING' ? 'Daily Closing' : 'Cashier Shift',
        r.status,
        round2(toNum(r.totalQty)),
        round2(toNum(r.totalRevenue)),
        round2(toNum(r.totalCost)),
        round2(toNum(r.totalProfit)),
        r.recordedByEmail,
      ]),
      summary: [
        { label: 'Completed Records', value: rowsDb.filter((r) => r.status === 'COMPLETED').length },
        { label: 'Total Qty Sold', value: round2(totalQty) },
        { label: 'Total Revenue', value: round2(totalRev) },
        { label: 'Total COGS', value: round2(totalCost) },
        { label: 'Gross Profit', value: round2(totalProfit) },
      ],
    };
  }

  if (type === 'products') {
    const [allProducts, soldRows] = await Promise.all([
      db.select().from(products).where(eq(products.businessId, ctx.businessId)).orderBy(products.name),
      db
        .select({
          productId: saleItems.productId,
          qty: saleItems.quantity,
          revenue: saleItems.lineRevenue,
          cost: saleItems.lineCost,
          profit: saleItems.lineProfit,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .where(
          and(
            eq(sales.businessId, ctx.businessId),
            eq(sales.status, 'COMPLETED'),
            gte(sales.saleDate, from),
            lte(sales.saleDate, to),
          ),
        ),
    ]);

    const agg = new Map<number, { qty: number; rev: number; cost: number; profit: number }>();
    for (const s of soldRows) {
      const cur = agg.get(s.productId) ?? { qty: 0, rev: 0, cost: 0, profit: 0 };
      cur.qty += toNum(s.qty);
      cur.rev += toNum(s.revenue);
      cur.cost += toNum(s.cost);
      cur.profit += toNum(s.profit);
      agg.set(s.productId, cur);
    }

    let totalRev = 0;
    let totalProfit = 0;
    const rows = allProducts.map((p) => {
      const st = agg.get(p.id) ?? { qty: 0, rev: 0, cost: 0, profit: 0 };
      const sp = toNum(p.sellingPrice);
      const pc = toNum(p.prepCost);
      totalRev += st.rev;
      totalProfit += st.profit;
      return [
        p.name,
        p.category,
        p.isActive ? 'Active' : 'Inactive',
        round2(pc),
        round2(sp),
        round2(sp - pc),
        round2(toNum(p.stockQty)),
        round2(st.qty),
        round2(st.rev),
        round2(st.profit),
      ];
    });

    return {
      type,
      title: 'Product Performance Report',
      from,
      to,
      generatedAt,
      columns: ['Item Name', 'Category', 'Status', 'Prep Cost (INR)', 'Selling Price (INR)', 'Profit/Item (INR)', 'Current Stock', 'Qty Sold', 'Revenue (INR)', 'Total Profit (INR)'],
      rows,
      summary: [
        { label: 'Total Menu Items', value: allProducts.length },
        { label: 'Active Items', value: allProducts.filter((p) => p.isActive).length },
        { label: 'Range Revenue', value: round2(totalRev) },
        { label: 'Range Gross Profit', value: round2(totalProfit) },
      ],
    };
  }

  if (type === 'groceries') {
    const rowsDb = await db
      .select()
      .from(groceryPurchases)
      .where(
        and(
          eq(groceryPurchases.businessId, ctx.businessId),
          gte(groceryPurchases.purchaseDate, from),
          lte(groceryPurchases.purchaseDate, to),
        ),
      )
      .orderBy(desc(groceryPurchases.purchaseDate), desc(groceryPurchases.id));

    const totalSpend = rowsDb.reduce((s, r) => s + toNum(r.totalCost), 0);

    return {
      type,
      title: 'Grocery Purchases Report',
      from,
      to,
      generatedAt,
      columns: ['Date', 'Ingredient', 'Quantity', 'Unit', 'Unit Cost (INR)', 'Total Cost (INR)', 'Supplier', 'Expiry Date', 'Notes'],
      rows: rowsDb.map((r) => [
        r.purchaseDate,
        r.ingredientNameSnapshot,
        round2(toNum(r.quantity)),
        r.unit,
        round2(toNum(r.unitCost)),
        round2(toNum(r.totalCost)),
        r.supplier,
        r.expiryDate ?? '',
        r.notes,
      ]),
      summary: [
        { label: 'Purchases Logged', value: rowsDb.length },
        { label: 'Total Cash Spend', value: round2(totalSpend) },
      ],
    };
  }

  if (type === 'expenses') {
    const rowsDb = await db
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.businessId, ctx.businessId),
          gte(expenses.expenseDate, from),
          lte(expenses.expenseDate, to),
        ),
      )
      .orderBy(desc(expenses.expenseDate), desc(expenses.id));

    const totalAmt = rowsDb.reduce((s, r) => s + toNum(r.amount), 0);

    return {
      type,
      title: 'Operating Expenses Report',
      from,
      to,
      generatedAt,
      columns: ['Date', 'Expense Name', 'Category', 'Amount (INR)', 'Source', 'Description', 'Recorded By'],
      rows: rowsDb.map((r) => [
        r.expenseDate,
        r.name,
        r.category,
        round2(toNum(r.amount)),
        r.sourceType === 'CYLINDER' ? 'LPG Sync' : 'Manual',
        r.description,
        r.recordedByEmail,
      ]),
      summary: [
        { label: 'Entries', value: rowsDb.length },
        { label: 'Total Expenses', value: round2(totalAmt) },
      ],
    };
  }

  if (type === 'cylinders') {
    const rowsDb = await db
      .select()
      .from(cylinderRecords)
      .where(
        and(
          eq(cylinderRecords.businessId, ctx.businessId),
          gte(cylinderRecords.purchaseDate, from),
          lte(cylinderRecords.purchaseDate, to),
        ),
      )
      .orderBy(desc(cylinderRecords.purchaseDate), desc(cylinderRecords.id));

    const totalCost = rowsDb.reduce((s, r) => s + toNum(r.cost), 0);
    const totalCount = rowsDb.reduce((s, r) => s + r.cylinderCount, 0);

    return {
      type,
      title: 'LPG Cylinder Report',
      from,
      to,
      generatedAt,
      columns: ['Purchase Date', 'Start Date', 'Replaced On', 'Count', 'Total Cost (INR)', 'Est. Days', 'Supplier', 'Notes'],
      rows: rowsDb.map((r) => [
        r.purchaseDate,
        r.startDate ?? '',
        r.replacementDate ?? '',
        r.cylinderCount,
        round2(toNum(r.cost)),
        r.estimatedDays,
        r.supplier,
        r.notes,
      ]),
      summary: [
        { label: 'Cylinders Purchased', value: totalCount },
        { label: 'Total LPG Cost', value: round2(totalCost) },
      ],
    };
  }

  // Monthly profit report
  const month = to.slice(0, 7);
  const pl = await getMonthlyProfitLoss(ctx, month);

  return {
    type: 'profit',
    title: `Monthly Profit & Loss (${month})`,
    from: `${month}-01`,
    to,
    generatedAt,
    columns: ['Metric', 'Amount (INR)', 'Notes'],
    rows: [
      ['Total Revenue', pl.current.revenue, 'Completed daily & shift sales'],
      ['Cost of Goods Sold (COGS)', pl.current.cogs, 'Snapshot prep cost of items sold'],
      ['Gross Profit', pl.current.grossProfit, 'Revenue minus COGS'],
      ['Operating Expenses', pl.current.operatingExpenses, 'Includes synced LPG cylinder expense'],
      ['Net Operating Profit', pl.current.netOperatingProfit, `Margin: ${pl.current.profitMarginPercent}%`],
      ['Grocery Cash Purchases', pl.current.groceryCashPurchases, 'Tracked as inventory cash outflow (not double-counted)'],
      ['Operating Cash Flow', pl.current.operatingCashFlow, 'Revenue minus grocery purchases & operating expenses'],
      ['Current Inventory Asset Value', pl.inventoryAssetValue, 'Stock on hand at cost'],
    ],
    summary: [
      { label: 'Revenue', value: pl.current.revenue },
      { label: 'Operating Expenses', value: pl.current.operatingExpenses },
      { label: 'Net Operating Profit', value: pl.current.netOperatingProfit },
      { label: 'Profit Margin %', value: pl.current.profitMarginPercent },
    ],
  };
}

export async function getSheetsExportBundle(
  ctx: AuthContext,
  from: string,
  to: string,
): Promise<SheetsExportBundle> {
  const month = to.slice(0, 7);
  const [[biz], salesRep, productsRep, groceriesRep, expensesRep, plRep] = await Promise.all([
    db.select().from(businesses).where(eq(businesses.id, ctx.businessId)).limit(1),
    getReportExport(ctx, 'sales', from, to),
    getReportExport(ctx, 'products', from, to),
    getReportExport(ctx, 'groceries', from, to),
    getReportExport(ctx, 'expenses', from, to),
    getReportExport(ctx, 'profit', from, to),
  ]);

  const makeTab = (title: string, report: ReportExportData) => ({
    title,
    rows: [report.columns, ...report.rows],
    rowCount: report.rows.length,
  });

  return {
    businessName: biz?.name ?? 'Smart Canteen',
    from,
    to,
    month,
    generatedAt: new Date().toISOString(),
    tabs: [
      makeTab('Daily Sales', salesRep),
      makeTab('Food Items', productsRep),
      makeTab('Groceries', groceriesRep),
      makeTab('Expenses', expensesRep),
      makeTab('Monthly P&L', plRep),
    ],
  };
}

export async function exportBusinessBackup(ctx: AuthContext): Promise<BackupSnapshot> {
  const [
    [biz],
    bizProducts,
    bizPriceHistory,
    bizIngredients,
    bizRecipes,
    bizPurchases,
    bizSales,
    bizSaleItems,
    bizCylinders,
    bizExpenses,
  ] = await Promise.all([
    db.select().from(businesses).where(eq(businesses.id, ctx.businessId)).limit(1),
    db.select().from(products).where(eq(products.businessId, ctx.businessId)),
    db.select().from(priceHistory).where(eq(priceHistory.businessId, ctx.businessId)),
    db.select().from(ingredients).where(eq(ingredients.businessId, ctx.businessId)),
    db.select().from(recipes).where(eq(recipes.businessId, ctx.businessId)),
    db.select().from(groceryPurchases).where(eq(groceryPurchases.businessId, ctx.businessId)),
    db.select().from(sales).where(eq(sales.businessId, ctx.businessId)),
    db.select().from(saleItems).where(eq(saleItems.businessId, ctx.businessId)),
    db.select().from(cylinderRecords).where(eq(cylinderRecords.businessId, ctx.businessId)),
    db.select().from(expenses).where(eq(expenses.businessId, ctx.businessId)),
  ]);

  const saleItemsBySale = new Map<number, typeof bizSaleItems>();
  for (const item of bizSaleItems) {
    const arr = saleItemsBySale.get(item.saleId) ?? [];
    arr.push(item);
    saleItemsBySale.set(item.saleId, arr);
  }

  return {
    format: 'smart-canteen-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    business: {
      name: biz?.name ?? 'Smart Canteen',
      address: biz?.address ?? '',
      phone: biz?.phone ?? '',
      lowStockDefault: biz?.lowStockDefault ?? 10,
    },
    products: bizProducts.map((p) => ({
      oldId: p.id,
      name: p.name,
      category: p.category,
      prepCost: round2(toNum(p.prepCost)),
      sellingPrice: round2(toNum(p.sellingPrice)),
      stockQty: round2(toNum(p.stockQty)),
      minStock: round2(toNum(p.minStock)),
      supplier: p.supplier,
      unit: p.unit,
      isActive: p.isActive,
    })),
    priceHistory: bizPriceHistory.map((h) => ({
      productOldId: h.productId,
      oldPrepCost: h.oldPrepCost !== null ? round2(toNum(h.oldPrepCost)) : null,
      newPrepCost: round2(toNum(h.newPrepCost)),
      oldSellingPrice: h.oldSellingPrice !== null ? round2(toNum(h.oldSellingPrice)) : null,
      newSellingPrice: round2(toNum(h.newSellingPrice)),
      reason: h.reason,
      changedAt: h.changedAt.toISOString(),
    })),
    ingredients: bizIngredients.map((i) => ({
      oldId: i.id,
      name: i.name,
      unit: i.unit,
      costPerUnit: Number(i.costPerUnit),
      stockQty: round2(toNum(i.stockQty)),
      minStock: round2(toNum(i.minStock)),
      supplier: i.supplier,
      expiryDate: i.expiryDate,
    })),
    recipes: bizRecipes.map((r) => ({
      productOldId: r.productId,
      ingredientOldId: r.ingredientId,
      qtyPerUnit: Number(r.qtyPerUnit),
    })),
    groceryPurchases: bizPurchases.map((g) => ({
      ingredientOldId: g.ingredientId,
      ingredientNameSnapshot: g.ingredientNameSnapshot,
      quantity: round2(toNum(g.quantity)),
      unit: g.unit,
      totalCost: round2(toNum(g.totalCost)),
      unitCost: Number(g.unitCost),
      purchaseDate: g.purchaseDate,
      supplier: g.supplier,
      expiryDate: g.expiryDate,
      notes: g.notes,
    })),
    sales: bizSales.map((s) => ({
      oldId: s.id,
      clientUuid: s.clientUuid,
      saleDate: s.saleDate,
      entryType: s.entryType,
      status: s.status,
      shiftLabel: s.shiftLabel,
      notes: s.notes,
      totalQty: round2(toNum(s.totalQty)),
      totalRevenue: round2(toNum(s.totalRevenue)),
      totalCost: round2(toNum(s.totalCost)),
      totalProfit: round2(toNum(s.totalProfit)),
      recordedByEmail: s.recordedByEmail,
      items: (saleItemsBySale.get(s.id) ?? []).map((it) => ({
        productOldId: it.productId,
        productNameSnapshot: it.productNameSnapshot,
        categorySnapshot: it.categorySnapshot,
        quantity: round2(toNum(it.quantity)),
        unitPrice: round2(toNum(it.unitPrice)),
        unitCost: round2(toNum(it.unitCost)),
        lineRevenue: round2(toNum(it.lineRevenue)),
        lineCost: round2(toNum(it.lineCost)),
        lineProfit: round2(toNum(it.lineProfit)),
      })),
    })),
    cylinderRecords: bizCylinders.map((c) => ({
      oldId: c.id,
      purchaseDate: c.purchaseDate,
      startDate: c.startDate,
      replacementDate: c.replacementDate,
      cylinderCount: c.cylinderCount,
      cost: round2(toNum(c.cost)),
      supplier: c.supplier,
      estimatedDays: c.estimatedDays,
      notes: c.notes,
    })),
    expenses: bizExpenses.map((e) => ({
      name: e.name,
      category: e.category,
      amount: round2(toNum(e.amount)),
      expenseDate: e.expenseDate,
      description: e.description,
      sourceType: e.sourceType,
      sourceOldId: e.sourceId,
    })),
  };
}

export async function restoreBusinessBackup(
  ctx: AuthContext,
  snapshot: BackupSnapshot,
): Promise<{
  restoredProducts: number;
  restoredIngredients: number;
  restoredSales: number;
  restoredExpenses: number;
}> {
  if (snapshot.format !== 'smart-canteen-backup' || snapshot.version !== 1) {
    throw new AppError('Unsupported backup file format or version.', 400);
  }

  return db.transaction(async (tx) => {
    // Wipe current business domain records in safe FK order (never touches users/team/other businesses)
    await tx.delete(saleItems).where(eq(saleItems.businessId, ctx.businessId));
    await tx.delete(sales).where(eq(sales.businessId, ctx.businessId));
    await tx.delete(stockMovements).where(eq(stockMovements.businessId, ctx.businessId));
    await tx.delete(recipes).where(eq(recipes.businessId, ctx.businessId));
    await tx.delete(groceryPurchases).where(eq(groceryPurchases.businessId, ctx.businessId));
    await tx.delete(priceHistory).where(eq(priceHistory.businessId, ctx.businessId));
    await tx.delete(expenses).where(eq(expenses.businessId, ctx.businessId));
    await tx.delete(cylinderRecords).where(eq(cylinderRecords.businessId, ctx.businessId));
    await tx.delete(products).where(eq(products.businessId, ctx.businessId));
    await tx.delete(ingredients).where(eq(ingredients.businessId, ctx.businessId));

    // Update business profile
    await tx
      .update(businesses)
      .set({
        name: snapshot.business.name,
        address: snapshot.business.address,
        phone: snapshot.business.phone,
        lowStockDefault: snapshot.business.lowStockDefault,
        updatedAt: new Date(),
      })
      .where(eq(businesses.id, ctx.businessId));

    const productIdMap = new Map<number, number>();
    for (const p of snapshot.products) {
      const [inserted] = await tx
        .insert(products)
        .values({
          businessId: ctx.businessId,
          name: p.name,
          category: p.category,
          prepCost: toFixed2(p.prepCost),
          sellingPrice: toFixed2(p.sellingPrice),
          stockQty: toFixed2(p.stockQty),
          minStock: toFixed2(p.minStock),
          supplier: p.supplier,
          unit: p.unit,
          isActive: p.isActive,
        })
        .returning({ id: products.id });
      productIdMap.set(p.oldId, inserted.id);
    }

    for (const h of snapshot.priceHistory) {
      const newProductId = productIdMap.get(h.productOldId);
      if (!newProductId) continue;
      await tx.insert(priceHistory).values({
        businessId: ctx.businessId,
        productId: newProductId,
        oldPrepCost: h.oldPrepCost !== null ? toFixed2(h.oldPrepCost) : null,
        newPrepCost: toFixed2(h.newPrepCost),
        oldSellingPrice: h.oldSellingPrice !== null ? toFixed2(h.oldSellingPrice) : null,
        newSellingPrice: toFixed2(h.newSellingPrice),
        reason: h.reason,
        changedByUserId: ctx.userId,
        changedAt: new Date(h.changedAt),
      });
    }

    const ingredientIdMap = new Map<number, number>();
    for (const ing of snapshot.ingredients) {
      const [inserted] = await tx
        .insert(ingredients)
        .values({
          businessId: ctx.businessId,
          name: ing.name,
          unit: ing.unit,
          costPerUnit: Number(ing.costPerUnit).toFixed(4),
          stockQty: toFixed2(ing.stockQty),
          minStock: toFixed2(ing.minStock),
          supplier: ing.supplier,
          expiryDate: ing.expiryDate,
        })
        .returning({ id: ingredients.id });
      ingredientIdMap.set(ing.oldId, inserted.id);
    }

    for (const r of snapshot.recipes) {
      const newPid = productIdMap.get(r.productOldId);
      const newIid = ingredientIdMap.get(r.ingredientOldId);
      if (!newPid || !newIid) continue;
      await tx.insert(recipes).values({
        businessId: ctx.businessId,
        productId: newPid,
        ingredientId: newIid,
        qtyPerUnit: Number(r.qtyPerUnit).toFixed(3),
      });
    }

    for (const g of snapshot.groceryPurchases) {
      const newIid = ingredientIdMap.get(g.ingredientOldId);
      if (!newIid) continue;
      await tx.insert(groceryPurchases).values({
        businessId: ctx.businessId,
        ingredientId: newIid,
        ingredientNameSnapshot: g.ingredientNameSnapshot,
        quantity: toFixed2(g.quantity),
        unit: g.unit,
        totalCost: toFixed2(g.totalCost),
        unitCost: Number(g.unitCost).toFixed(4),
        purchaseDate: g.purchaseDate,
        supplier: g.supplier,
        expiryDate: g.expiryDate,
        notes: g.notes,
        recordedByUserId: ctx.userId,
        recordedByEmail: ctx.email,
      });
    }

    // Handle possible clientUuid collisions with another business cleanly
    const incomingUuids = snapshot.sales.map((s) => s.clientUuid);
    const takenRows = incomingUuids.length
      ? await tx.select({ uuid: sales.clientUuid }).from(sales).where(inArray(sales.clientUuid, incomingUuids))
      : [];
    const takenSet = new Set(takenRows.map((r) => r.uuid));

    let restoredSales = 0;
    for (const s of snapshot.sales) {
      const safeUuid = takenSet.has(s.clientUuid)
        ? `${s.clientUuid}-r-${Date.now()}-${restoredSales}`
        : s.clientUuid;

      const [insertedSale] = await tx
        .insert(sales)
        .values({
          businessId: ctx.businessId,
          clientUuid: safeUuid,
          saleDate: s.saleDate,
          entryType: s.entryType,
          status: s.status,
          shiftLabel: s.shiftLabel,
          notes: s.notes,
          totalQty: toFixed2(s.totalQty),
          totalRevenue: toFixed2(s.totalRevenue),
          totalCost: toFixed2(s.totalCost),
          totalProfit: toFixed2(s.totalProfit),
          recordedByUserId: ctx.userId,
          recordedByEmail: s.recordedByEmail || ctx.email,
        })
        .returning({ id: sales.id });

      for (const it of s.items) {
        const newPid = productIdMap.get(it.productOldId);
        if (!newPid) continue;
        await tx.insert(saleItems).values({
          businessId: ctx.businessId,
          saleId: insertedSale.id,
          productId: newPid,
          productNameSnapshot: it.productNameSnapshot,
          categorySnapshot: it.categorySnapshot,
          quantity: toFixed2(it.quantity),
          unitPrice: toFixed2(it.unitPrice),
          unitCost: toFixed2(it.unitCost),
          lineRevenue: toFixed2(it.lineRevenue),
          lineCost: toFixed2(it.lineCost),
          lineProfit: toFixed2(it.lineProfit),
        });
      }
      restoredSales += 1;
    }

    const cylinderIdMap = new Map<number, number>();
    for (const c of snapshot.cylinderRecords) {
      const [inserted] = await tx
        .insert(cylinderRecords)
        .values({
          businessId: ctx.businessId,
          purchaseDate: c.purchaseDate,
          startDate: c.startDate,
          replacementDate: c.replacementDate,
          cylinderCount: c.cylinderCount,
          cost: toFixed2(c.cost),
          supplier: c.supplier,
          estimatedDays: c.estimatedDays,
          notes: c.notes,
          recordedByUserId: ctx.userId,
        })
        .returning({ id: cylinderRecords.id });
      cylinderIdMap.set(c.oldId, inserted.id);
    }

    for (const e of snapshot.expenses) {
      const remappedSourceId =
        e.sourceType === 'CYLINDER' && e.sourceOldId !== null
          ? (cylinderIdMap.get(e.sourceOldId) ?? null)
          : null;
      await tx.insert(expenses).values({
        businessId: ctx.businessId,
        name: e.name,
        category: e.category,
        amount: toFixed2(e.amount),
        expenseDate: e.expenseDate,
        description: e.description,
        sourceType: e.sourceType,
        sourceId: remappedSourceId,
        recordedByUserId: ctx.userId,
        recordedByEmail: ctx.email,
      });
    }

    await tx.insert(auditLogs).values({
      businessId: ctx.businessId,
      userId: ctx.userId,
      userEmail: ctx.email,
      userRole: ctx.role,
      action: 'RESTORE_BACKUP',
      entityType: 'BUSINESS',
      entityId: ctx.businessId,
      summary: `Restored backup (${snapshot.products.length} items, ${snapshot.ingredients.length} ingredients, ${restoredSales} sales, ${snapshot.expenses.length} expenses).`,
    });

    return {
      restoredProducts: snapshot.products.length,
      restoredIngredients: snapshot.ingredients.length,
      restoredSales,
      restoredExpenses: snapshot.expenses.length,
    };
  });
}
