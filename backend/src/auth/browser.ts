import { Logger, Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { mergeMap } from 'rxjs';
import { PrismaService } from '../common/prisma.service';
export const origins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
export const cookieToken = (v = '') => v.match(/(?:^|;\s*)pos_session=([^;]+)/)?.[1];
export function cookie(req: any, token?: string) {
  const secure =
    process.env.NODE_ENV === 'production' || process.env.COOKIE_CROSS_SITE === 'true' || req.secure;
  const options = {
    httpOnly: true,
    secure,
    sameSite: process.env.COOKIE_CROSS_SITE === 'true' ? 'none' : 'lax',
    path: '/',
  };
  req.res.setHeader('Cache-Control', 'no-store');
  if (!token) return req.res.clearCookie('pos_session', options);
  const exp = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp;
  req.res.cookie('pos_session', token, { ...options, expires: new Date(exp * 1000) });
}
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private db: PrismaService) {}
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest();
    if (!req.user || ['GET', 'OPTIONS', 'HEAD'].includes(req.method)) return next.handle();
    return next.handle().pipe(
      mergeMap(async (result) => {
        const u = req.user;
        const fields = Object.keys(req.body || {})
          .filter((k) => /^[a-zA-Z_]{1,40}$/.test(k))
          .join(', ');
        await this.db.audit
          .create({
            data: {
              tenant: u.tenantId || 'platform',
              actor: u.name + ' · ' + u.id,
              action: req.method + ' ' + req.path.slice(0, 220),
              details: [result?.id || result?._id, fields].filter(Boolean).join(' · '),
            },
          })
          .catch(() => new Logger('Audit').error('Could not record committed write ' + req.id));
        return result;
      }),
    );
  }
}
