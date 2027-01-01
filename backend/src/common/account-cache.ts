import type { Prisma } from '@prisma/client';

// For read-only RepeatableRead transactions only. Never use for payment validation.
// Keep immutable results local. Every request checks the database in its own
// snapshot, including when the change came from another API worker.
type Entry = { value: unknown; weight: number; expires: number };
const entries = new Map<string, Entry>();
const budget = 24 * 1024 * 1024; // Estimated object size, not heap bytes.
let weight = 0;
function drop(key: string) {
  const old = entries.get(key);
  if (old) {
    weight -= old.weight;
    entries.delete(key);
  }
}
setInterval(() => {
  const now = Date.now();
  for (const [key, row] of entries) if (row.expires <= now) drop(key);
}, 30000).unref();

export async function readAccount<T>(
  tx: Prisma.TransactionClient,
  tenantId: string,
  kind: 'customer' | 'supplier',
  account: string,
  scope: 'choices' | 'full' | 'sections',
  load: () => Promise<T>,
): Promise<T> {
  if (process.env.ACCOUNT_CACHE === 'off') return load();
  const [row] = await tx.$queryRaw<{ revision: bigint }[]>`
    SELECT revision FROM "AccountRevision"
    WHERE "tenantId"=${tenantId} AND kind=${kind} AND account=${account}`;
  const key = JSON.stringify([tenantId, kind, account, scope, String(row?.revision ?? 0)]);
  const old = entries.get(key);
  drop(key);
  if (old && old.expires > Date.now()) {
    entries.set(key, old);
    weight += old.weight;
    return old.value as T;
  }
  const value = await load();
  // Stop measuring oversized results without serializing a complete history.
  // Shared row objects are charged each time, conservatively.
  let size = key.length * 2 + 128;
  function fits(item: unknown, depth = 0): boolean {
    size += 32;
    if (size > budget / 2 || depth > 32) return false;
    if (typeof item === 'string') size += item.length * 2;
    else if (Array.isArray(item)) {
      for (const child of item) if (!fits(child, depth + 1)) return false;
    } else if (item && typeof item === 'object') {
      size += 64;
      for (const prop in item) {
        size += 16 + prop.length * 2;
        if (!fits((item as Record<string, unknown>)[prop], depth + 1)) return false;
      }
    }
    return size <= budget / 2;
  }
  if (!fits(value)) return value;
  drop(key);
  while (entries.size >= 128 || weight + size > budget) drop(entries.keys().next().value!);
  entries.set(key, { value, weight: size, expires: Date.now() + 90000 });
  weight += size;
  return value;
}
