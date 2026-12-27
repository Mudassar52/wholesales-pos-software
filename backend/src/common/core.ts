import { Global, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import Redis from 'ioredis';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  }
  async onModuleInit() {
    await this.$connect();
    await this.$queryRaw`SELECT 1`;
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

/** Redis helper. A Redis outage only disables caching; requests keep working. */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly log = new Logger('Redis');
  private readonly redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: false,
  });

  constructor() {
    this.redis.on('error', (e) => this.log.warn(e.message));
  }

  async get(key: string): Promise<string | null> {
    try { return await this.redis.get(key); } catch { return null; }
  }
  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    try { await this.redis.set(key, value, 'EX', ttlSeconds); } catch { /* cache only */ }
  }
  async hit(key: string, ttlSeconds: number): Promise<number> {
    try {
      const n = await this.redis.incr(key);
      if (n === 1) await this.redis.expire(key, ttlSeconds);
      return n;
    } catch { return 0; }
  }
  async del(key: string): Promise<void> {
    try { await this.redis.del(key); } catch { /* cache only */ }
  }
  /** Per-tenant cache: bumping the version invalidates every cached report. */
  async remember<T>(tenantId: string, key: string, build: () => Promise<T>): Promise<T> {
    const version = (await this.get(`ver:${tenantId}`)) || '0';
    const full = `c:${tenantId}:${version}:${key}`;
    const cached = await this.get(full);
    if (cached) return JSON.parse(cached) as T;
    const value = await build();
    await this.set(full, JSON.stringify(value), 30);
    return value;
  }
  async invalidate(tenantId: string): Promise<void> {
    await this.hit(`ver:${tenantId}`, 60 * 60 * 24 * 30);
  }
  async onModuleDestroy() {
    this.redis.disconnect();
  }
}

/** Converts Prisma Decimals to plain numbers for JSON responses. */
export function plain<T = any>(value: unknown): T {
  if (value instanceof Prisma.Decimal) return value.toNumber() as T;
  if (value instanceof Date) return value as T;
  if (Array.isArray(value)) return value.map((v) => plain(v)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)])) as T;
  }
  return value as T;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const prettyDate = (d: Date) => `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
export const prettyTime = (d: Date) =>
  d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
export const monthLabel = (d = new Date()) => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

@Global()
@Module({ providers: [PrismaService, CacheService], exports: [PrismaService, CacheService] })
export class CoreModule {}
