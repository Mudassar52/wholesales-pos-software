// Use only on a disposable local database. Set V21_SERVICE to the baseline compiled
// accounting.service.js beside the v22 compiled module so both use the same Prisma library.
import assert from 'node:assert/strict';
import { PrismaService as PrismaClient } from '../dist/common/prisma.service.js';
import { AccountingService } from '../dist/modules/accounting/accounting.service.js';
assert.equal(process.env.DATABASE_URL, 'postgresql://postgres@127.0.0.1:55432/postgres');
const { AccountingService: Old } = await import(process.env.V21_SERVICE);
const db = new PrismaClient();
try {
  const ids = await db.user.findMany({ select: { id: true } });
  assert(ids.length > 1);
  const old = new Old(db),
    current = new AccountingService(db);
  let count = 0;
  for (const { id } of ids) {
    for (const [from, to] of [
      ['2000-01-01', '2000-01-02'],
      ['2020-01-01', '2035-01-01'],
      ['2026-12-31', '2026-12-31'],
      ['2034-01-01', '2034-02-01'],
    ]) {
      const baseline = await old.build(id, from, to);
      assert.deepStrictEqual(await current.build(id, from, to), baseline);
      count++;
    }
  }
  console.log('PASS accounting parity', count, 'complete reports');
} finally {
  await db.$disconnect();
}
