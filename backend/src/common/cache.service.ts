import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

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
  private readonly building = new Map<string, Promise<unknown>>();

  /**
   * Per-tenant cache: bumping the version invalidates everything cached for that shop.
   * Requests arriving while a value is being built share that one build.
   */
  async remember<T>(tenantId: string, key: string, build: () => Promise<T>): Promise<T> {
    const version = (await this.get(`ver:${tenantId}`)) || '0';
    const full = `c:${tenantId}:${version}:${key}`;
    const cached = await this.get(full);
    if (cached) return JSON.parse(cached) as T;
    let pending = this.building.get(full) as Promise<T> | undefined;
    if (!pending) {
      pending = build()
        .then(async (value) => { await this.set(full, JSON.stringify(value), 30); return value; })
        .finally(() => this.building.delete(full));
      this.building.set(full, pending);
    }
    return pending;
  }

  async invalidate(tenantId: string): Promise<void> {
    await this.hit(`ver:${tenantId}`, 60 * 60 * 24 * 30);
  }
  async onModuleDestroy() {
    this.redis.disconnect();
  }
}

