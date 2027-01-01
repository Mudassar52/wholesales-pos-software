import { Query, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Public, Roles } from '../../auth/guard';
import { BookingDto, BookingStatusDto } from './dto';
import { BookingsService } from './bookings.service';

@ApiTags('Bookings') @ApiBearerAuth() @Roles('super-admin')
@Controller('bookings')
export class BookingsController {
  constructor(private readonly service: BookingsService) {}

  @Public() @Post()
  create(@Body() dto: BookingDto, @Req() req: any) {
    return this.service.create(dto, req);
  }

  @Get()
  list(@Query('page') page?:string) {
    return this.service.list(page);
  }

  @Patch(':id') @HttpCode(200)
  update(@Param('id') id: string, @Body() dto: BookingStatusDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
