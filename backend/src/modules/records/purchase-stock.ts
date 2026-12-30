import {reference} from '../../common/context';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { account, check, cents } from './supplier-account';
import { isoDate, dayText } from '../../common/date';
import { PurchaseDto } from './dto';

/** Saves (or, with dto=null, deletes) a purchase and moves stock by the difference. */
export function savePurchase(
  prisma: PrismaService,
  key: { tenantId: string; id: string },
  dto: PurchaseDto | null,
  moveStock = true,
  existing?: import('@prisma/client').Prisma.TransactionClient,
) {
  const run=async(tx:import('@prisma/client').Prisma.TransactionClient)=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key.tenantId}))`;
    const old = await tx.purchase.findUnique({ where: { tenantId_id: key } });
    if(old && moveStock && await tx.operation.count({where:{tenantId:key.tenantId,kind:'Receive',id:key.id}}))throw new BadRequestException('Posted goods receipt is locked. Use a purchase return.');
    if (!dto && !old) return;
    if (old && !moveStock) return;
    check(key.id !== 'OLD', 'Invalid purchase identifier');
    const supplierId = dto?.supplierId ?? old!.supplierId;
    check(!old || old.supplierId === supplierId, 'Supplier cannot be changed');
    const a = await account(tx, key.tenantId, supplierId);
    if (dto && !dto.billNo?.trim() && !old && moveStock) {
      const [next] = await tx.$queryRaw<
        { n: number }[]
      >`SELECT COALESCE(MAX(substring("billNo" from 3)::bigint),0)::int+1 AS n FROM "Purchase" WHERE "tenantId"=${key.tenantId} AND "billNo" ~ '^P-[0-9]{1,8}$'`;
      dto.billNo = 'P-' + String(next.n).padStart(4, '0');
    }
    if (dto?.billNo?.trim()) {
      dto.billNo = dto.billNo.trim();
      check(
        !a.purchases.some(
          (p) => p.id !== key.id && p.billNo.trim().toLowerCase() === dto.billNo!.toLowerCase(),
        ),
        'Invoice number already used for this supplier',
      );
    }
    let advanceUsed = Number(old?.advanceUsed ?? 0);
    if (old) {
      check(
        !a.payments.some((p) => p.kind === 'return' && p.purchaseId === key.id),
        'Returned purchases are locked',
      );
      const applied =
        cents(old.totalAmount) - cents(old.paidAmount) - cents(advanceUsed) - a.due.get(key.id)!;
      check(!applied, 'Remove the linked payment before editing or deleting this invoice');
    }
    if (dto) {
      const date = new Date(dto.date);
      check(dayText(date) <= isoDate(), 'Purchase cannot be in the future');
      check(
        dto.totalAmount > 0 &&
          dto.paidAmount >= 0 &&
          dto.paidAmount <= dto.totalAmount &&
          cents(dto.paidAmount) / 100 === dto.paidAmount,
        'Check purchase and paid amounts',
      );
      let total = 0;
      for (const item of dto.items || []) {
        check(
          item &&
            item.productId &&
            Number.isSafeInteger(item.qty) &&
            item.qty > 0 &&
            Number.isFinite(item.costPrice) &&
            item.costPrice >= 0,
          'Check product, whole quantity and cost',
        );
        total += cents(item.qty * item.costPrice);
      }
      if (dto.items?.length)
        check(total === cents(dto.totalAmount), 'Invoice total does not match its lines');
      dto.totalAmount = cents(dto.totalAmount) / 100;
      if (!old && moveStock) {
        const eligible =
          a.payments
            .filter((p) => p.date <= date)
            .reduce((v, p) => v + (p.kind === 'advance' ? cents(p.amount) : cents(p.credit)), 0) -
          a.purchases.reduce((v, p) => v + cents(p.advanceUsed), 0);
        advanceUsed = Math.max(0, Math.min(eligible, cents(dto.totalAmount) - cents(dto.paidAmount))) / 100;
      }
      if (advanceUsed && old) check(+date === +old.date, 'Keep the date of an advance-funded purchase');
      check(
        cents(advanceUsed) + cents(dto.paidAmount) <= cents(dto.totalAmount),
        'Amount is below the applied advance',
      );
    }
    const delta = new Map<string, number>();
    const add = (items: unknown, sign: number) =>
      (Array.isArray(items) ? items : []).forEach((i: any) => {
        const id = String(i?.productId ?? '');
        delta.set(id, (delta.get(id) ?? 0) + sign * (Math.trunc(Number(i?.qty)) || 0));
      });
    add(old?.items, -1);
    add(dto ? (dto.items ?? []) : [], 1);

    await reference(tx,dto?'Purchase':'Purchase reversal',dto?.billNo||old?.billNo||key.id);
    for (const [productId, qty] of delta) {
      if (!qty || !moveStock) continue;
      const where = { id: productId, tenantId: key.tenantId };
      const moved = await tx.product.updateMany({
        where: { ...where, ...(qty < 0 && { stock: { gte: -qty } }) },
        data: { stock: { increment: qty } },
      });
      if (!moved.count) {
        throw new BadRequestException('Product is unavailable or stock would become negative.');
      }
    }
    // Keep the predecessor price connected when an older invoice is changed or removed.
    if (moveStock) {
      const previous = Array.isArray(old?.items) ? (old.items as any[]) : [];
      const items = dto?.items ?? [];
      if (dto) (dto as any).createdAt = old ? old.createdAt : new Date();
      for (const productId of delta.keys()) {
        const before = previous.filter((i) => String(i.productId) === productId);
        const after = items.filter((i) => String(i.productId) === productId);
        const product = await tx.product.findFirstOrThrow({
          where: { tenantId: key.tenantId, id: productId },
        });
        const next =
          old &&
          (await tx.purchase.findFirst({
            where: {
              tenantId: key.tenantId,
              id: { not: key.id },
              createdAt: { gt: old.createdAt ?? new Date(0) },
              items: { array_contains: [{ productId }] },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          }));
        const later = next ? (next.items as any[]).filter((i) => String(i.productId) === productId) : [];
        const prior = before.length
          ? (before[0].beforeCost ?? null)
          : later.length
            ? (later[0].beforeCost ?? null)
            : Number(product.purchase);
        for (const i of after) {
          i.productName = product.name;
          i.beforeCost = prior;
        }
        const cost = after.length ? cents(after.at(-1)!.costPrice) / 100 : prior;
        if (next) {
          // Respect a manual price change between purchases.
          if (
            !before.length ||
            (later[0]?.beforeCost != null && cents(later[0].beforeCost) === cents(before.at(-1).costPrice))
          ) {
            for (const line of later) line.beforeCost = cost;
            await tx.purchase.update({
              where: { tenantId_id: { tenantId: key.tenantId, id: next.id } },
              data: { items: next.items as any[] },
            });
          }
        } else if (
          cost != null &&
          (after.length || cents(product.purchase) === cents(before.at(-1).costPrice))
        ) {
          await tx.product.update({ where: { id: productId }, data: { purchase: cost } });
        }
      }
    }
    if (!dto) await tx.purchase.deleteMany({ where: key });
    else
      await tx.purchase.upsert({
        where: { tenantId_id: key },
        create: { ...(dto as any), advanceUsed, ...key },
        update: dto as any,
      });
  };
  return existing?run(existing):prisma.$transaction(run);
}
