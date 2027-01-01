import { Prisma } from '@prisma/client';
import { isoDate } from '../../common/date';
import { cents } from '../records/supplier-account';
type Tx = Prisma.TransactionClient;
export async function cash(tx: Tx, tenantId: string) {
  const where = { tenantId };
  const settings = await tx.businessSettings.findUnique({ where });
  const starting = cents((settings?.data as any)?.openingCash || 0);
  const ops = await tx.operation.findMany({
    where: { tenantId, kind: { in: ['Bank', 'Transfer', 'Deposit', 'Collect', 'Close', 'Allocate'] } },
    orderBy: { stamp: 'asc' },
  });
  const entries = await tx.$queryRaw<
    { ref: string; kind: string; stamp: Date; value: number }[]
  >`SELECT ref,kind,stamp,value::float8 FROM pos_cash WHERE "tenantId"=${tenantId} AND value<>0 ORDER BY stamp`;
  const banks = new Map<string, string>([['cash', 'Cash in hand']]);
  const balances: Record<string, number> = { cash: starting };
  const rows: {
    date: string;
    account: string;
    kind: string;
    ref: string;
    value: number;
    balance: number;
    stamp: number;
  }[] = [];
  const held = new Map(ops.filter((x) => x.kind === 'Collect').map((x) => [x.id, x.subject]));
  const assigned = new Map(ops.filter((x) => x.kind === 'Allocate').map((x) => [x.ref, x.subject]));
  const moves: { stamp: Date; account: string; kind: string; ref: string; amount: number }[] = [];
  for (const e of entries)
    moves.push({
      stamp: e.stamp,
      kind: e.kind,
      ref: e.ref,
      account:
        e.kind === 'Customer payment' && held.has(e.ref)
          ? 'held:' + held.get(e.ref)
          : assigned.get(e.kind + '|' + e.ref) || 'cash',
      amount: cents(e.value),
    });
  for (const op of ops) {
    if (op.kind === 'Bank') {
      banks.set(op.id, op.ref);
      balances[op.id] = 0;
    }
    if (op.kind === 'Collect') banks.set('held:' + op.subject, 'Unsettled · ' + (op.detail as any).employee);
    if (['Transfer', 'Deposit'].includes(op.kind)) {
      const from = op.kind === 'Deposit' ? 'held:' + op.subject : op.subject;
      const to = op.ref;
      moves.push(
        { account: from, stamp: op.stamp, kind: op.kind, ref: op.id, amount: -cents(op.amount) },
        { account: to, stamp: op.stamp, kind: op.kind, ref: op.id, amount: cents(op.amount) },
      );
    }
  }
  const today = isoDate();
  for (const e of moves.sort((a, b) => +a.stamp - +b.stamp)) {
    const date = isoDate(e.stamp);
    if (date > today) continue;
    balances[e.account] = (balances[e.account] || 0) + e.amount;
    rows.push({
      date,
      stamp: +e.stamp,
      account: e.account,
      kind: e.kind,
      ref: e.ref,
      value: e.amount / 100,
      balance: balances[e.account] / 100,
    });
  }
  return {
    rows,
    accounts: Array.from(banks, ([id, name]) => ({
      id,
      name,
      balance: (balances[id] || 0) / 100,
      opening: id === 'cash' ? starting / 100 : 0,
    })),
    total: Object.values(balances).reduce((a, b) => a + b, 0) / 100,
  };
}
