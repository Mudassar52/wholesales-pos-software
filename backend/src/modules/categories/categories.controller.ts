import { Query, Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Roles } from '../../auth/guard';
import { CategoryDto } from './dto';
import { CategoriesService } from './categories.service';

@ApiTags('Categories') @ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly service: CategoriesService) {}

  @Roles('admin', 'salesman') @Get()
  list(@CurrentUser() user: AuthUser, @Query('page') page?:string) {
    return this.service.list(user,page);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CategoryDto) {
    return this.service.create(user, body);
  }

  @Delete(':name')
  remove(@CurrentUser() user: AuthUser, @Param('name') name: string) {
    return this.service.remove(user, name);
  }
}
