import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { check, cents } from '../records/supplier-account';
import { dbDate, isoDate } from '../../common/date';
import { reference } from '../../common/context';
import { statement } from '../shops/statement';
import { FundsController } from '../shops/funds.controller';
import { SalesReturnsService } from '../sales-returns/sales-returns.service';
import { AuthUser } from '../../auth/auth.service';
import { amount, qty, word } from './input';
type Tx = Prisma.TransactionClient;
export async function supply(
  tx: Tx,
  u: AuthUser,
  b: any,
  funds: FundsController,
  returns: SalesReturnsService,
) {
  const { tenantId, id: actor } = u;
  const { id, kind } = b;
  const write = (subject: string, ref: string, value = 0, count = 0, detail: any = {}, event = id) =>
    tx.operation.create({
      data: { tenantId, id: event, actor, kind, subject, ref, amount: value, qty: count, detail },
    });
  if (kind === 'Employee') return write(id, word(b.name), 0, 0, { phone: word(b.phone), active: true });
  const subject = word(b.staff);
  const employee = await tx.operation.findFirstOrThrow({
    where: { tenantId, id: subject, kind: 'Employee' },
  });
  const latest =
    (await tx.operation.findFirst({
      where: { tenantId, kind: 'Profile', subject },
      orderBy: { stamp: 'desc' },
    })) || employee;
  if (kind === 'Profile')
    return write(subject, word(b.name), 0, 0, { phone: word(b.phone), active: b.active === true });
  const profile = { employee: latest.ref };
  const assigned = async (ref: string) =>
    tx.operation.findFirstOrThrow({ where: { tenantId, kind: 'Issue', subject, ref } });
  if (kind === 'Issue') {
    check((latest.detail as any).active, 'Employee is inactive');
    check(Array.isArray(b.orders) && b.orders.length && b.orders.length <= 50, 'Choose 1–50 invoices');
    for (const [index, orderId] of b.orders.entries()) {
      const o = await tx.order.findFirstOrThrow({
        where: { tenantId, id: word(orderId), status: { not: 'cancelled' } },
        include: { items: true },
      });
      check(
        !(await tx.salesReturn.count({ where: { tenantId, orderId: o.id } })),
        'Use an invoice without earlier returns',
      );
      check(o.shopId, 'Choose an invoice linked to a customer account');
      const lines = o.items.map((i) => ({ itemId: i.id, name: i.name, qty: i.qty, price: Number(i.price) }));
      await write(
        subject,
        o.id,
        Number(o.total),
        lines.reduce((s, l) => s + l.qty, 0),
        { ...profile, code: o.code, shop: o.shop, lines },
        index ? randomUUID() : id,
      );
    }
    return;
  }
  if (kind === 'Deposit' || kind === 'Settle') {
    const events = await tx.operation.findMany({
      where: {
        tenantId,
        subject,
        kind: { in: ['Collect', 'Deposit', 'Damage', 'Shortage', 'Issue', 'Return', 'Accounted'] },
      },
    });
    const sum = (k: string) => events.reduce((v, e) => v + (e.kind === k ? cents(e.amount) : 0), 0);
    const pending = sum('Collect') - sum('Deposit');
    if (kind === 'Deposit') {
      const value = amount(b.amount);
      check(cents(value) <= pending, 'Deposit exceeds cash held');
      const target = word(b.target);
      if (target !== 'cash')
        await tx.operation.findFirstOrThrow({ where: { tenantId, id: target, kind: 'Bank' } });
      return write(subject, target, value, 0, { ...profile, reason: word(b.reason) });
    }
    const open = events.reduce(
      (n, e) =>
        n +
        (e.kind === 'Issue'
          ? e.qty
          : ['Accounted', 'Return', 'Damage', 'Shortage'].includes(e.kind)
            ? -e.qty
            : 0),
      0,
    );
    check(
      !pending && !open && events.some((e) => e.kind === 'Issue'),
      'Account for all units and deposit outstanding collections first.',
    );
    const last = await tx.operation.findFirst({
      where: { tenantId, subject, kind: 'Settle' },
      orderBy: { stamp: 'desc' },
    });
    check(!last || events.some((e) => e.stamp > last.stamp), 'Already settled');
    return write(subject, 'Verified', sum('Deposit') / 100, 0, {
      ...profile,
      reason: word(b.reason),
      collected: sum('Collect') / 100,
      issued: sum('Issue') / 100,
      returned: sum('Return') / 100,
      discrepancy: (sum('Damage') + sum('Shortage')) / 100,
    });
  }
  const ref = word(b.orderId);
  await assigned(ref);
  const order = await tx.order.findFirstOrThrow({
    where: { tenantId, id: ref, status: { not: 'cancelled' } },
    include: { items: true },
  });
  const meta = { ...profile, code: order.code, shop: order.shop };
  if (kind === 'Collect') {
    const value = amount(b.amount);
    check(order.shopId, 'Customer account required');
    await funds.post(tx, u, order.shopId, {
      id,
      kind: 'payment',
      amount: value,
      keys: ['sync_' + order.code],
      memo: 'Supply collection · ' + latest.ref,
    });
    return write(subject, ref, value, 0, meta);
  }
  const count = qty(b.qty),
    itemId = word(b.itemId);
  const item = order.items.find((i) => i.id === itemId);
  check(item, 'Choose an invoice line');
  const past = await tx.operation.findMany({
    where: { tenantId, subject, ref, detail: { path: ['itemId'], equals: itemId } },
  });
  check(past.reduce((s, e) => s + e.qty, 0) + count <= item.qty, 'Quantity exceeds unaccounted goods');
  const detail = { ...meta, itemId, product: item.name, reason: word(b.reason), returnId: '' };
  if (kind !== 'Accounted') {
    const r = await returns.create(
      tenantId,
      { orderId: ref, cashRefund: 0, items: [{ itemId, qty: count }] },
      actor,
      tx,
    );
    detail.returnId = r.id;
    if (kind !== 'Return') {
      check(item.productId, 'Linked product required');
      await reference(tx, kind + ' · ' + detail.reason, order.code);
      await tx.$executeRaw`SELECT set_config('pos.return_loss','yes',true)`;
      await tx.product.update({
        where: { id: item.productId, tenantId },
        data: { stock: { decrement: count } },
      });
      await tx.stockLoss.create({
        data: {
          tenantId,
          id,
          productId: item.productId,
          productName: item.name,
          qty: count,
          unitCost: item.cost,
          lossValue: item.cost.mul(count),
          reason: kind,
          note: detail.reason,
          date: dbDate(isoDate()),
        },
      });
    }
  }
  return write(subject, ref, (cents(item.price) * count) / 100, count, detail);
}
