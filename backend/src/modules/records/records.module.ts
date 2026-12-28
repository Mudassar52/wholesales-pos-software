// Records the UI creates with its own ids: suppliers, purchases, supplier payments,
// expenses, stock returns and losses. PUT is an idempotent create-or-update.
import { BadRequestException, Body, Controller, Delete, Get, Module, Param, Put, Type as NestType } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ExpenseDto, LossDto, PurchaseDto, ReturnDto, SupplierDto, SupplierPaymentDto } from './dto';
import { savePurchase } from './purchase-stock';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Page } from '../../auth/guard';
import { PrismaService } from '../../common/prisma.service';
import { plain } from '../../common/serialize';
import { RealtimeGateway } from '../../common/realtime';

const stockTags = (model: string): 'Product'[] => (model === 'purchase' ? ['Product'] : []);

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
      if (model === 'purchase') await savePurchase(this.prisma, key, dto as PurchaseDto);
      else await this.table().upsert({ where: { tenantId_id: key }, create: { ...dto, ...key }, update: { ...dto } });
      await this.rt.changed(u.tenantId, 'Sync', ...stockTags(model));
      return { success: true };
    }

    @Delete(':id')
    async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
      if (model === 'purchase') await savePurchase(this.prisma, { tenantId: u.tenantId, id }, null);
      else await this.table().deleteMany({ where: { tenantId: u.tenantId, id } });
      await this.rt.changed(u.tenantId, 'Sync', ...stockTags(model));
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
