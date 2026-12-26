export type UserRole = 'OWNER' | 'MANAGER' | 'CASHIER';

export type ProductCategory =
  | 'Snacks'
  | 'Beverages'
  | 'Bakery'
  | 'Meals'
  | 'Sweets'
  | 'Other';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Snacks',
  'Beverages',
  'Bakery',
  'Meals',
  'Sweets',
  'Other',
];

export type SaleEntryType = 'DAILY_CLOSING' | 'CASHIER_SHIFT';
export type SaleStatus = 'DRAFT' | 'COMPLETED';

export interface MeResponse {
  user: {
    id: number;
    email: string;
    displayName: string;
    photoUrl: string;
    role: UserRole;
  };
  business: {
    id: number;
    name: string;
    address: string;
    phone: string;
    lowStockDefault: number;
  };
}

export interface ProductRecord {
  id: number;
  name: string;
  category: ProductCategory;
  prepCost: number;
  sellingPrice: number;
  previousSellingPrice: number | null;
  profitPerItem: number;
  marginPercent: number;
  stockQty: number;
  minStock: number;
  supplier: string;
  unit: string;
  isActive: boolean;
  totalSoldQty: number;
  updatedAt: string;
}

export interface PriceHistoryRecord {
  id: number;
  productId: number;
  oldPrepCost: number | null;
  newPrepCost: number;
  oldSellingPrice: number | null;
  newSellingPrice: number;
  reason: string;
  changedByEmail: string;
  changedAt: string;
}

export interface SaleItemRecord {
  id?: number;
  productId: number;
  productNameSnapshot: string;
  categorySnapshot: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  lineRevenue: number;
  lineCost: number;
  lineProfit: number;
}

export interface SaleRecord {
  id: number;
  clientUuid: string;
  saleDate: string;
  entryType: SaleEntryType;
  status: SaleStatus;
  shiftLabel: string;
  notes: string;
  totalQty: number;
  totalRevenue: number;
  totalCost: number;
  totalProfit: number;
  recordedByEmail: string;
  createdAt: string;
  updatedAt: string;
  items?: SaleItemRecord[];
}

export interface DashboardSummary {
  range: { from: string; to: string };
  today: {
    revenue: number;
    cost: number;
    profit: number;
    expenses: number;
    netProfit: number;
    qty: number;
    entriesCount: number;
  };
  month: {
    revenue: number;
    cost: number;
    profit: number;
    expenses: number;
    netProfit: number;
    grocerySpend: number;
    cylinderSpend: number;
    qty: number;
    marginPercent: number;
  };
  selectedRange: {
    revenue: number;
    cost: number;
    profit: number;
    qty: number;
    marginPercent: number;
    daysRecorded: number;
  };
  counts: {
    activeProducts: number;
    totalProducts: number;
    lowStockCount: number;
    outOfStockCount: number;
    lowStockIngredientsCount: number;
  };
  nextCylinderReminder: {
    estimatedReplacementDate: string;
    daysRemaining: number;
    supplier: string;
  } | null;
  dailyTrend: Array<{
    date: string;
    label: string;
    revenue: number;
    cost: number;
    profit: number;
    qty: number;
  }>;
  productPerformance: Array<{
    productId: number;
    name: string;
    category: string;
    qty: number;
    revenue: number;
    cost: number;
    profit: number;
  }>;
  bestSellers: Array<{
    productId: number;
    name: string;
    category: string;
    qty: number;
    revenue: number;
    profit: number;
  }>;
  leastSellers: Array<{
    productId: number;
    name: string;
    category: string;
    qty: number;
    revenue: number;
    profit: number;
  }>;
  lowStockItems: Array<{
    id: number;
    name: string;
    category: string;
    stockQty: number;
    minStock: number;
    unit: string;
  }>;
  categoryBreakdown: Array<{
    category: string;
    revenue: number;
    profit: number;
    qty: number;
  }>;
}

