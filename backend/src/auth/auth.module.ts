import { RealtimeGateway } from '../common/realtime';
import { Tracking } from '../common/tracking';
import { cookie } from './browser';
import { PasswordResetService } from './password-reset.service';
import { Body, Controller, Get, Global, HttpCode, Module, Patch, Post, Req } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma.service';
import { AuthService, AuthUser, hashPassword } from './auth.service';
import { AllowLocked, AuthGuard, CurrentUser, Public, Roles } from './guard';

export class LoginDto {
  @IsEmail() email: string;
  @IsString() @MaxLength(100) password: string;
}

export class ForgotDto {
  @IsEmail() email: string;
}
export class ResetDto extends ForgotDto {
  @IsString() @MaxLength(6) code: string;
  @IsString() @MinLength(6) @MaxLength(100) password: string;
}

export class ProfileDto {
  @IsOptional() @IsString() @MinLength(1) name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() language?: string;
  @IsOptional() @IsString() avatar?: string | null;
  @IsOptional() @IsString() @MinLength(6) password?: string;
}

@ApiTags('Auth')
@ApiBearerAuth()
@Controller('auth')
class AuthController {
  @Public()
  @Post('forgot-password')
  @HttpCode(200)
  forgot(@Body() dto: ForgotDto) {
    return this.resets.request(dto.email);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(200)
  reset(@Body() dto: ResetDto) {
    return this.resets.reset(dto.email, dto.code, dto.password);
  }

  constructor(
    private tracking: Tracking,
    private rt: RealtimeGateway,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    private readonly resets: PasswordResetService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: any) {
    const { user, access_token } = await this.auth.login(dto.email, dto.password, req.ip);
    cookie(req, access_token);
    return { user };
  }

  @AllowLocked()
  @Get('profile')
  profile(@CurrentUser() user: AuthUser) {
    return this.auth.profile(user.id);
  }

  @Roles('admin', 'salesman', 'super-admin')
  @Patch('profile')
  async update(@Req() req: any, @CurrentUser() user: AuthUser, @Body() dto: ProfileDto) {
    const { password, email, ...rest } = dto;
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        ...rest,
        email: email?.toLowerCase(),
        ...(password && { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } }),
      },
    });
    if (password) {
      if (user.role === 'salesman')
        await this.tracking.end(user, req.session_.jti, this.rt.server).catch(() => {});
      cookie(req, this.auth.sign(updated));
    }
    return {
      success: true,
      user: await this.auth.profile(user.id),
    };
  }

  @AllowLocked()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: any) {
    await this.auth.logout(req.session_.jti, req.session_.exp);
    cookie(req);
    const u = req.session_.user,
      jti = req.session_.jti;
    if (u.role === 'salesman') await this.tracking.end(u, jti, this.rt.server).catch(() => {});
    this.rt.server.in('login:' + jti).disconnectSockets(true);
    return { success: true };
  }
}

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: process.env.JWT_SECRET,
        signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as any },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, PasswordResetService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AuthService],
})
export class AuthModule {}
