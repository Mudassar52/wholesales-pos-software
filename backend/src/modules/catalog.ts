// Products, categories, customer shops and order takers.
import {
  Body, ConflictException, Controller, Delete, Get, Module, NotFoundException, Param, Patch, Post, Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength,
} from 'class-validator';
import { AuthUser, hashPassword } from '../auth/auth.service';
import { CurrentUser, Roles } from '../auth/guard';
import { PrismaService, plain } from '../common/core';
import { RealtimeGateway } from '../common/realtime';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class ProductDto {
  @trim() @IsString() @IsNotEmpty() @MaxLength(150) name: string;
  @IsOptional() @IsString() cat?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) purchase?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) selling?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) wholesale?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) stock?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) threshold?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) ctn?: number;
}
class ProductPatchDto extends PartialType(ProductDto) {}

export class ShopDto {
  @trim() @IsString() @IsNotEmpty() @MaxLength(150) name: string;
  @IsOptional() @IsString() owner?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() cnic?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsIn(['active', 'blocked']) status?: string;
}
class ShopPatchDto extends PartialType(ShopDto) {}

export class SalesmanDto {
  @trim() @IsString() @IsNotEmpty() name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(6) password: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() cnic?: string;
  @IsOptional() @IsString() joined?: string;
  @IsOptional() @IsIn(['Active', 'active', 'Locked', 'blocked']) status?: string;
}
class SalesmanPatchDto extends PartialType(SalesmanDto) {
  @Transform(({ value }) => value || undefined) @IsOptional() @IsString() @MinLength(6) password?: string;
}

class CategoryDto {
  @trim() @IsString() @IsNotEmpty() @MaxLength(60) name: string;
}

@ApiTags('Products') @ApiBearerAuth()
@Controller('products')
class ProductsController {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view(p: any, user?: AuthUser) {
    const out = plain({ ...p, _id: p.id, tenantId: undefined });
    if (user?.role === 'salesman') delete out.purchase;
    return out;
  }

  @Roles('admin', 'salesman') @Get()
  async list(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('filter') filter?: string,
    @Query('sort') sort?: string,
  ) {
    const orders: Record<string, any> = {
      'price-h': { selling: 'desc' }, 'price-l': { selling: 'asc' }, 'stock-l': { stock: 'asc' },
    };
    let rows = await this.prisma.product.findMany({
      where: {
        tenantId: user.tenantId,
        ...(search && { name: { contains: search, mode: 'insensitive' } }),
      },
      orderBy: orders[sort ?? ''] ?? { name: 'asc' },
    });
    if (filter === 'out') rows = rows.filter((p) => p.stock === 0);
    if (filter === 'low') rows = rows.filter((p) => p.stock > 0 && p.stock <= p.threshold);
    if (filter === 'in-stock' || filter === 'instock') rows = rows.filter((p) => p.stock > p.threshold);
    return rows.map((p) => this.view(p, user));
  }

  private async assertName(tenantId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.product.findFirst({
      where: { tenantId, name: { equals: name, mode: 'insensitive' }, NOT: { id: exceptId ?? '' } },
    });
    if (clash) throw new ConflictException('Is naam ka product pehle se maujood hai.');
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: ProductDto) {
    await this.assertName(user.tenantId, dto.name);
    const p = await this.prisma.product.create({ data: { ...dto, tenantId: user.tenantId } });
    await this.rt.changed(user.tenantId, 'Product');
    await this.rt.stockChanged(user.tenantId, [p.id]);
    return this.view(p);
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ProductPatchDto) {
    if (dto.name) await this.assertName(user.tenantId, dto.name, id);
    const p = await this.prisma.product.update({ where: { id, tenantId: user.tenantId }, data: dto });
    await this.rt.changed(user.tenantId, 'Product');
    await this.rt.stockChanged(user.tenantId, [p.id]);
    return this.view(p);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.prisma.product.delete({ where: { id, tenantId: user.tenantId } });
    await this.rt.changed(user.tenantId, 'Product');
    return { success: true };
  }
}