export interface AuditLogRecord {
  id: number;
  userEmail: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId: number | null;
  summary: string;
  createdAt: string;
}

export interface TeamMemberRecord {
  id: number;
  email: string;
  role: UserRole;
  isActive: boolean;
  joined: boolean;
  createdAt: string;
}

export type IngredientUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';

export const INGREDIENT_UNITS: IngredientUnit[] = ['g', 'kg', 'ml', 'L', 'pcs'];

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Electricity',
  'Water',
  'Rent',
  'Transport',
  'Labour',
  'Maintenance',
  'Packaging',
  'LPG Cylinder',
  'Other',
] as const;

export interface IngredientRecord {
  id: number;
  name: string;
  unit: IngredientUnit;
  costPerUnit: number;
  stockQty: number;
  minStock: number;
  inventoryValue: number;
  supplier: string;
  expiryDate: string | null;
  isLowStock: boolean;
  isExpiringSoon: boolean;
  updatedAt: string;
}

export interface GroceryPurchaseRecord {
  id: number;
  ingredientId: number;
  ingredientNameSnapshot: string;
  quantity: number;
  unit: string;
  totalCost: number;
  unitCost: number;
  purchaseDate: string;
  supplier: string;
  expiryDate: string | null;
  notes: string;
  recordedByEmail: string;
  createdAt: string;
}

export interface StockMovementRecord {
  id: number;
  ingredientId: number;
  ingredientName: string;
  unit: string;
  movementType: string;
  qtyDelta: number;
  costSnapshot: number;
  referenceType: string;
  referenceId: number | null;
  movementDate: string;
  note: string;
  createdAt: string;
}

export interface RecipeLineRecord {
  id: number;
  productId: number;
  ingredientId: number;
  ingredientName: string;
  unit: string;
  qtyPerUnit: number;
  costPerUnit: number;
  lineCost: number;
  availableStock: number;
  isShortage: boolean;
}

export interface ProductRecipeOverview {
  productId: number;
  productName: string;
  category: ProductCategory;
  currentPrepCost: number;
  sellingPrice: number;
  unit: string;
  lines: RecipeLineRecord[];
  calculatedCost: number;
  maxServings: number | null;
  hasShortage: boolean;
}

export interface CylinderRecord {
  id: number;
  purchaseDate: string;
  startDate: string | null;
  replacementDate: string | null;
  cylinderCount: number;
  cost: number;
  supplier: string;
  estimatedDays: number;
  notes: string;
  estimatedReplacementDate: string | null;
  daysRemaining: number | null;
  createdAt: string;
}

export interface ExpenseRecord {
  id: number;
  name: string;
  category: string;
  amount: number;
  expenseDate: string;
  description: string;
  sourceType: 'MANUAL' | 'CYLINDER';
  sourceId: number | null;
  recordedByEmail: string;
  createdAt: string;
}

export interface MonthlyProfitLoss {
  month: string;
  previousMonth: string;
  current: {
    revenue: number;
    cogs: number;
    recipeConsumptionValue: number;
    grossProfit: number;
    operatingExpenses: number;
    netOperatingProfit: number;
    profitMarginPercent: number;
    groceryCashPurchases: number;
    cylinderExpenses: number;
    operatingCashFlow: number;
    qtySold: number;
    salesDays: number;
  };
  previous: {
    revenue: number;
    cogs: number;
    operatingExpenses: number;
    netOperatingProfit: number;
    profitMarginPercent: number;
  };
  inventoryAssetValue: number;
  expenseBreakdown: Array<{
    category: string;
    amount: number;
    sharePercent: number;
  }>;
  topProfitableProducts: Array<{
    productId: number;
    name: string;
    category: string;
    qty: number;
    revenue: number;
    cost: number;
    profit: number;
    marginPercent: number;
  }>;
  leastProfitableProducts: Array<{
    productId: number;
    name: string;
    category: string;
    qty: number;
    revenue: number;
    cost: number;
    profit: number;
    marginPercent: number;
  }>;
}

