import { OrderQueryDto } from './query.dto';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Roles } from '../../auth/guard';
import { OrderDto, OrderPatchDto } from './dto';
import { OrdersService } from './orders.service';

@ApiTags('Orders') @ApiBearerAuth()
@Roles('admin', 'salesman')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: OrderQueryDto) { return this.orders.list(u, q); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() dto: OrderDto) { return this.orders.create(u, dto); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: OrderPatchDto) {
    return this.orders.update(u, id, dto);
  }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.orders.remove(u, id); }
}
