// Records the UI creates with its own ids: suppliers, purchases, supplier payments,
// expenses, stock returns and losses. PUT is an idempotent create-or-update.
import { BadRequestException, Body, Controller, Delete, Get, Module, Param, Put, Type as NestType } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { Type, plainToInstance } from 'class-transformer';
import { IsArray, IsNotEmpty, IsNumber, IsOptional, IsString, validate } from 'class-validator';
import { AuthUser } from '../auth/auth.service';
import { CurrentUser, Page } from '../auth/guard';
import { PrismaService, plain } from '../common/core';
import { RealtimeGateway } from '../common/realtime';

class SupplierDto {
  @IsString() @IsNotEmpty() name: string;
  @IsOptional() @IsString() contactPerson?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @Type(() => Number) @IsNumber() openingBalance?: number;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() createdAt?: string;
}
class PurchaseDto {
  @Type(() => String) @IsString() supplierId: string;
  @IsOptional() @IsString() supplierName?: string;
  @IsOptional() @IsString() billNo?: string;
  @IsString() date: string;
  @IsOptional() @IsArray() items?: any[];
  @Type(() => Number) @IsNumber() totalAmount: number;
  @Type(() => Number) @IsNumber() paidAmount: number;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() createdAt?: string;
}
class SupplierPaymentDto {
  @Type(() => String) @IsString() supplierId: string;
  @IsOptional() @IsString() supplierName?: string;
  @Type(() => Number) @IsNumber() amount: number;
  @IsString() date: string;
  @IsOptional() @IsString() method?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() createdAt?: string;
}
class ExpenseDto {
  @IsString() @IsNotEmpty() title: string;
  @IsOptional() @IsString() category?: string;
  @Type(() => Number) @IsNumber() amount: number;
  @IsString() date: string;
  @IsOptional() @IsString() notes?: string;
}
class ReturnDto {
  @IsString() @IsNotEmpty() productName: string;
  @Type(() => Number) @IsNumber() qty: number;
  @IsString() date: string;
  @IsOptional() @IsString() time?: string;
}
class LossDto extends ReturnDto {
  @IsOptional() @IsString() reason?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @Type(() => Number) @IsNumber() unitCost?: number;
  @IsOptional() @Type(() => Number) @IsNumber() lossValue?: number;
}

function recordController(path: string, model: string, dtoClass: NestType<object>, page: string) {
  @ApiTags(path) @ApiBearerAuth() @Page(page)
  @Controller(path)
  class RecordController {
    constructor(readonly prisma: PrismaService, readonly rt: RealtimeGateway) {}

    table(): any {
      return (this.prisma as any)[model];
    }

    @Get()
    async list(@CurrentUser() u: AuthUser) {
      const rows = await this.table().findMany({ where: { tenantId: u.tenantId } });
      // Newest first, matching how the pages prepend entries. Numeric ids stay numeric.
      return rows
        .map(({ tenantId, id, ...r }: any) => plain({ id: /^\d+$/.test(id) ? Number(id) : id, ...r }))
        .sort((a: any, b: any) => String(b.id).localeCompare(String(a.id)));
    }

    @Put(':id') @ApiBody({ type: dtoClass })
    async save(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: Record<string, unknown>) {
      // The DTO differs per collection, so validate explicitly.
      const dto = plainToInstance(dtoClass, body);
      const errors = await validate(dto, { whitelist: true });
      if (errors.length) {
        throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})).join(', '));
      }
      const key = { tenantId: u.tenantId, id };
      await this.table().upsert({ where: { tenantId_id: key }, create: { ...dto, ...key }, update: { ...dto } });
      await this.rt.changed(u.tenantId, 'Sync');
      return { success: true };
    }

    @Delete(':id')
    async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
      await this.table().deleteMany({ where: { tenantId: u.tenantId, id } });
      await this.rt.changed(u.tenantId, 'Sync');
      return { success: true };
    }
  }
  Object.defineProperty(RecordController, 'name', { value: `${model}Controller` });
  return RecordController;
}

@Module({
  controllers: [
    recordController('suppliers', 'supplier', SupplierDto, 'suppliers'),
    recordController('purchases', 'purchase', PurchaseDto, 'suppliers'),
    recordController('supplier-payments', 'supplierPayment', SupplierPaymentDto, 'suppliers'),
    recordController('expenses', 'expense', ExpenseDto, 'expenses'),
    recordController('returns', 'stockReturn', ReturnDto, 'returns'),
    recordController('losses', 'stockLoss', LossDto, 'loss'),
  ],
})
export class RecordsModule {}
