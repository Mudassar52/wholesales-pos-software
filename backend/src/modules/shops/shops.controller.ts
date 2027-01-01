import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Roles } from '../../auth/guard';
import { ShopDto, ShopPatchDto } from './dto';
import { ShopsService } from './shops.service';

@ApiTags('Shops') @ApiBearerAuth()
@Controller('shops')
export class ShopsController {
  constructor(private readonly service: ShopsService) {}

  @Roles('admin', 'salesman') @Get()
  list(@CurrentUser() user: AuthUser, @Query('search') q?: string, @Query('status') status?: string,@Query('page') page?:string) {
    return this.service.list(user, q, status,page);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: ShopDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ShopPatchDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
