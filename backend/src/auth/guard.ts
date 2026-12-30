import {
  CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, createParamDecorator,
} from '@nestjs/common';
import {cookieToken} from './browser';
import { Reflector } from '@nestjs/core';
import { AuthService, AuthUser, Role } from './auth.service';

export const Public = () => SetMetadata('public', true);
/** Allowed roles. Routes without this decorator are shop-admin only. */
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
/** Enforces the Super Admin's page restriction on the API as well as in the UI. */
export const Page = (key: string) => SetMetadata('page', key);
export const AllowLocked = () => SetMetadata('allowLocked', true);
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext) {
    const meta = <T>(key: string) =>
      this.reflector.getAllAndOverride<T>(key, [ctx.getHandler(), ctx.getClass()]);
    if (meta('public')) return true;

    const req = ctx.switchToHttp().getRequest();
    const [scheme, token] = String(req.headers.authorization || '').split(' ');
    const session = await this.auth.authenticate(scheme === 'Bearer' ? token : cookieToken(req.headers.cookie));
    const user = session.user;
    req.user = user;
    req.session_ = session;

    if (user.locked && !meta('allowLocked')) throw new ForbiddenException('Account suspended or expired.');
    if (meta('allowLocked')) return true;
    const roles = meta<Role[]>('roles') ?? ['admin'];
    if (!roles.includes(user.role)) throw new ForbiddenException('Access denied.');
    const page = meta<string>('page');
    if (page && user.lockedPages.includes(page)) throw new ForbiddenException('This page is locked for your account.');
    return true;
  }
}
