import { Prisma } from '@prisma/client';
import { reference } from '../../common/context';
import { dbDate, isoDate } from '../../common/date';
import { check, cents } from '../records/supplier-account';
import { savePurchase } from '../records/purchase-stock';
import { PrismaService } from '../../common/prisma.service';
import { amount, qty, word } from './input';
type Tx = Prisma.TransactionClient;
export async function inventory(tx: Tx, db: PrismaService, t: string, actor: string, b: any) {
  const { kind, id } = b,
    productId = word(b.productId);
  const product = await tx.product.findFirstOrThrow({ where: { id: productId, tenantId: t } });
  const base = { tenantId: t, productId };
  const key = { tenantId: t, id };
  const move = (reason: string, warehouse: string, previous: number, delta: number) =>
    tx.stockMove.create({
      data: {
        ...base,
        name: product.name,
        actor,
        reason,
        warehouse,
        ref: id,
        previous,
        current: previous + delta,
      },
    });
  const available = async (warehouse: string) =>
    (await tx.lot.aggregate({ where: { ...base, warehouse }, _sum: { qty: true } }))._sum.qty || 0;
  const record = { ...key, actor, kind, subject: productId, ref: product.name };
  if (kind === 'Barcode') {
    const unit = word(b.unit),
      size = qty(b.size),
      code = word(b.code);
    check(/^[A-Za-z0-9.-]{3,40}$/.test(code), 'Use letters, digits, dots or dashes.');
    const original = b.originalCode ? word(b.originalCode) : '';
    const duplicate = await tx.barcode.findFirst({
      where: {
        tenantId: t,
        ...(original ? { NOT: { code: original } } : {}),
        OR: [
          { code: { equals: code, mode: 'insensitive' } },
          { productId, unit: { equals: unit, mode: 'insensitive' } },
        ],
      },
    });
    check(!duplicate, 'This barcode or packaging unit already exists. Edit the existing label.');
    if (original) {
      const changed = await tx.barcode.updateMany({
        where: { ...base, code: original },
        data: { unit, size, code },
      });
      check(changed.count === 1, 'The original label has changed. Refresh and try again.');
    } else await tx.barcode.create({ data: { ...base, unit, size, code } });
    return tx.operation.create({ data: { ...record, detail: { unit, code, size } } });
  }
  const count = qty(b.qty);
  if (kind === 'PO') {
    const supplier = await tx.supplier.findFirstOrThrow({ where: { tenantId: t, id: word(b.supplierId) } });
    check(!b.extra || (Array.isArray(b.extra) && b.extra.length <= 49), 'Use up to 50 purchase lines');
    const lines = [b, ...(b.extra || [])].map((x) => ({
      productId: word(x?.productId),
      qty: qty(x.qty),
      cost: amount(x.cost),
    }));
    const products = await tx.product.findMany({
      where: { tenantId: t, id: { in: lines.map((x) => x.productId) } },
    });
    check(products.length === lines.length, 'Use each available product only once');
    const items = lines.map((x) => ({ ...x, name: products.find((p) => p.id === x.productId)!.name }));
    return tx.operation.create({
      data: {
        ...record,
        qty: lines.reduce((v, x) => v + x.qty, 0),
        amount: lines.reduce((v, x) => v + cents(x.cost) * x.qty, 0) / 100,
        detail: { cost: lines[0].cost, supplier: supplier.name, supplierId: supplier.id, lines: items },
      },
    });
  }
  if (kind === 'Receive') {
    const po = await tx.operation.findFirstOrThrow({
      where: { tenantId: t, kind: 'PO', id: word(b.po), subject: productId },
    });
    const { cost, supplier, supplierId, lines } = po.detail as any;
    const ordered: any[] = lines || [{ productId, qty: po.qty, cost }];
    const got = await tx.operation.findMany({ where: { tenantId: t, kind: 'Receive', ref: po.id } });
    const inputs = b.received ?? [{ productId, qty: count }];
    check(
      Array.isArray(inputs) &&
        inputs.length &&
        inputs.length <= ordered.length &&
        new Set(inputs.map((x) => x?.productId)).size === inputs.length,
      'Choose distinct received items',
    );
    const items = inputs.map((x) => {
      const id = word(x?.productId),
        line = ordered.find((l) => l.productId === id),
        units = qty(x.qty);
      const past = got.reduce(
        (v, a) =>
          v +
          ((a.detail as any).items?.find((l: any) => l.productId === id)?.qty ??
            ((a.detail as any).items ? 0 : a.subject === id ? a.qty : 0)),
        0,
      );
      check(line && past + units <= line.qty, 'Quantity exceeds the open purchase order.');
      return { productId: id, qty: units, costPrice: line.cost };
    });
    const warehouse = b.warehouse ? word(b.warehouse) : 'main';
    if (warehouse !== 'main')
      await tx.operation.findFirstOrThrow({ where: { tenantId: t, kind: 'Warehouse', id: warehouse } });
    await tx.$executeRaw`SELECT set_config('pos.warehouse',${warehouse},true)`;
    const total = items.reduce((v, x) => v + cents(x.costPrice) * x.qty, 0) / 100;
    await savePurchase(
      db,
      key,
      {
        supplierId,
        supplierName: supplier,
        billNo: b.billNo ? word(b.billNo) : '',
        date: dbDate(isoDate()) as any,
        notes: 'PO ' + po.id,
        totalAmount: total,
        paidAmount: 0,
        items,
      },
      true,
      tx,
    );
    const invoice = await tx.purchase.findUniqueOrThrow({ where: { tenantId_id: key } });
    return tx.operation.create({
      data: {
        ...record,
        ref: po.id,
        amount: total,
        qty: items.reduce((v, x) => v + x.qty, 0),
        detail: { invoice: invoice.billNo, supplier, cost, items, warehouse },
      },
    });
  }
  const reason = word(b.reason);
  if (kind === 'Expired') {
    const warehouse = word(b.source),
      batch = word(b.batch);
    const lot = await tx.lot.findFirst({
      where: { ...base, warehouse, batch, expiry: { lt: dbDate(isoDate()) } },
    });
    check(lot && count <= lot.qty, 'Select an expired batch with enough stock.');
    await reference(tx, 'Expired · ' + batch + ' · ' + reason, id);
    await tx.$executeRaw`SELECT set_config('pos.dispose_wh',${warehouse},true),set_config('pos.dispose_batch',${batch},true)`;
    await tx.product.update({ where: { id: productId }, data: { stock: { decrement: count } } });
    const value = (cents(product.purchase) * count) / 100;
    if (value)
      await tx.journal.create({
        data: {
          ...key,
          actor,
          date: dbDate(isoDate()),
          amount: value,
          dr: 'losses',
          cr: 'inventory',
          memo: 'Expired · ' + product.name + ' · ' + batch + ' · ' + reason,
        },
      });
    return tx.operation.create({
      data: { ...record, qty: count, amount: value, detail: { warehouse, batch, reason } },
    });
  }
  if (kind === 'Adjustment') {
    check(['Increase', 'Decrease'].includes(b.direction), 'Choose direction');
    const delta = b.direction === 'Increase' ? count : -count;
    if (delta < 0) check((await available('main')) >= count, 'Insufficient main warehouse stock');
    await reference(tx, 'Adjustment · ' + reason, id);
    const changed = await tx.product.updateMany({
      where: { tenantId: t, id: productId, stock: { gte: Math.max(0, -delta) } },
      data: { stock: { increment: delta } },
    });
    check(changed.count, 'Insufficient stock');
    const value = (cents(product.purchase) * count) / 100;
    if (value)
      await tx.journal.create({
        data: {
          ...key,
          actor,
          date: dbDate(isoDate()),
          amount: value,
          dr: delta > 0 ? 'inventory' : 'losses',
          cr: delta > 0 ? 'equity' : 'inventory',
          memo: product.name + ' · ' + reason,
        },
      });
    return tx.operation.create({ data: { ...record, qty: delta, amount: value, detail: { reason } } });
  }
  const source = word(b.source),
    target = kind === 'Batch' ? source : word(b.target);
  const batch = b.batch ? word(b.batch) : '';
  const from = { ...base, warehouse: source, batch };
  const lot = await tx.lot.findUniqueOrThrow({ where: { tenantId_productId_warehouse_batch: from } });
  check(count <= lot.qty, 'Insufficient stock in this batch');
  const before = await available(source);
  const newBatch = kind === 'Batch' ? word(b.newBatch) : batch;
  const expiry = kind === 'Batch' ? dbDate(b.expiry) : lot.expiry;
  const warn = kind === 'Batch' ? qty(b.warn) : lot.warn;
  check(kind === 'Batch' ? !batch : target !== source, 'Choose another warehouse or unbatched units');
  if (target !== 'main')
    await tx.operation.findFirstOrThrow({ where: { tenantId: t, kind: 'Warehouse', id: target } });
  const to = { ...base, warehouse: target, batch: newBatch };
  const found = await tx.lot.findFirst({ where: { ...base, batch: newBatch } });
  if (found)
    check(
      String(found.expiry) === String(expiry) && warn === found.warn,
      'Batch expiry and warning must match existing records',
    );
  const dest = await available(target);
  await tx.lot.update({
    where: { tenantId_productId_warehouse_batch: from },
    data: { qty: { decrement: count } },
  });
  await tx.lot.upsert({
    where: { tenantId_productId_warehouse_batch: to },
    create: { ...to, qty: count, expiry, warn },
    update: { qty: { increment: count } },
  });
  if (source !== target) {
    await move('Transfer out · ' + reason, source, before, -count);
    await move('Transfer in · ' + reason, target, dest, count);
  }
  return tx.operation.create({
    data: {
      ...record,
      qty: count,
      detail: { source, target, batch: newBatch, expiry: expiry?.toISOString() || '', warn, reason },
    },
  });
}
