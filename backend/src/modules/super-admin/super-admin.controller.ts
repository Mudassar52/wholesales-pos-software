import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/guard';
import { AdminDto, AdminPatchDto, RenewDto, PaymentDto, PayDto, AnnouncementDto } from './dto';
import { SuperAdminService } from './super-admin.service';

@ApiTags('Super Admin') @ApiBearerAuth() @Roles('super-admin')
@Controller('super-admin')
export class SuperAdminController {
  constructor(private readonly service: SuperAdminService) {}

  @Get('admins')
  admins(@Query() q: { page?: string; limit?: string; status?: string; search?: string }) {
    return this.service.admins(q);
  }

  @Post('admins')
  create(@Body() body: AdminDto) {
    return this.service.create(body);
  }

  @Patch('admins/:id')
  update(@Param('id') id: string, @Body() body: AdminPatchDto) {
    return this.service.update(id, body);
  }

  @Delete('admins/:id')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }

  @Post('admins/:id/renew')
  renew(@Param('id') id: string, @Body() body: RenewDto) {
    return this.service.renew(id, body);
  }

  @Get('payments')
  payments(@Query() q: { page?: string; limit?: string; status?: string; search?: string }) {
    return this.service.payments(q);
  }

  @Post('payments')
  createPayment(@Body() dto: PaymentDto) {
    return this.service.createPayment(dto);
  }

  @Patch('payments/:id/pay')
  pay(@Param('id') ref: string, @Body() body: PayDto) {
    return this.service.pay(ref, body);
  }

  @Delete('payments/:id')
  deletePayment(@Param('id') ref: string) {
    return this.service.deletePayment(ref);
  }

  @Get('stats')
  stats() {
    return this.service.stats();
  }

  /** Creates this month's pending invoice for every active shop that has none. Safe to repeat. */
  @Post('billing-run') @HttpCode(200)
  billingRun() {
    return this.service.billingRun();
  }

  @Get('health')
  health() {
    return this.service.health();
  }

  @Post('announcements') @HttpCode(200)
  announce(@Body() body: AnnouncementDto) {
    return this.service.announce(body);
  }

  @Get('revenue')
  revenue() {
    return this.service.revenue();
  }
}
