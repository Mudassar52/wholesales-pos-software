import { Archive, retention } from '../modules/tracking/tracking.module';
import { Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { PrismaService } from './prisma.service';
import { AuthUser } from '../auth/auth.service';
import { Socket, Server } from 'socket.io';

export const stale = Math.min(120000, Math.max(20000, Number(process.env.GPS_STALE_MS) || 45000));
const ttl = Math.max(stale * 2, Number(process.env.GPS_TTL_MS) || 180000);
export type Point = {
  lat: number;
  lng: number;
  accuracy: number;
  time: number;
  speed: number | null;
  heading: number | null;
};
type Session = {
  id: string;
  started: number;
  sid: string;
  owner: string;
  stream: string;
  distance: number;
  point?: Point;
  inside: string[];
  at: number;
  segment: number;
};
export function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  return (
    12742000 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((a.lat - b.lat) * r) / 2) ** 2 +
            Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((a.lng - b.lng) * r) / 2) ** 2,
        ),
      ),
    )
  );
}
export function validate(p: any, limit = 50, age = 20000): Point {
  if (
    !p ||
    ![p.lat, p.lng, p.accuracy, p.time].every(Number.isFinite) ||
    Math.abs(p.lat) > 90 ||
    Math.abs(p.lng) > 180 ||
    p.accuracy <= 0 ||
    p.accuracy > limit ||
    Date.now() - p.time > age ||
    p.time > Date.now() + 5000
  )
    throw Error('Fresh, accurate GPS required');
  const speed = Number.isFinite(p.speed) && p.speed >= 0 && p.speed < 70 ? p.speed : null;
  return {
    lat: p.lat,
    lng: p.lng,
    time: Math.floor(p.time),
    accuracy: p.accuracy,
    speed,
    heading: speed > 1 && Number.isFinite(p.heading) && p.heading >= 0 && p.heading < 360 ? p.heading : null,
  };
}
export function fence(distance: number, radius: number, accuracy: number, inside: boolean) {
  return inside ? distance <= radius + accuracy : distance + accuracy <= radius;
}
function visible(s: Session) {
  const { owner, stream, ...data } = s;
  return data;
}
@Injectable()
export class Tracking {
  private redis = new Redis(process.env.GPS_REDIS_URL || process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    commandTimeout: 3000,
  });
  constructor(
    private db: PrismaService,
    private archive: Archive,
  ) {
    this.redis.on('error', () => {});
  }
  onModuleDestroy() {
    this.redis.disconnect();
  }
  key(tenant: string, id: string) {
    return 'live:' + tenant + ':' + id;
  }
  async end(u: AuthUser, jti: string, server?: Server, sid?: string) {
    const key = this.key(u.tenantId, u.id);
    const ended = await this.redis.eval(
      "local v=redis.call('get',KEYS[1]); if not v then return 0 end; local s=cjson.decode(v); if s.owner==ARGV[1] and (ARGV[2]=='' or s.sid==ARGV[2]) then redis.call('del',KEYS[1]);return s.sid end; return 0",
      1,
      key,
      jti,
      sid || '',
    );
    if (typeof ended === 'string') await this.archive.end(u.tenantId, u.id, ended);
    if (ended) server?.to('fleet:' + u.tenantId).emit('gps:change', { id: u.id, stopped: true });
  }
  async request(socket: Socket, server: Server, u: AuthUser, jti: string, b: any) {
    const { tenantId: t, id } = u,
      key = this.key(t, id),
      room = 'fleet:' + t;
    const origin = socket.handshake.headers.origin;
    if (
      process.env.NODE_ENV === 'production' &&
      ((origin && !origin.startsWith('https://')) ||
        !(socket.handshake.secure || socket.handshake.headers['x-forwarded-proto'] === 'https'))
    )
      throw Error('HTTPS required');
    const rate = 'gpsRate:' + id + ':' + Math.floor(Date.now() / 10000);
    const count = await this.redis.incr(rate);
    if (count === 1) await this.redis.expire(rate, 15);
    if (count > 30 && b?.op !== 'stop') throw Error('Too many requests');
    if (!t || u.locked) throw Error('Forbidden');
    if (u.role === 'salesman' && b?.op === 'stop') {
      await this.end(u, jti, server, b.sid);
      return {};
    }
    if (u.lockedPages.includes('tracking')) throw Error('Forbidden');
    if (u.role === 'admin' && b?.op === 'list') {
      if (!socket.rooms.has(room)) await this.archive.audit(u, 'Live tracking opened', id);
      await socket.join(room);
      const summary = await this.archive.summaries(t);
      const staff = await this.db.user.findMany({
        where: { tenantId: t, role: 'salesman' },
        select: { id: true, name: true, phone: true, avatar: true },
      });
      const keys = staff.map((x) => this.key(t, x.id));
      const rows = keys.length ? await this.redis.mget(...keys, ...keys.map((k) => 'online:' + k)) : [];
      return {
        stale,
        ttl,
        staff: staff.map((x, i) => ({
          ...x,
          today: summary.distance.get(x.id) ?? null,
          latest: summary.latest.get(x.id),
          online: !!rows[i + keys.length],
          live: rows[i] ? visible(JSON.parse(rows[i]!)) : null,
        })),
      };
    }
    if (u.role !== 'salesman') throw Error('Forbidden');
    await this.redis.set('online:' + key, '1', 'EX', 35);
    if (b?.op === 'ping') return { retention };

    const raw = await this.redis.get(key);
    let s: Session = raw ? JSON.parse(raw) : null;
    if (b?.op === 'resume' && (!s || s.owner !== jti)) return { live: null, stale, ttl, retention };
    const freshSession = !s;
    const records: any[] = [];
    if (b?.op === 'start' && !s)
      s = {
        id,
        owner: jti,
        sid: randomUUID(),
        started: Date.now(),
        at: Date.now(),
        distance: 0,
        inside: [],
        stream: socket.id,
        segment: 0,
      };
    if (!s || s.owner !== jti) throw Error('No matching session. Check other devices or wait for expiry.');
    if (b.op === 'resume' || b.op === 'start') {
      if (s.stream !== socket.id) {
        s.stream = socket.id;
        s.segment++;
        s.inside = [];
      }
    } else {
      if (s.stream !== socket.id || s.sid !== b.sid) throw Error('Session changed');
      if (b.op === 'save') {
        if (u.lockedPages.includes('shops') || typeof b.shop !== 'string') throw Error('Forbidden');
        const p = validate(b.point, 25);
        if (
          !s.point ||
          Date.now() - s.point.time > 20000 ||
          s.point.accuracy > 25 ||
          meters(s.point, p) > 25 ||
          (p.speed ?? 0) > 2
        )
          throw Error('Stand at the shop and wait for a fresh fix');
        await this.db.$transaction(async (tx) => {
          const r = await tx.shop.updateMany({
            where: { id: b.shop, tenantId: t, status: 'active', latitude: null },
            data: {
              latitude: p.lat,
              longitude: p.lng,
              locationAccuracy: p.accuracy,
              locationSavedAt: new Date(),
              locationSource: 'browser GPS',
              locationStatus: 'saved',
            },
          });
          if (!r.count) throw Error('Customer Location Already Saved or unavailable');
          await tx.audit.create({
            data: { tenant: t, actor: u.name + ' · ' + id, action: 'Shop location saved', details: b.shop },
          });
        });
        server.to('tenant:' + t).emit('data-changed', { tags: ['Shop'] });
        return { saved: true };
      }
      if (!['point', 'batch'].includes(b.op)) throw Error('Invalid request');
      const fixes = b.op === 'batch' ? b.points : [b.point];
      if (!Array.isArray(fixes) || !fixes.length || fixes.length > 24) throw Error('Invalid batch');
      const shopList = await this.db.shop.findMany({
        where: { tenantId: t, latitude: { not: null } },
        select: { id: true, latitude: true, longitude: true, radius: true },
      });
      for (const fix of fixes) {
        const p = validate(fix, 50, b.op === 'batch' ? Math.min(ttl, 180000) : 20000),
          old = s.point;
        if (p.time < s.started - 15000) throw Error('Outside session');
        if (b.op === 'batch' && old && p.time <= old.time) continue;
        const before = s.distance;
        if (old) {
          const dt = p.time - old.time,
            d = meters(p, old);
          if (dt < 900 || d > dt * 0.06 + old.accuracy + p.accuracy) throw Error('Unreliable GPS change');
          if (dt > stale) {
            s.segment++;
            s.inside = [];
          } else if (d > Math.max(4, (old.accuracy + p.accuracy) * 0.6)) s.distance += d;
        }
        const shops = shopList.filter((x) => Math.abs(x.latitude! - p.lat) < 0.021);
        s.inside = shops
          .filter((x) =>
            fence(
              meters(p, { lat: x.latitude!, lng: x.longitude! }),
              x.radius,
              p.accuracy,
              s.inside.includes(x.id),
            ),
          )
          .map((x) => x.id);
        const { time, ...rest } = p;
        records.push({
          ...rest,
          clientAt: new Date(time),
          segment: s.segment,
          meters: s.distance - before,
          shops: [...s.inside],
        });
        s.point = p;
      }
      if (!records.length) return { live: visible(s), stale, ttl, retention };
      s.at = Date.now();
    }
    const remaining = records.length ? ttl : ttl - (Date.now() - s.at);
    if (
      remaining <= 0 ||
      !(await this.redis.eval(
        "if (redis.call('get',KEYS[1]) or '')~=ARGV[1] then return 0 end; redis.call('psetex',KEYS[1],ARGV[3],ARGV[2]); return 1",
        1,
        key,
        raw || '',
        JSON.stringify(s),
        remaining,
      ))
    )
      throw Error('Session changed');
    try {
      if (freshSession) await this.archive.begin(t, id, s.sid, s.started);
      if (records.length) await this.archive.append(t, id, s.sid, records);
    } catch (e) {
      await this.end(u, jti, server, s.sid).catch(() => {});
      throw Error('GPS history unavailable. Restart tracking.');
    }
    const live = visible(s);
    server.to(room).emit('gps:change', { id, live, fresh: !!records.length });
    return { live, stale, ttl, retention };
  }
}
