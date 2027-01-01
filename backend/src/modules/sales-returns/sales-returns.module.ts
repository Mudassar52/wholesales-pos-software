import { Body, Controller, Delete, Get, Module, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Page } from '../../auth/guard';
import { CreateReturnDto } from './dto';
import { SalesReturnsService } from './sales-returns.service';

@ApiTags('Customer returns') @ApiBearerAuth() @Page('returns')
@Controller('sales-returns')
export class SalesReturnsController {
  constructor(private readonly service: SalesReturnsService) {}

  @Get() list(@CurrentUser() u: AuthUser,@Query('page') page?:string) { return this.service.list(u.tenantId,page); }
  @Get('returnable') returnable(@CurrentUser() u: AuthUser, @Query('order') order: string) {
    return this.service.returnable(u.tenantId, String(order ?? ''));
  }
  @Post() create(@CurrentUser() u: AuthUser, @Body() dto: CreateReturnDto) { return this.service.create(u.tenantId, dto,u.id); }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.service.remove(u.tenantId, id); }
}

@Module({ controllers: [SalesReturnsController], providers: [SalesReturnsService] })
export class SalesReturnsModule {}
