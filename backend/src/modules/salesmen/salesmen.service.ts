import {windowOf} from '../../common/window'
import {dbDate,dayText} from '../../common/date';
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthUser, hashPassword } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeGateway } from '../../common/realtime';
import { SalesmanDto, SalesmanPatchDto } from './dto';

@Injectable()
export class SalesmanService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view({ passwordHash, tokenVersion, ...u }: any) {
    const { id, name, email, phone, cnic, joined, status, createdAt } = u;
    return { id, _id: id, name, email, phone, cnic, joined:dayText(joined), status, createdAt };
  }

  async list(user: AuthUser, q?: string, status?: string,page?:string) {
    const locked = ['Locked', 'blocked'];
    const where={
        tenantId: user.tenantId,
        role: 'salesman',
        ...(q && {
          OR: ['name', 'email', 'phone'].map((f) => ({ [f]: { contains: q, mode: 'insensitive' as const } })),
        }),
        ...(status && status !== 'all' && {
          status: { in: status.toLowerCase() === 'active' ? ['Active', 'active'] : locked },
        }),
}
    const rows=await this.prisma.user.findMany({where,orderBy:[{createdAt:'asc'},{id:'asc'}],...(page===undefined?{}:windowOf(page,12))})
    const items=rows.map(x=>this.view(x))
    if(page===undefined)return items
    const total=await this.prisma.user.count({where})
    const statuses=await this.prisma.user.groupBy({by:['status'],where:{tenantId:user.tenantId,role:'salesman'},_count:true})
    const sales=await this.prisma.order.aggregate({where:{tenantId:user.tenantId,salesmanId:{not:null},status:'completed'},_sum:{total:true}})
    return {items,total,stats:{all:statuses.reduce((n,x)=>n+x._count,0),active:statuses.filter(x=>x.status.toLowerCase()==='active').reduce((n,x)=>n+x._count,0),blocked:statuses.find(x=>x.status==='blocked')?._count||0,sales:Number(sales._sum.total||0)}}

  }

  async create(user: AuthUser, { password, email, ...dto }: SalesmanDto) {
    const u = await this.prisma.user.create({
      data: {
        ...dto, joined:dto.joined?dbDate(dto.joined):null,email: email.toLowerCase(), role: 'salesman', tenantId: user.tenantId,
        passwordHash: await hashPassword(password),
      },
    });
    await this.rt.changed(user.tenantId, 'Salesman');
    return this.view(u);
  }

  private async own(user: AuthUser, id: string) {
    const found = await this.prisma.user.findFirst({ where: { id, tenantId: user.tenantId, role: 'salesman' } });
    if (!found) throw new NotFoundException('Order taker not found.');
  }

  async update(user: AuthUser, id: string, dto: SalesmanPatchDto) {
    await this.own(user, id);
    const { password, email, ...rest } = dto;
    const u = await this.prisma.user.update({
      where: { id },
      data: {
        ...rest,joined:rest.joined===undefined?undefined:rest.joined?dbDate(rest.joined):null,
        email: email?.toLowerCase(),
        ...(password && { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } }),
      },
    });
    await this.rt.changed(user.tenantId, 'Salesman');
    return this.view(u);
  }

  async remove(user: AuthUser, id: string) {
    await this.own(user, id);
    await this.prisma.user.delete({ where: { id } });
    await this.rt.changed(user.tenantId, 'Salesman');
    return { success: true };
  }
}
