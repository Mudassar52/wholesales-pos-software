import { ConflictException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { plain } from '../../common/serialize';
import { RealtimeGateway } from '../../common/realtime';
import { ProductDto, ProductPatchDto } from './dto';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view(p: any, user?: AuthUser) {
    const out = plain({ ...p, _id: p.id, tenantId: undefined });
    if (user?.role === 'salesman') delete out.purchase;
    return out;
  }

  async list(user: AuthUser, search?: string, filter?: string, sort?: string) {
    const orders: Record<string, any> = {
      'price-h': { selling: 'desc' }, 'price-l': { selling: 'asc' }, 'stock-l': { stock: 'asc' },
    };
    let rows = await this.prisma.product.findMany({
      where: {
        tenantId: user.tenantId,
        ...(search && { name: { contains: search, mode: 'insensitive' } }),
      },
      orderBy: orders[sort ?? ''] ?? { name: 'asc' },
    });
    if (filter === 'out') rows = rows.filter((p) => p.stock === 0);
    if (filter === 'low') rows = rows.filter((p) => p.stock > 0 && p.stock <= p.threshold);
    if (filter === 'in-stock' || filter === 'instock') rows = rows.filter((p) => p.stock > p.threshold);
    return rows.map((p) => this.view(p, user));
  }

  private async assertName(tenantId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.product.findFirst({
      where: { tenantId, name: { equals: name, mode: 'insensitive' }, NOT: { id: exceptId ?? '' } },
    });
    if (clash) throw new ConflictException('A product with this name already exists.');
  }

  async create(user: AuthUser, dto: ProductDto) {
    await this.assertName(user.tenantId, dto.name);
    const p = await this.prisma.product.create({ data: { ...dto, tenantId: user.tenantId } });
    await this.rt.changed(user.tenantId, 'Product');
    await this.rt.stockChanged(user.tenantId, [p.id]);
    return this.view(p);
  }

  async update(user: AuthUser, id: string, dto: ProductPatchDto) {
    if (dto.name) await this.assertName(user.tenantId, dto.name, id);
    const {expectedStock,...data}=dto;
    const where = {id,tenantId:user.tenantId};
    const p = await this.prisma.$transaction(async tx=>{
      if (expectedStock == null) return tx.product.update({where,data});
      const moved = await tx.product.updateMany({where:{...where,stock:expectedStock},data});
      if (!moved.count) throw new ConflictException('Stock changed since this form opened. Reopen the product and review its current stock.');
      return tx.product.findFirstOrThrow({where});
    });
    await this.rt.changed(user.tenantId, 'Product');
    await this.rt.stockChanged(user.tenantId, [p.id]);
    return this.view(p);
  }

  async remove(user: AuthUser, id: string) {
    const { tenantId } = user;
    await this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
      const product = await tx.product.findFirstOrThrow({ where: { id, tenantId } });
      if (await tx.orderItem.findFirst({where:{productId:id,order:{tenantId}}}) ||
          await tx.purchase.findFirst({where:{tenantId,items:{array_contains:[{productId:id}]}}}) ||
          await tx.stockLoss.findFirst({where:{tenantId,productId:id}}) ||
          await tx.stockReturn.findFirst({where:{tenantId,OR:[{productId:id},{productId:null,productName:product.name,unitCost:{not:null}}]}})) {
        throw new ConflictException('Product has linked invoices or stock movements. Keep it for returns and corrections.');
      }
      await tx.product.delete({where:{id,tenantId}});
    });
    await this.rt.changed(user.tenantId, 'Product');
    return { success: true };
  }
}
