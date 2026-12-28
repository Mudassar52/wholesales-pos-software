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

@ApiTags('Auth') @ApiBearerAuth()
@Controller('auth')
class AuthController {
  constructor(private readonly auth: AuthService, private readonly prisma: PrismaService) {}

  @Public() @Post('login') @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: any) {
    return this.auth.login(dto.email, dto.password, req.ip);
  }

  @AllowLocked() @Get('profile')
  profile(@CurrentUser() user: AuthUser) {
    return this.auth.profile(user.id);
  }

  @Roles('admin', 'salesman', 'super-admin') @Patch('profile')
  async update(@CurrentUser() user: AuthUser, @Body() dto: ProfileDto) {
    const { password, email, ...rest } = dto;
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        ...rest,
        email: email?.toLowerCase(),
        ...(password && { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } }),
      },
    });
    return {
      success: true,
      user: await this.auth.profile(user.id),
      access_token: password ? this.auth.sign(updated) : undefined,
    };
  }

  @AllowLocked() @Post('logout') @HttpCode(200)
  async logout(@Req() req: any) {
    await this.auth.logout(req.session_.jti, req.session_.exp);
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
  providers: [AuthService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AuthService],
})
export class AuthModule {}
