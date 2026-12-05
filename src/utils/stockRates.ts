import type { StockItem } from '../types/accounting.ts';

export const DEFAULT_STOCK_STANDARD_RATES: Record<string, number> = {
  aqt: 5000,
  nigger: 4900,
  chaant: 4500,
  bora: 3900,
};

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

export function computeAqtAdjustedSaleRate(
  itemName: string,
  stockItems: StockItem[],
  activeAqtRate: number | null | undefined,
  stockItemId?: number | null,
): number {
  const stdRate = getItemStandardRate(itemName, stockItems, stockItemId);
  const aqtStd = getAqtStandardRate(stockItems);
  const hasActiveAqt =
    typeof activeAqtRate === 'number' &&
    Number.isFinite(activeAqtRate) &&
    activeAqtRate > 0;

  if (isAqtItemName(itemName)) {
    return hasActiveAqt ? activeAqtRate : aqtStd;
  }

  if (isAqtLinkedItemName(itemName)) {
    if (stdRate <= 0) return 0;
    const delta = hasActiveAqt ? activeAqtRate - aqtStd : 0;
    return Math.max(0, Math.round((stdRate + delta) * 100) / 100);
  }

  return stdRate;
}
