import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';

/**
 * Saves a customer return (stock comes back) or a loss (stock goes out) together with the
 * stock change, in one transaction. Costed returns are reversed separately on deletion.
 */
export function saveStockMovement(
  prisma: PrismaService,
  model: 'stockReturn' | 'stockLoss',
  key: { tenantId: string; id: string },
  dto: { productName: string; qty: number },
  moveStock: boolean,
) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key.tenantId}))`;
    const table = tx[model] as any;
    const exists = await table.findUnique({ where: { tenantId_id: key } });
    if (
      exists &&
      model === 'stockReturn' &&
      (exists.productName !== dto.productName || exists.qty !== dto.qty)
    )
      throw new BadRequestException('Reverse the original return first');
    if (!exists && moveStock) {
      const qty = Math.trunc(dto.qty);
      if (qty <= 0) throw new BadRequestException('Quantity must be at least one.');
      const where = { tenantId: key.tenantId, name: dto.productName };
      const out = model === 'stockLoss';
      if (!out) {
        const product = await tx.product.findFirst({ where });
        if (!product) throw new BadRequestException('Product not found.');
        Object.assign(dto, { unitCost: product.purchase });
      }
      const moved = await tx.product.updateMany({
        where: { ...where, ...(out && { stock: { gte: qty } }) },
        data: { stock: { increment: out ? -qty : qty } },
      });
      if (!moved.count) {
        throw new BadRequestException(out ? 'Insufficient stock or missing product.' : 'Product not found.');
      }
    }
    await table.upsert({ where: { tenantId_id: key }, create: { ...dto, ...key }, update: dto });
  });
}
