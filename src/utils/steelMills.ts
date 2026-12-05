import type { SteelMill } from '../types/accounting.ts';

export const MILL_MIN_STANDARD_WEIGHT_KG = 11000;
export const MILL_MAX_STANDARD_WEIGHT_KG = 13200;
export const MILL_BASE_DIVISOR_KG = 12000;

export function normalizeMillName(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase();
}

export function findMatchingSteelMill(
  millName: string,
  steelMills: SteelMill[],
): SteelMill | undefined {
  const key = normalizeMillName(millName);
  if (!key) return undefined;
  return steelMills.find((m) => normalizeMillName(m.name) === key);
}

export function calculateSteelMillLabour(
  standardLabour: number,
  totalWeightKg: number,
): {
  labour: number;
  perKgRate: number;
  mode: 'EMPTY' | 'STANDARD' | 'PRO_RATA';
} {
  const std = Math.max(0, Number(standardLabour) || 0);
  const weight = Math.max(0, Number(totalWeightKg) || 0);
  const perKgRate = std > 0 ? std / MILL_BASE_DIVISOR_KG : 0;

  if (std <= 0 || weight <= 0) {
    return { labour: 0, perKgRate, mode: 'EMPTY' };
  }

  if (
    weight >= MILL_MIN_STANDARD_WEIGHT_KG &&
    weight <= MILL_MAX_STANDARD_WEIGHT_KG
  ) {
    return {
      labour: Math.round(std),
      perKgRate,
      mode: 'STANDARD',
    };
  }

  return {
    labour: Math.round(perKgRate * weight),
    perKgRate,
    mode: 'PRO_RATA',
  };
}
