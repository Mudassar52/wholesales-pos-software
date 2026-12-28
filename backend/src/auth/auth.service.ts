import { HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { CacheService } from '../common/cache.service';
import { PrismaService } from '../common/prisma.service';
import { isoDate } from '../common/date';

export type Role = 'super-admin' | 'admin' | 'salesman';
export interface AuthUser {
  id: string; tenantId: string; role: Role; name: string; email: string;
  locked: boolean; lockedPages: string[];
}

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 12);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly cache: CacheService,
  ) {}

  async login(email: string, password: string, ip: string) {
    const key = `login:${ip}:${email.toLowerCase()}`;
    if ((await this.cache.hit(key, 15 * 60)) > 10) {
      throw new HttpException('Bohat zyada koshishen. 15 minute baad dobara try karein.', 429);
    }
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new UnauthorizedException('Email ya password ghalat hai.');
    await this.cache.del(key);
    const access_token = this.sign(user);
    return { access_token, user: await this.profile(user.id) };
  }

  sign(user: Pick<User, 'id' | 'tokenVersion'>) {
    return this.jwt.sign({ sub: user.id, v: user.tokenVersion, jti: randomUUID() });
  }

  async authenticate(token?: string): Promise<{ user: AuthUser; jti: string; exp: number }> {
    if (!token) throw new UnauthorizedException();
    let payload: { sub: string; v: number; jti: string; exp: number };
    try { payload = this.jwt.verify(token); } catch { throw new UnauthorizedException('Session expire ho gaya.'); }
    if (await this.cache.get(`deny:${payload.jti}`)) throw new UnauthorizedException();
    const u = await this.prisma.user.findUnique({ where: { id: payload.sub }, include: { tenant: true } });
    if (!u || u.tokenVersion !== payload.v) throw new UnauthorizedException();
    return { user: this.toAuthUser(u), jti: payload.jti, exp: payload.exp };
  }

  async logout(jti: string, exp: number) {
    await this.cache.set(`deny:${jti}`, '1', Math.max(1, exp - Math.floor(Date.now() / 1000)));
  }

  private toAuthUser(u: User & { tenant: User | null }): AuthUser {
    const owner = u.role === 'salesman' ? u.tenant! : u;
    const expired = owner.role === 'admin' && !!owner.expiryDate && owner.expiryDate < isoDate();
    const isLocked = (s: string) => ['locked', 'blocked'].includes(s.toLowerCase());
    return {
      id: u.id,
      tenantId: owner.role === 'super-admin' ? '' : owner.id,
      role: u.role as Role,
      name: u.name,
      email: u.email,
      locked: expired || isLocked(u.status) || isLocked(owner.status),
      lockedPages: owner.lockedPages,
    };
  }

  async profile(id: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id }, include: { tenant: true } });
    const auth = this.toAuthUser(u);
    return {
      id: u.id, _id: u.id, name: u.name, email: u.email, role: u.role,
      status: auth.locked ? 'Locked' : u.status,
      shopId: auth.tenantId || undefined,
      phone: u.phone, address: u.address, city: u.city, language: u.language, avatar: u.avatar,
      plan: u.plan, expiryDate: u.expiryDate, lockedPages: auth.lockedPages,
    };
  }
}
