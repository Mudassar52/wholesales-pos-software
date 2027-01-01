import {
  BadRequestException,
  Controller,
  Get,
  Global,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Query,
  Logger,
  Header,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, Page } from '../../auth/guard';
import { AuthUser } from '../../auth/auth.service';
import { dbDate, isoDate } from '../../common/date';
export const retention = Math.min(365, Math.max(1, Math.floor(Number(process.env.GPS_RETENTION_DAYS) || 30)));
const day = 86400000;
const radius = Math.min(150, Math.max(5, Number(process.env.GPS_STOP_RADIUS_M) || 25));
const dwell = Math.max(30, Number(process.env.GPS_STOP_SECONDS) || 180) * 1000;
const start = (s: string) => new Date(+dbDate(s) - 18000000);
export const cutoff = () => new Date(+start(isoDate()) - (retention - 1) * day);
@Injectable()
export class Archive {
  constructor(private db: PrismaService) {}
  private timer: NodeJS.Timeout;
  onModuleInit() {
    const run = () => this.clean().catch(() => Logger.error('Tracking retention maintenance failed'));
    run();
    this.timer = setInterval(run, 60000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async clean() {
    const ttl = Math.max(
      Math.max(20000, Math.min(120000, Number(process.env.GPS_STALE_MS) || 45000)) * 2,
      Number(process.env.GPS_TTL_MS) || 180000,
    );
    await this.db
      .$executeRaw`UPDATE "TrackingSession" SET status='expired',"endedAt"="lastUpdateAt" WHERE status='active' AND "lastUpdateAt"<${new Date(Date.now() - ttl - 10000)}`;
    await this.db.trackingLocation.deleteMany({ where: { clientAt: { lt: cutoff() } } });
    await this.db.trackingSession.deleteMany({ where: { endedAt: { lt: cutoff() } } });
  }
  audit(u: AuthUser, action: string, details: string) {
    return this.db.audit.create({ data: { tenant: u.tenantId, actor: u.id, action, details } });
  }
  async begin(tenantId: string, salesmanId: string, id: string, at: number) {
    await this.db.$transaction(async (tx) => {
      await tx.trackingSession.updateMany({
        where: { tenantId, salesmanId, status: 'active' },
        data: { endedAt: new Date(), status: 'expired' },
      });
      await tx.trackingSession.create({ data: { tenantId, salesmanId, id, startedAt: new Date(at) } });
    });
  }
  async end(tenantId: string, salesmanId: string, id: string) {
    await this.db.trackingSession.updateMany({
      where: { id, tenantId, salesmanId, status: 'active' },
      data: { status: 'stopped', endedAt: new Date() },
    });
  }
  async append(tenantId: string, salesmanId: string, sessionId: string, rows: any[]) {
    await this.db.$transaction(async (tx) => {
      const changed = await tx.trackingSession.updateMany({
        where: { tenantId, salesmanId, id: sessionId, status: 'active' },
        data: { lastUpdateAt: new Date() },
      });
      if (!changed.count) throw Error('Session changed');
      await tx.trackingLocation.createMany({
        data: rows.map((r) => ({ ...r, tenantId, salesmanId, sessionId })),
        skipDuplicates: true,
      });
    });
  }
  async summaries(tenantId: string) {
    const rows = await this.db.trackingLocation.groupBy({
      by: ['salesmanId'],
      where: { tenantId, clientAt: { gte: start(isoDate()) } },
      _sum: { meters: true },
      _count: true,
    });
    const latest = await this.db.$queryRaw<any[]>`SELECT sample.* FROM "User" u CROSS JOIN LATERAL
 (SELECT "salesmanId",lat,lng,accuracy,"clientAt" FROM "TrackingLocation"
 WHERE "tenantId"=${tenantId} AND "salesmanId"=u.id AND "clientAt">=${cutoff()} ORDER BY "clientAt" DESC LIMIT 1) sample
 WHERE u."tenantId"=${tenantId} AND u.role='salesman' `;
    return {
      latest: new Map(latest.map((x) => [x.salesmanId, x])),
      distance: new Map(rows.map((x) => [x.salesmanId, x._count > 1 ? x._sum.meters : null])),
    };
  }
}
@Controller('tracking')
@Page('tracking')
class HistoryController {
  constructor(
    private db: PrismaService,
    private archive: Archive,
  ) {}
  @Get('history/:id')
  @Header('Cache-Control', 'private, no-store')
  async history(@CurrentUser() u: AuthUser, @Param('id') salesmanId: string, @Query() q: any) {
    const tenantId = u.tenantId;
    if (!(await this.db.user.findFirst({ where: { tenantId, id: salesmanId, role: 'salesman' } })))
      throw new NotFoundException();
    const from = q.from || q.date || isoDate(),
      to = q.to || from;
    const begin = start(from),
      end = new Date(+start(to) + day);
    if (begin < cutoff() || end <= begin || +end - +begin > 31 * day || to > isoDate())
      throw new BadRequestException('Choose up to 31 days within the retained period.');
    const page = Number(q.page || 1);
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw new BadRequestException('Invalid page');
    await this.archive.audit(u, 'Tracking history', salesmanId + ' ' + from + ' ' + to);
    const where = { tenantId, salesmanId, clientAt: { gte: begin, lt: end } };
    const orderBy: any = [{ clientAt: 'asc' }, { id: 'asc' }];
    const [points, summary, first, last, sessions] = await Promise.all([
      this.db.trackingLocation.findMany({ where, orderBy, skip: (page - 1) * 300, take: 300 }),
      this.db.trackingLocation.aggregate({ where, _sum: { meters: true }, _count: true }),
      this.db.trackingLocation.findFirst({ where, orderBy }),
      this.db.trackingLocation.findFirst({ where, orderBy: { clientAt: 'desc' } }),
      this.db.trackingSession.findMany({
        where: {
          tenantId,
          salesmanId,
          startedAt: { lt: end },
          OR: [{ endedAt: null }, { endedAt: { gte: begin } }],
        },
        orderBy: { startedAt: 'asc' },
      }),
    ]);
    const events: any[] = [];
    if (from === to) {
      const rows = await this.db.trackingLocation.findMany({
        where,
        orderBy,
        select: {
          clientAt: true,
          sessionId: true,
          segment: true,
          lat: true,
          lng: true,
          accuracy: true,
          shops: true,
        },
      });
      const names = new Map(
        (
          await this.db.shop.findMany({
            where: { tenantId, latitude: { not: null } },
            select: { id: true, name: true },
          })
        ).map((s) => [s.id, s.name]),
      );
      type Fix = (typeof rows)[number];
      let anchor: Fix | undefined, prev: Fix | undefined;
      const visits = new Map<string, Fix>();
      function add(label: string, a: Fix, b: Fix) {
        const seconds = Math.floor((+b.clientAt - +a.clientAt) / 1000);
        events.push({
          label,
          start: a.clientAt,
          end: b.clientAt,
          seconds,
          lat: a.lat,
          lng: a.lng,
          accuracy: a.accuracy,
        });
      }
      function closeStop() {
        if (prev && anchor && +prev.clientAt - +anchor.clientAt >= dwell) add('Possible stop', anchor, prev);
        anchor = undefined;
      }
      function leave(id: string) {
        if (prev) add('Estimated proximity · ' + (names.get(id) || 'Shop'), visits.get(id)!, prev);
        visits.delete(id);
      }
      for (const p of rows) {
        if (
          prev &&
          (prev.sessionId !== p.sessionId ||
            prev.segment !== p.segment ||
            +p.clientAt - +prev.clientAt > 60000)
        ) {
          closeStop();
          visits.forEach((_, id) => leave(id));
        }
        if (
          anchor &&
          (p.accuracy > radius ||
            111195 *
              Math.hypot(p.lat - anchor.lat, (p.lng - anchor.lng) * Math.cos((p.lat * Math.PI) / 180)) >
              radius)
        )
          closeStop();
        if (!anchor && p.accuracy <= radius) anchor = p;
        visits.forEach((_, id) => {
          if (!p.shops.includes(id)) leave(id);
        });
        p.shops.forEach((id) => {
          if (!visits.has(id)) visits.set(id, p);
        });
        prev = p;
      }
      closeStop();
      visits.forEach((_, id) => leave(id));
      events.sort((a, b) => +a.start - +b.start);
    }
    return {
      points,
      page,
      count: summary._count,
      meters: summary._count > 1 ? summary._sum.meters : null,
      first,
      last,
      sessions,
      events: events.slice((page - 1) * 300, page * 300),
      eventCount: events.length,
      retention,
    };
  }
}
@Global()
@Module({ providers: [Archive], exports: [Archive], controllers: [HistoryController] })
export class TrackingModule {}
