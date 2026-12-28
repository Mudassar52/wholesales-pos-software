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
    if (clash) throw new ConflictException('Is naam ka product pehle se maujood hai.');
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
    const p = await this.prisma.product.update({ where: { id, tenantId: user.tenantId }, data: dto });
    await this.rt.changed(user.tenantId, 'Product');
    await this.rt.stockChanged(user.tenantId, [p.id]);
    return this.view(p);
  }

  async remove(user: AuthUser, id: string) {
    await this.prisma.product.delete({ where: { id, tenantId: user.tenantId } });
    await this.rt.changed(user.tenantId, 'Product');
    return { success: true };
  }
}
