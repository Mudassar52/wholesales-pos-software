import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser } from '../../auth/guard';
import { SalesmanDto, SalesmanPatchDto } from './dto';
import { SalesmanService } from './salesmen.service';

@ApiTags('Order takers') @ApiBearerAuth()
@Controller('salesman')
export class SalesmanController {
  constructor(private readonly service: SalesmanService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('search') q?: string, @Query('status') status?: string,@Query('page') page?:string) {
    return this.service.list(user, q, status,page);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: SalesmanDto) {
    return this.service.create(user, body);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SalesmanPatchDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
