import { BadRequestException, HttpException, Injectable, Logger } from '@nestjs/common';
import { createHash, randomInt } from 'crypto';
import { CacheService } from '../common/cache.service';
import { sendMail } from '../common/mail';
import { PrismaService } from '../common/prisma.service';
import { hashPassword } from './auth.service';

const TTL = 15 * 60;
const digest = (code: string) => createHash('sha256').update(code).digest('hex');

@Injectable()
export class PasswordResetService {
  private readonly log = new Logger('PasswordReset');

  constructor(private readonly prisma: PrismaService, private readonly cache: CacheService) {}

  private async limit(key: string, max: number) {
    if ((await this.cache.hit(key, TTL)) > max) {
      throw new HttpException('Too many attempts. Try again in 15 minutes.', 429);
    }
  }

  /** Answers the same whether or not the account exists, so emails cannot be probed. */
  async request(email: string) {
    const address = email.toLowerCase();
    await this.limit(`reset-req:${address}`, 3);
    const configured = !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM);
    const user = configured ? await this.prisma.user.findUnique({ where: { email: address } }) : null;
    if (!configured) await sendMail(address, '', ''); // throws the "not set up" message
    if (user) {
      const code = String(randomInt(100000, 1000000));
      await this.cache.set(`reset:${address}`, digest(code), TTL);
      await this.cache.del(`reset-try:${address}`);
      // Not awaited: the response time must not reveal whether the account exists.
      sendMail(address, 'Password reset code', `Your code is ${code}. It expires in 15 minutes.`)
        .catch((e) => this.log.error(e.message));
    }
    return { success: true };
  }

  async reset(email: string, code: string, password: string) {
    const address = email.toLowerCase();
    await this.limit(`reset-try:${address}`, 5);
    if ((await this.cache.get(`reset:${address}`)) !== digest(code)) {
      throw new BadRequestException('Incorrect or expired code.');
    }
    await this.cache.del(`reset:${address}`);
    await this.prisma.user.update({
      where: { email: address },
      data: { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } },
    });
    return { success: true };
  }
}
