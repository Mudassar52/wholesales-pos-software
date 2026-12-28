import { HttpException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { CacheService } from '../../common/cache.service';
import { RealtimeGateway } from '../../common/realtime';
import { BookingDto, BookingStatusDto } from './dto';

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rt: RealtimeGateway,
    private readonly cache: CacheService,
  ) {}

  async create(dto: BookingDto, req: any) {
    if ((await this.cache.hit(`booking:${req.ip}`, 3600)) > 5) {
      throw new HttpException('Bohat zyada requests. Baad mein try karein.', 429);
    }
    await this.prisma.booking.create({ data: dto });
    this.rt.platformChanged('Booking');
    return { success: true };
  }

  list() {
    return this.prisma.booking.findMany({ orderBy: { createdAt: 'desc' } });
  }

  update(id: string, dto: BookingStatusDto) {
    return this.prisma.booking.update({ where: { id }, data: dto });
  }

  async remove(id: string) {
    await this.prisma.booking.delete({ where: { id } });
    return { success: true };
  }
}
