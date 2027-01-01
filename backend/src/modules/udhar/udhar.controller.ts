import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser,Page } from '../../auth/guard';
import { UdharDto, UdharPatchDto } from './dto';
import { UdharService } from './udhar.service';

@ApiTags('Udhar') @ApiBearerAuth()
@Page('udhar') @Controller('udhar')
export class UdharController {
  constructor(private readonly service: UdharService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query('customerId') customerId?: string, @Query('view') view?: string) {
    return this.service.list(u, customerId, view);
  }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() body: UdharDto) {
    return this.service.create(u, body);
  }

  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: UdharPatchDto) {
    return this.service.update(u, id, body);
  }

  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.service.remove(u, id);
  }
}