export interface SnackRecommendation {
  id: string;
  name: string;
  category: ProductCategory;
  estimatedCost: number;
  suggestedPrice: number;
  estimatedProfitPerItem: number;
  marginPercent: number;
  expectedDemand: 'High' | 'Medium' | 'Seasonal';
  estimatedDailyUnits: number;
  estimatedMonthlyProfit: number;
  requiredIngredients: string[];
  matchedInventoryIngredients: string[];
  sharedIngredientPercent: number;
  reason: string;
  alreadyOnMenu: boolean;
  isPrediction: true;
}

export interface RecommendationsResponse {
  disclaimer: string;
  analyzedProducts: number;
  analyzedSalesDays: number;
  stockedIngredientsCount: number;
  topCurrentCategory: string | null;
  avgCurrentMarginPercent: number;
  suggestions: SnackRecommendation[];
}

export type ReportType = 'sales' | 'products' | 'groceries' | 'expenses' | 'cylinders' | 'profit';

export interface ReportExportData {
  type: ReportType;
  title: string;
  from: string;
  to: string;
  generatedAt: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summary: Array<{ label: string; value: string | number }>;
}

export interface SheetsExportBundle {
  businessName: string;
  from: string;
  to: string;
  month: string;
  generatedAt: string;
  tabs: Array<{
    title: string;
    rows: Array<Array<string | number>>;
    rowCount: number;
  }>;
}

export interface BackupSnapshot {
  format: 'smart-canteen-backup';
  version: 1;
  exportedAt: string;
  business: {
    name: string;
    address: string;
    phone: string;
    lowStockDefault: number;
  };
  products: Array<{
    oldId: number;
    name: string;
    category: string;
    prepCost: number;
    sellingPrice: number;
    stockQty: number;
    minStock: number;
    supplier: string;
    unit: string;
    isActive: boolean;
  }>;
  priceHistory: Array<{
    productOldId: number;
    oldPrepCost: number | null;
    newPrepCost: number;
    oldSellingPrice: number | null;
    newSellingPrice: number;
    reason: string;
    changedAt: string;
  }>;
  ingredients: Array<{
    oldId: number;
    name: string;
    unit: string;
    costPerUnit: number;
    stockQty: number;
    minStock: number;
    supplier: string;
    expiryDate: string | null;
  }>;
  recipes: Array<{
    productOldId: number;
    ingredientOldId: number;
    qtyPerUnit: number;
  }>;
  groceryPurchases: Array<{
    ingredientOldId: number;
    ingredientNameSnapshot: string;
    quantity: number;
    unit: string;
    totalCost: number;
    unitCost: number;
    purchaseDate: string;
    supplier: string;
    expiryDate: string | null;
    notes: string;
  }>;
  sales: Array<{
    oldId: number;
    clientUuid: string;
    saleDate: string;
    entryType: string;
    status: string;
    shiftLabel: string;
    notes: string;
    totalQty: number;
    totalRevenue: number;
    totalCost: number;
    totalProfit: number;
    recordedByEmail: string;
    items: Array<{
      productOldId: number;
      productNameSnapshot: string;
      categorySnapshot: string;
      quantity: number;
      unitPrice: number;
      unitCost: number;
      lineRevenue: number;
      lineCost: number;
      lineProfit: number;
    }>;
  }>;
  cylinderRecords: Array<{
    oldId: number;
    purchaseDate: string;
    startDate: string | null;
    replacementDate: string | null;
    cylinderCount: number;
    cost: number;
    supplier: string;
    estimatedDays: number;
    notes: string;
  }>;
  expenses: Array<{
    name: string;
    category: string;
    amount: number;
    expenseDate: string;
    description: string;
    sourceType: string;
    sourceOldId: number | null;
  }>;
}

