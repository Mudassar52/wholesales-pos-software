import { reference } from '../../common/context';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { isoDate, dayText } from '../../common/date';
import { SupplierPaymentDto, SupplierDto } from './dto';
type Tx = Prisma.TransactionClient;
export const cents = (n: unknown) => Math.round(Number(n) * 100);
export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new BadRequestException(message);
}
type Key = { tenantId: string; id: string };
type Part = { id: string; value: number };
export function distribute(due: Map<string, number>, amount: number, id?: string) {
  const parts: Part[] = [];
  for (const [key, d] of id ? [[id, due.get(id) ?? 0] as const] : due) {
    if (!amount) break;
    if (d <= 0 || (id && key !== id)) continue;
    const value = Math.min(d, amount);
    parts.push({ id: key, value });
    due.set(key, d - value);
    amount -= value;
  }
  return parts;
}
export async function account(tx: Tx, tenantId: string, supplierId: string) {
  const where = { tenantId, supplierId };
  const supplier = await tx.supplier.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: supplierId } },
  });
  const purchases = await tx.purchase.findMany({
    where,
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  const payments = await tx.supplierPayment.findMany({
    where,
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  return { supplier, purchases, payments, ...balances(supplier, purchases, payments) };
}
async function paymentSnapshot(tx: Tx, tenantId: string, supplierId: string) {
  const where = { tenantId, supplierId };
  const supplier = await tx.supplier.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: supplierId } },
    select: { openingBalance: true, name: true },
  });
  const purchases = await tx.purchase.findMany({
    where,
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, date: true, billNo: true, totalAmount: true, paidAmount: true, advanceUsed: true },
  });
  const payments = await tx.supplierPayment.findMany({
    where,
    select: {
      date: true,
      amount: true,
      kind: true,
      purchaseId: true,
      line: true,
      qty: true,
      credit: true,
      splits: true,
    },
  });
  return { supplier, purchases, payments, ...balances(supplier, purchases, payments) };
}
export async function payableOptions(tx: Tx, tenantId: string, supplierId: string) {
  const { purchases, due } = await paymentSnapshot(tx, tenantId, supplierId);
  return { purchases, due: Object.fromEntries(due) };
}
function balances(
  supplier: Pick<Prisma.SupplierGetPayload<{}>, 'openingBalance'>,
  purchases: Pick<Prisma.PurchaseGetPayload<{}>, 'id' | 'totalAmount' | 'paidAmount' | 'advanceUsed'>[],
  payments: Pick<
    Prisma.SupplierPaymentGetPayload<{}>,
    'amount' | 'kind' | 'purchaseId' | 'line' | 'qty' | 'credit' | 'splits'
  >[],
) {
  const due = new Map<string, number>([['OLD', cents(supplier.openingBalance)]]);
  const returned = new Map<string, number>();
  let advance = 0,
    legacy = 0;
  for (const p of purchases) {
    due.set(p.id, cents(p.totalAmount) - cents(p.paidAmount) - cents(p.advanceUsed));
    advance -= cents(p.advanceUsed);
  }
  for (const p of payments) {
    const n = cents(p.amount);
    if (p.kind === 'opening') due.set('OLD', due.get('OLD')! + n);
    else if (p.kind === 'advance') advance += n;
    else if (p.kind === 'return') {
      const k = p.purchaseId + ':' + p.line;
      returned.set(k, (returned.get(k) || 0) + p.qty!);
      due.set(p.purchaseId!, (due.get(p.purchaseId!) || 0) - n + cents(p.credit));
      advance += cents(p.credit);
    } else {
      const parts = p.splits as unknown as Part[];
      if (!parts.length) legacy += n;
      for (const x of parts) due.set(x.id, (due.get(x.id) || 0) - x.value);
    }
  }
  const unused = legacy - distribute(due, legacy).reduce((n, x) => n + x.value, 0);
  const balance = [...due.values()].reduce((a, b) => a + b, 0) - unused;
  return { due, returned, advance, balance, unused };
}
export async function saveSupplier(db: PrismaService, key: Key, dto: SupplierDto | null) {
  return db.$transaction(async (tx) => {
    const { tenantId, id: supplierId } = key;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
    const old = await tx.supplier.findUnique({ where: { tenantId_id: key } });
    if (
      old &&
      (!dto || (dto.openingBalance != null && cents(dto.openingBalance) !== cents(old.openingBalance)))
    ) {
      const where = { tenantId, supplierId };
      check(
        !(await tx.operation.count({
          where: { tenantId, kind: 'PO', detail: { path: ['supplierId'], equals: supplierId } },
        })) &&
          !(await tx.purchase.count({ where })) &&
          !(await tx.supplierPayment.count({ where })),
        'Supplier history exists. Keep the supplier and use Add old balance for additional debt.',
      );
    }
    if (!dto) return tx.supplier.deleteMany({ where: key });
    check((dto.openingBalance ?? 0) >= 0, 'Enter a positive opening payable');
    return tx.supplier.upsert({ where: { tenantId_id: key }, create: { ...dto, ...key }, update: dto });
  });
}
export async function saveMovement(db: PrismaService, key: Key, dto: SupplierPaymentDto | null) {
  return db.$transaction(async (tx) => {
    const { tenantId } = key;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
    const old = await tx.supplierPayment.findUnique({ where: { tenantId_id: key } });
    if (!dto) {
      if (!old) return;
      check(old.kind === 'payment', 'Only cash payments can be removed here');
      const links = old.splits as unknown as Part[];
      const credits = await tx.supplierPayment.count({
        where: {
          tenantId,
          supplierId: old.supplierId,
          kind: 'return',
          credit: { gt: 0 },
          ...(links.length && { purchaseId: { in: links.map((x) => x.id) } }),
        },
      });
      check(!credits, 'Payment locked because a related return has generated supplier advance');
      return tx.supplierPayment.delete({ where: { tenantId_id: key } });
    }
    const { supplierId, kind = 'payment', purchaseId, line, qty } = dto;
    if (old) {
      if (
        old.supplierId === supplierId &&
        old.kind === kind &&
        old.purchaseId === (purchaseId || null) &&
        cents(old.amount) === cents(dto.amount) &&
        old.qty === (qty ?? null) &&
        old.line === (line ?? null)
      )
        return;
      throw new ConflictException('Transaction already posted');
    }
    const a = await paymentSnapshot(tx, tenantId, supplierId);
    const date = new Date(dto.date);
    check(dayText(date) <= isoDate(), 'Select today or an earlier date');
    let amount = cents(dto.amount),
      credit = 0;
    let splits: Part[] = [];
    check(amount > 0 && amount / 100 === dto.amount, 'Enter a positive amount with up to two decimals');
    if (kind === 'payment') {
      check(amount <= a.balance, 'Payment exceeds outstanding balance');
      const available = new Map(a.due);
      const laterOpening = a.payments
        .filter((p) => p.kind === 'opening' && p.date > date)
        .reduce((sum, p) => sum + cents(p.amount), 0);
      available.set('OLD', Math.max(0, available.get('OLD')! - laterOpening));
      for (const p of a.purchases) if (p.date > date) available.delete(p.id);
      splits = distribute(available, amount, purchaseId);
      check(
        splits.reduce((s, x) => s + x.value, 0) === amount,
        'Check the invoice date and outstanding amount',
      );
    } else if (kind === 'return') {
      const bill = purchaseId
        ? await tx.purchase.findFirst({ where: { tenantId, supplierId, id: purchaseId } })
        : null;
      check(
        bill && bill.date <= date && line != null && qty != null,
        'Select a valid purchase, date and quantity',
      );
      const item = (bill.items as any[])[line];
      const previous = a.returned.get(purchaseId + ':' + line) || 0;
      check(item && qty > 0 && previous + qty <= item.qty, 'Return exceeds purchased quantity');
      amount = cents(item.costPrice * (previous + qty)) - cents(item.costPrice * previous);
      check(amount > 0 && amount === cents(dto.amount), 'Return value changed. Reload the invoice.');
      credit = Math.max(0, amount - Math.max(0, a.due.get(bill.id)!));
      const receipt = await tx.operation.findFirst({ where: { id: bill.id, tenantId, kind: 'Receive' } });
      const warehouse = (receipt?.detail as any)?.warehouse || 'main';
      await tx.$executeRaw`SELECT set_config('pos.warehouse',${warehouse},true)`;
      await reference(tx, 'Purchase return', bill.billNo || bill.id);
      const move = await tx.product.updateMany({
        where: { tenantId, id: String(item.productId), stock: { gte: qty } },
        data: { stock: { decrement: qty } },
      });
      check(move.count === 1, 'Insufficient stock for this return');
    } else check(!purchaseId, 'Unexpected invoice reference');
    await tx.supplierPayment.create({
      data: {
        ...key,
        kind,
        supplierId,
        supplierName: a.supplier.name,
        amount: amount / 100,
        date,
        method: dto.method || 'Cash',
        note: dto.note || '',
        createdAt: new Date(),
        purchaseId,
        line,
        qty,
        credit: credit / 100,
        splits,
      },
    });
  });
}
