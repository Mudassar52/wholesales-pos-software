import {reference} from '../../common/context';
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
    if (exists) {
      if (
        exists.productName !== dto.productName ||
        exists.qty !== dto.qty ||
        +exists.date !== +new Date((dto as any).date)
      )
        throw new BadRequestException('Reverse the original movement first');
      return;
    }
    if (moveStock) {
      const qty = dto.qty;
      if (!Number.isSafeInteger(qty) || qty <= 0) throw new BadRequestException('Enter a whole quantity.');
      const product = await tx.product.findFirst({
        where: { tenantId: key.tenantId, name: dto.productName },
      });
      if (!product) throw new BadRequestException('Product not found.');
      const where = { tenantId: key.tenantId, id: product.id, purchase: product.purchase };
      const out = model === 'stockLoss';
      Object.assign(dto, {
        productId: product.id,
        unitCost: product.purchase,
        ...(out && { lossValue: product.purchase.mul(qty) }),
      });
      await reference(tx,out?('Loss · '+((dto as any).reason||'Stock loss')):'Stock return',key.id);
      const moved = await tx.product.updateMany({
        where: { ...where, ...(out && { stock: { gte: qty } }) },
        data: { stock: { increment: out ? -qty : qty } },
      });
      if (!moved.count) {
        throw new BadRequestException(out ? 'Insufficient stock or missing product.' : 'Product not found.');
      }
    }
    await table.create({ data: { ...dto, ...key } });
  });
}
