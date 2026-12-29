import { Prisma } from '@prisma/client';

/** Converts Prisma Decimals to plain numbers for JSON responses. */
export function plain<T = any>(value: unknown): T {
  if (value instanceof Prisma.Decimal) return value.toNumber() as T;
  if (value instanceof Date) return value as T;
  if (Array.isArray(value)) return value.map((v) => plain(v)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k==='date' && v instanceof Date?v.toISOString().slice(0,10):plain(v)])) as T;
  }
  return value as T;
}

