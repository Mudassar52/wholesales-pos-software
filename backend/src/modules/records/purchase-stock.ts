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
) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key.tenantId}))`;
    const old = await tx.purchase.findUnique({ where: { tenantId_id: key } });
    if (!dto && !old) return;
    if (old && !moveStock) return;
    check(key.id !== 'OLD', 'Invalid purchase identifier');
    const supplierId = dto?.supplierId ?? old!.supplierId;
    check(!old || old.supplierId === supplierId, 'Supplier cannot be changed');
    const a = await account(tx, key.tenantId, supplierId);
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
    // Preserve the unit cost before a new invoice so its removal can undo the price change.
    const previous = Array.isArray(old?.items) ? (old.items as any[]) : [];
    if (moveStock) {
      for (const item of previous) {
        if (item.beforeCost == null || dto?.items?.some((i) => i.productId === item.productId)) continue;
        const later = await tx.purchase.findFirst({
          where: {
            tenantId: key.tenantId,
            createdAt: { gt: old!.createdAt ?? new Date(0) },
            items: { array_contains: [{ productId: item.productId }] },
          },
        });
        if (!later)
          await tx.product.updateMany({
            where: {
              tenantId: key.tenantId,
              id: String(item.productId),
              purchase: cents(item.costPrice) / 100,
            },
            data: { purchase: item.beforeCost },
          });
      }
      for (const item of dto?.items || []) {
        const was = previous.find((i) => i.productId === item.productId);
        const product = await tx.product.findFirstOrThrow({
          where: { tenantId: key.tenantId, id: String(item.productId) },
        });
        item.productName = product.name;
        item.beforeCost = was ? (was.beforeCost ?? null) : Number(product.purchase);
      }
    } else if (old) return;
    // A new purchase also sets the latest cost price.
    if (dto && moveStock && (!old || a.purchases.at(-1)?.id === key.id)) {
      for (const i of (dto.items ?? []) as any[]) {
        const cost = Number(i?.costPrice);
        const later =
          old &&
          (await tx.purchase.findFirst({
            where: {
              tenantId: key.tenantId,
              createdAt: { gt: old.createdAt ?? new Date(0) },
              items: { array_contains: [{ productId: i.productId }] },
            },
          }));
        if (cost >= 0 && !later) {
          await tx.product.updateMany({
            where: { id: String(i.productId), tenantId: key.tenantId },
            data: { purchase: cost },
          });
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
  });
}
