import {catalogue} from './catalogue'
import {PrismaService} from '../../common/prisma.service'
import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Roles } from '../../auth/guard';
import { ProductDto, ProductPatchDto } from './dto';
import { ProductsService } from './products.service';

@ApiTags('Products') @ApiBearerAuth()
@Controller('products')
export class ProductsController {
  constructor(private readonly service: ProductsService,private readonly db:PrismaService) {}
  @Roles('admin','salesman') @Get('catalogue')
  catalogue(@CurrentUser() user:AuthUser,@Query() q:Record<string,string>){
    return catalogue(this.db,user,q)
  }

  @Roles('admin', 'salesman') @Get()
  list(@CurrentUser() user: AuthUser, @Query('search') search?: string, @Query('filter') filter?: string, @Query('sort') sort?: string,@Query('page') page?:string,@Query('category') category?:string) {
    return this.service.list(user, search, filter, sort,page,category);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: ProductDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ProductPatchDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
