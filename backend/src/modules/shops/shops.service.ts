import {windowOf} from '../../common/window'
import { ConflictException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeGateway } from '../../common/realtime';
import { ShopDto, ShopPatchDto } from './dto';

@Injectable()
export class ShopsService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view(s: any) {
    return { ...s, _id: s.id, tenantId: undefined };
  }

  async list(user: AuthUser, q?: string, status?: string,page?:string) {
    const where={
        tenantId: user.tenantId,
        ...(status && status !== 'all' && { status }),
        ...(q && {
          OR: ['name', 'owner', 'phone', 'city'].map((f) => ({ [f]: { contains: q, mode: 'insensitive' as const } })),
        }),
}
    const rows=await this.prisma.shop.findMany({where,orderBy:[{createdAt:'asc'},{id:'asc'}],...(page===undefined?{}:windowOf(page,12))})
    const items=rows.map(x=>this.view(x))
    if(page===undefined)return items
    const total=await this.prisma.shop.count({where})
    const statuses=await this.prisma.shop.groupBy({by:['status'],where:{tenantId:user.tenantId},_count:true})
    
    return {items,total,stats:{all:statuses.reduce((n,x)=>n+x._count,0),active:statuses.filter(x=>x.status.toLowerCase()==='active').reduce((n,x)=>n+x._count,0),blocked:statuses.find(x=>x.status==='blocked')?._count||0,}}

  }

  async create(user: AuthUser, dto: ShopDto) {
    const s = await this.prisma.shop.create({ data: { ...dto, tenantId: user.tenantId } });
    await this.rt.changed(user.tenantId, 'Shop');
    return this.view(s);
  }

  async update(user: AuthUser, id: string, dto: ShopPatchDto) {
    const s = await this.prisma.shop.update({ where: { id, tenantId: user.tenantId }, data: dto });
    await this.rt.changed(user.tenantId, 'Shop');
    return this.view(s);
  }

  async remove(user: AuthUser, id: string) {
    const tenantId = user.tenantId;
    await this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
      const where = { tenantId, shopId: id };
      if (await tx.customerFund.count({ where }) || await tx.order.count({ where }) ||
          await tx.udharEntry.count({ where }) || await tx.creditPolicy.count({ where })) {
        throw new ConflictException('This customer has linked records. Block the shop instead.');
      }
      await tx.shop.delete({ where: { id, tenantId } });
    });
    await this.rt.changed(user.tenantId, 'Shop', 'Udhar');
    return { success: true };
  }
}
