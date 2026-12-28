import type { NextFunction, Request, Response } from 'express';
import { CacheService } from './cache.service';

/** Per-IP request ceiling shared by all server instances through Redis. */
export function rateLimit(cache: CacheService, perMinute: number) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const window = Math.floor(Date.now() / 60000);
    if ((await cache.hit(`rl:${req.ip}:${window}`, 60)) <= perMinute) return next();
    res.status(429).json({ statusCode: 429, message: 'Bohat zyada requests. Thori der baad try karein.' });
  };
}
