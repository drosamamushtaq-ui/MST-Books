import type { StockItem } from '../types/accounting.ts';

export const DEFAULT_STOCK_STANDARD_RATES: Record<string, number> = {
  aqt: 5000,
  nigger: 4900,
  at: 4700,
  chaant: 4500,
  bora: 3900,
};

export const SCRAP_STOCK_KEYS = new Set<string>([
  'aqt',
  'nigger',
  'at',
  'chaant',
  'bora',
  'deg',
]);

export const STEEL_PRODUCT_STOCK_ITEMS: ReadonlyArray<{
  name: string;
  sku: string;
  unit: string;
}> = [
  { name: 'TR 600 G', sku: 'TR-600G', unit: 'Pcs' },
  { name: 'TR 700 G', sku: 'TR-700G', unit: 'Pcs' },
  { name: 'TR 800 G', sku: 'TR-800G', unit: 'Pcs' },
  { name: 'TR 900 G', sku: 'TR-900G', unit: 'Pcs' },
  { name: 'TR 1000 G', sku: 'TR-1000G', unit: 'Pcs' },
  { name: 'Sarya 1/4', sku: 'SR-1-4', unit: 'Pcs' },
  { name: 'Sarya 3/8', sku: 'SR-3-8', unit: 'Pcs' },
  { name: 'Sarya 1/2', sku: 'SR-1-2', unit: 'Pcs' },
  { name: 'Sarya 3/4', sku: 'SR-3-4', unit: 'Pcs' },
  { name: 'Sarya 1" inch', sku: 'SR-1IN', unit: 'Pcs' },
  { name: 'Gardar 6*4', sku: 'GD-6X4', unit: 'Pcs' },
  { name: 'Gardar 8*4', sku: 'GD-8X4', unit: 'Pcs' },
  { name: 'Gardar 7*4', sku: 'GD-7X4', unit: 'Pcs' },
];

export const AQT_LINKED_ITEM_KEYS = new Set<string>([
  'nigger',
  'at',
  'chaant',
  'bora',
]);

export function normalizeStockKey(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase();
}

export function isScrapStockName(name: string): boolean {
  return SCRAP_STOCK_KEYS.has(normalizeStockKey(name));
}

export function getSteelProductOrderIndex(name: string): number {
  const key = normalizeStockKey(name);
  return STEEL_PRODUCT_STOCK_ITEMS.findIndex((it) => normalizeStockKey(it.name) === key);
}

export function isSteelProductStockName(name: string): boolean {
  return getSteelProductOrderIndex(name) !== -1;
}

export function formatBillItemDisplayName(
  itemName: string,
  itemDetail?: string | null,
): string {
  const base = String(itemName || '').trim();
  const detail = String(itemDetail || '').trim();
  if (!detail) return base;
  return base ? `${base} - ${detail}` : detail;
}

export function isAqtItemName(name: string): boolean {
  return normalizeStockKey(name) === 'aqt';
}

export function isAqtLinkedItemName(name: string): boolean {
  return AQT_LINKED_ITEM_KEYS.has(normalizeStockKey(name));
}

export function findStockItemByNameOrId(
  stockItems: StockItem[],
  itemName: string,
  stockItemId?: number | null,
): StockItem | undefined {
  if (stockItemId) {
    const byId = stockItems.find((s) => s.id === stockItemId);
    if (byId) return byId;
  }
  const key = normalizeStockKey(itemName);
  if (!key) return undefined;
  return stockItems.find((s) => normalizeStockKey(s.name) === key);
}

export function getAqtStandardRate(stockItems: StockItem[]): number {
  const aqt = stockItems.find((s) => isAqtItemName(s.name));
  if (aqt && aqt.sale_price > 0) {
    return aqt.sale_price;
  }
  return DEFAULT_STOCK_STANDARD_RATES.aqt;
}

export function getItemStandardRate(
  itemName: string,
  stockItems: StockItem[],
  stockItemId?: number | null,
): number {
  const matched = findStockItemByNameOrId(stockItems, itemName, stockItemId);
  if (matched && matched.sale_price > 0) {
    return matched.sale_price;
  }
  const key = normalizeStockKey(itemName);
  return DEFAULT_STOCK_STANDARD_RATES[key] ?? 0;
}

export function getAqtPurchaseOrStdRate(stockItems: StockItem[]): number {
  const aqt = stockItems.find((s) => isAqtItemName(s.name));
  if (aqt && aqt.purchase_price > 0) {
    return aqt.purchase_price;
  }
  return getAqtStandardRate(stockItems);
}

export function computeAqtAdjustedBillRate(
  itemName: string,
  stockItems: StockItem[],
  activeAqtRate: number | null | undefined,
  billType: 'BILL' | 'PURCHASE_BILL' | 'COUNTER_SALE' = 'BILL',
  stockItemId?: number | null,
): number {
  const isPurchase = billType === 'PURCHASE_BILL';
  const matched = findStockItemByNameOrId(stockItems, itemName, stockItemId);
  const stdRate = getItemStandardRate(itemName, stockItems, stockItemId);
  const baseRate = isPurchase
    ? matched && matched.purchase_price > 0
      ? matched.purchase_price
      : stdRate
    : stdRate;
  const aqtBase = isPurchase
    ? getAqtPurchaseOrStdRate(stockItems)
    : getAqtStandardRate(stockItems);
  const hasActiveAqt =
    typeof activeAqtRate === 'number' &&
    Number.isFinite(activeAqtRate) &&
    activeAqtRate > 0;

  if (isAqtItemName(itemName)) {
    return hasActiveAqt ? activeAqtRate : aqtBase;
  }

  if (isAqtLinkedItemName(itemName)) {
    if (baseRate <= 0) return 0;
    const delta = hasActiveAqt ? activeAqtRate - aqtBase : 0;
    return Math.max(0, Math.round((baseRate + delta) * 100) / 100);
  }

  return baseRate;
}

export function computeAqtAdjustedSaleRate(
  itemName: string,
  stockItems: StockItem[],
  activeAqtRate: number | null | undefined,
  stockItemId?: number | null,
): number {
  return computeAqtAdjustedBillRate(
    itemName,
    stockItems,
    activeAqtRate,
    'BILL',
    stockItemId,
  );
}
