import { Injectable } from '@nestjs/common';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeGateway } from '../../common/realtime';
import { CategoryDto } from './dto';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  async list(user: AuthUser) {
    const rows = await this.prisma.category.findMany({ where: { tenantId: user.tenantId } });
    return rows.map((r) => r.name);
  }

  async create(user: AuthUser, { name }: CategoryDto) {
    const key = { tenantId: user.tenantId, name };
    await this.prisma.category.upsert({ where: { tenantId_name: key }, create: key, update: {} });
    await this.rt.changed(user.tenantId, 'Sync');
    return { success: true };
  }

  async remove(user: AuthUser, name: string) {
    await this.prisma.category.deleteMany({ where: { tenantId: user.tenantId, name } });
    await this.rt.changed(user.tenantId, 'Sync');
    return { success: true };
  }
}
