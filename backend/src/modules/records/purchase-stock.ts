import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { PurchaseDto } from './dto';

/** Saves (or, with dto=null, deletes) a purchase and moves stock by the difference. */
export function savePurchase(prisma: PrismaService, key: { tenantId: string; id: string }, dto: PurchaseDto | null) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key.tenantId}))`;
    const old = await tx.purchase.findUnique({ where: { tenantId_id: key } });
    const delta = new Map<string, number>();
    const add = (items: unknown, sign: number) =>
      (Array.isArray(items) ? items : []).forEach((i: any) => {
        const id = String(i?.productId ?? '');
        delta.set(id, (delta.get(id) ?? 0) + sign * (Math.trunc(Number(i?.qty)) || 0));
      });
    add(old?.items, -1);
    add(dto ? dto.items ?? [] : [], 1);

    for (const [productId, qty] of delta) {
      if (!qty) continue;
      const where = { id: productId, tenantId: key.tenantId };
      const moved = await tx.product.updateMany({
        where: { ...where, ...(qty < 0 && { stock: { gte: -qty } }) },
        data: { stock: { increment: qty } },
      });
      if (!moved.count && qty < 0 && (await tx.product.findFirst({ where }))) {
        throw new BadRequestException('Is purchase ka maal bik chuka hai, is liye stock kam nahi ho sakta.');
      }
    }
    // A new purchase also sets the latest cost price.
    if (dto && !old) {
      for (const i of (dto.items ?? []) as any[]) {
        const cost = Number(i?.costPrice);
        if (cost > 0) {
          await tx.product.updateMany({
            where: { id: String(i.productId), tenantId: key.tenantId }, data: { purchase: cost },
          });
        }
      }
    }
    if (!dto) await tx.purchase.deleteMany({ where: key });
    else await tx.purchase.upsert({ where: { tenantId_id: key }, create: { ...(dto as any), ...key }, update: dto as any });
  });
}
