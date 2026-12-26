import Dexie, { type Table } from 'dexie';
import type { ProductRecord, SaleEntryType, SaleStatus } from '../types/api.ts';

export interface PendingSaleItem {
  productId: number;
  productNameSnapshot: string;
  quantity: number;
  unitPrice?: number;
  unitCost: number;
}

export interface PendingSaleRecord {
  clientUuid: string;
  saleDate: string;
  entryType: SaleEntryType;
  status: SaleStatus;
  shiftLabel: string;
  notes: string;
  items: PendingSaleItem[];
  totalQty: number;
  totalRevenue: number;
  totalCost: number;
  totalProfit: number;
  syncState: 'pending' | 'failed';
  lastError: string;
  attempts: number;
  createdAt: string;
}

export interface OfflineMetaEntry {
  key: string;
  value: string;
}

class SmartCanteenOfflineDB extends Dexie {
  products!: Table<ProductRecord, number>;
  pendingSales!: Table<PendingSaleRecord, string>;
  meta!: Table<OfflineMetaEntry, string>;

  constructor() {
    super('SmartCanteenOfflineDB');
    this.version(1).stores({
      products: 'id, name, category, isActive',
      pendingSales: 'clientUuid, saleDate, syncState, createdAt',
      meta: 'key',
    });
  }
}

export const offlineDb = new SmartCanteenOfflineDB();

export async function cacheProductsOffline(list: ProductRecord[]): Promise<void> {
  await offlineDb.transaction('rw', offlineDb.products, offlineDb.meta, async () => {
    await offlineDb.products.clear();
    if (list.length > 0) {
      await offlineDb.products.bulkPut(list);
    }
    await offlineDb.meta.put({ key: 'productsCachedAt', value: new Date().toISOString() });
  });
}

export async function loadCachedProductsOffline(): Promise<ProductRecord[]> {
  return offlineDb.products.orderBy('name').toArray();
}

export async function queuePendingSale(record: Omit<PendingSaleRecord, 'syncState' | 'lastError' | 'attempts' | 'createdAt'>): Promise<PendingSaleRecord> {
  const entry: PendingSaleRecord = {
    ...record,
    syncState: 'pending',
    lastError: '',
    attempts: 0,
    createdAt: new Date().toISOString(),
  };
  await offlineDb.pendingSales.put(entry);
  return entry;
}

export async function listPendingSales(): Promise<PendingSaleRecord[]> {
  return offlineDb.pendingSales.orderBy('createdAt').toArray();
}

export async function removePendingSale(clientUuid: string): Promise<void> {
  await offlineDb.pendingSales.delete(clientUuid);
}

export async function markPendingSaleFailed(clientUuid: string, errorMessage: string): Promise<void> {
  const existing = await offlineDb.pendingSales.get(clientUuid);
  if (!existing) return;
  await offlineDb.pendingSales.put({
    ...existing,
    syncState: 'failed',
    lastError: errorMessage,
    attempts: existing.attempts + 1,
  });
}

export async function setLastSyncedAt(iso: string): Promise<void> {
  await offlineDb.meta.put({ key: 'lastSyncedAt', value: iso });
}

export async function getLastSyncedAt(): Promise<string | null> {
  const row = await offlineDb.meta.get('lastSyncedAt');
  return row?.value ?? null;
}
