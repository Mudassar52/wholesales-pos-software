import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Public, Roles } from '../../auth/guard';
import { SettingsService } from './settings.service';

@ApiTags('Settings') @ApiBearerAuth()
@Controller()
export class SettingsController {
  constructor(private readonly service: SettingsService) {}

  @Roles('admin', 'salesman') @Get('business-settings')
  get(@CurrentUser() u: AuthUser) {
    return this.service.get(u);
  }

  @Post('business-settings') @HttpCode(200)
  save(@CurrentUser() u: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.save(u, body);
  }

  @Roles('admin', 'salesman') @Get('announcement')
  announcement() {
    return this.service.announcement();
  }

  @Public() @Get('platform-settings')
  platform() {
    return this.service.platform();
  }

  @Roles('super-admin') @Post('platform-settings') @HttpCode(200)
  savePlatform(@Body() body: Record<string, unknown>) {
    return this.service.savePlatform(body);
  }
}