@ApiTags('Categories') @ApiBearerAuth()
@Controller('categories')
class CategoriesController {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  @Roles('admin', 'salesman') @Get()
  async list(@CurrentUser() user: AuthUser) {
    const rows = await this.prisma.category.findMany({ where: { tenantId: user.tenantId } });
    return rows.map((r) => r.name);
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() { name }: CategoryDto) {
    const key = { tenantId: user.tenantId, name };
    await this.prisma.category.upsert({ where: { tenantId_name: key }, create: key, update: {} });
    await this.rt.changed(user.tenantId, 'Sync');
    return { success: true };
  }

  @Delete(':name')
  async remove(@CurrentUser() user: AuthUser, @Param('name') name: string) {
    await this.prisma.category.deleteMany({ where: { tenantId: user.tenantId, name } });
    await this.rt.changed(user.tenantId, 'Sync');
    return { success: true };
  }
}

@ApiTags('Shops') @ApiBearerAuth()
@Controller('shops')
class ShopsController {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view(s: any) {
    return { ...s, _id: s.id, tenantId: undefined };
  }

  @Roles('admin', 'salesman') @Get()
  async list(@CurrentUser() user: AuthUser, @Query('search') q?: string, @Query('status') status?: string) {
    const rows = await this.prisma.shop.findMany({
      where: {
        tenantId: user.tenantId,
        ...(status && status !== 'all' && { status }),
        ...(q && {
          OR: ['name', 'owner', 'phone', 'city'].map((f) => ({ [f]: { contains: q, mode: 'insensitive' as const } })),
        }),
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((s) => this.view(s));
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: ShopDto) {
    const s = await this.prisma.shop.create({ data: { ...dto, tenantId: user.tenantId } });
    await this.rt.changed(user.tenantId, 'Shop');
    return this.view(s);
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ShopPatchDto) {
    const s = await this.prisma.shop.update({ where: { id, tenantId: user.tenantId }, data: dto });
    await this.rt.changed(user.tenantId, 'Shop');
    return this.view(s);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.prisma.shop.delete({ where: { id, tenantId: user.tenantId } });
    await this.rt.changed(user.tenantId, 'Shop', 'Udhar');
    return { success: true };
  }
}

@ApiTags('Order takers') @ApiBearerAuth()
@Controller('salesman')
class SalesmanController {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view({ passwordHash, tokenVersion, ...u }: any) {
    const { id, name, email, phone, cnic, joined, status, createdAt } = u;
    return { id, _id: id, name, email, phone, cnic, joined, status, createdAt };
  }

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query('search') q?: string, @Query('status') status?: string) {
    const locked = ['Locked', 'blocked'];
    const rows = await this.prisma.user.findMany({
      where: {
        tenantId: user.tenantId,
        role: 'salesman',
        ...(q && {
          OR: ['name', 'email', 'phone'].map((f) => ({ [f]: { contains: q, mode: 'insensitive' as const } })),
        }),
        ...(status && status !== 'all' && {
          status: { in: status.toLowerCase() === 'active' ? ['Active', 'active'] : locked },
        }),
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => this.view(r));
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() { password, email, ...dto }: SalesmanDto) {
    const u = await this.prisma.user.create({
      data: {
        ...dto, email: email.toLowerCase(), role: 'salesman', tenantId: user.tenantId,
        passwordHash: await hashPassword(password),
      },
    });
    await this.rt.changed(user.tenantId, 'Salesman');
    return this.view(u);
  }

  private async own(user: AuthUser, id: string) {
    const found = await this.prisma.user.findFirst({ where: { id, tenantId: user.tenantId, role: 'salesman' } });
    if (!found) throw new NotFoundException('Order taker nahi mila.');
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SalesmanPatchDto) {
    await this.own(user, id);
    const { password, email, ...rest } = dto;
    const u = await this.prisma.user.update({
      where: { id },
      data: {
        ...rest,
        email: email?.toLowerCase(),
        ...(password && { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } }),
      },
    });
    await this.rt.changed(user.tenantId, 'Salesman');
    return this.view(u);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.own(user, id);
    await this.prisma.user.delete({ where: { id } });
    await this.rt.changed(user.tenantId, 'Salesman');
    return { success: true };
  }
}

@Module({ controllers: [ProductsController, CategoriesController, ShopsController, SalesmanController] })
export class CatalogModule {}
