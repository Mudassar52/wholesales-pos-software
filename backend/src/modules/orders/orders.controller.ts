import { IsUUID, IsNumber, Min, Max } from 'class-validator';
import { OrderQueryDto } from './query.dto';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Roles } from '../../auth/guard';
import { OrderDto, OrderPatchDto } from './dto';
import { OrdersService } from './orders.service';

class ReceiptDto {
  @IsUUID() id: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999.99) amount: number;
}

@ApiTags('Orders') @ApiBearerAuth()
@Roles('admin', 'salesman')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get('page') page(@CurrentUser() u:AuthUser,@Query() q:Record<string,string>){return this.orders.page(u,q)}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: OrderQueryDto) { return this.orders.list(u, q); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() dto: OrderDto) { return this.orders.create(u, dto); }
  @Roles('salesman')
  @Post(':id/collection')
  collect(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ReceiptDto) {
    return this.orders.collect(u, id, dto);
  }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: OrderPatchDto) {
    return this.orders.update(u, id, dto);
  }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.orders.remove(u, id); }
}
