import {windowOf} from '../../common/window'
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
      throw new HttpException('Too many requests. Please retry later.', 429);
    }
    await this.prisma.booking.create({ data: dto });
    this.rt.platformChanged('Booking');
    return { success: true };
  }

  async list(page?:string) {
    if(page!==undefined){
     const items=await this.prisma.booking.findMany({orderBy:[{createdAt:'desc'},{id:'asc'}],...windowOf(page,10)})
     return {items,total:await this.prisma.booking.count()}
    }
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
