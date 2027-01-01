import { readAccount } from '../../common/account-cache';
import { supplierStatement } from './supplier-statement';
import { recordPage } from './record-page';
import { supplierPage } from '../../common/account-pages';
import { reference } from '../../common/context';
// Records the UI creates with its own ids: suppliers, purchases, supplier payments,
// expenses, stock returns and losses. PUT is an idempotent create-or-update.
import { dbDate } from '../../common/date';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Module,
  Param,
  Put,
  Type as NestType,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ExpenseDto, LossDto, PurchaseDto, ReturnDto, SupplierDto, SupplierPaymentDto } from './dto';
import { saveSupplier, saveMovement, account, payableOptions } from './supplier-account';
import { savePurchase } from './purchase-stock';
import { saveStockMovement } from './stock-movement';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Page } from '../../auth/guard';
import { PrismaService } from '../../common/prisma.service';
import { plain } from '../../common/serialize';
import { RealtimeGateway } from '../../common/realtime';

const stockTags = (model: string): 'Product'[] =>
  ['purchase', 'supplierPayment', 'stockReturn', 'stockLoss'].includes(model) ? ['Product'] : [];

function recordController(path: string, model: string, dtoClass: NestType<object>, page: string) {
  @ApiTags(path)
  @ApiBearerAuth()
  @Page(page)
  @Controller(path)
  class RecordController {
    constructor(
      readonly prisma: PrismaService,
      readonly rt: RealtimeGateway,
    ) {}

    table(): any {
      return (this.prisma as any)[model];
    }

    @Get()
    async list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
      if (q.page !== undefined) return recordPage(this.prisma, u.tenantId, model, q);
      const rows = await this.table().findMany({ where: { tenantId: u.tenantId } });
      // Newest first, matching how the pages prepend entries. Numeric ids stay numeric.
      return rows
        .map(({ tenantId, id, ...r }: any) => plain({ id: /^\d+$/.test(id) ? Number(id) : id, ...r }))
        .sort((a: any, b: any) => String(b.id).localeCompare(String(a.id)));
    }

    @Put(':id')
    @ApiBody({ type: dtoClass })
    async save(
      @CurrentUser() u: AuthUser,
      @Param('id') id: string,
      @Body() body: Record<string, unknown>,
      // Set only when old browser data is being imported: those changes are already in stock.
      @Query('import') imported?: string,
    ) {
      // The DTO differs per collection, so validate explicitly.
      const dto = plainToInstance(dtoClass, body);
      const errors = await validate(dto, { whitelist: true });
      if (errors.length) {
        throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})).join(', '));
      }
      if ('createdAt' in dto && dto.createdAt != null) {
        const stamp = dto.createdAt ? new Date(String(dto.createdAt)) : null;
        if (stamp && !Number.isFinite(+stamp)) throw new BadRequestException('Invalid creation time');
        (dto as any).createdAt = stamp;
      }
      if ('date' in dto) (dto as any).date = dbDate(String(dto.date));
      const key = { tenantId: u.tenantId, id };
      if (model === 'purchase') await savePurchase(this.prisma, key, dto as PurchaseDto, !imported);
      else if (model === 'supplier') await saveSupplier(this.prisma, key, dto as SupplierDto);
      else if (model === 'supplierPayment') await saveMovement(this.prisma, key, dto as SupplierPaymentDto);
      else if (model === 'stockReturn' || model === 'stockLoss') {
        await saveStockMovement(this.prisma, model, key, dto as ReturnDto, !imported);
      } else
        await this.table().upsert({
          where: { tenantId_id: key },
          create: { ...dto, ...key },
          update: { ...dto },
        });
      await this.rt.changed(u.tenantId, 'Sync', ...stockTags(model));
      return { success: true };
    }

    @Delete(':id')
    async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
      if (model === 'purchase') await savePurchase(this.prisma, { tenantId: u.tenantId, id }, null);
      else if (model === 'supplier') await saveSupplier(this.prisma, { tenantId: u.tenantId, id }, null);
      else if (model === 'supplierPayment')
        await saveMovement(this.prisma, { tenantId: u.tenantId, id }, null);
      else if (model === 'stockReturn' || model === 'stockLoss')
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${u.tenantId}))`;
          const where = { tenantId: u.tenantId, id };
          const table = tx[model] as any;
          const row = await table.findFirst({ where });
          if (!row) return;
          const loss = model === 'stockLoss';
          await reference(tx, loss ? 'Loss reversal' : 'Return reversal', id);
          if (
            loss &&
            (await tx.operation.count({
              where: { tenantId: u.tenantId, kind: { in: ['Damage', 'Shortage'] }, id },
            }))
          )
            throw new BadRequestException('Settled return is locked');
          // Imported history and pre-upgrade losses have no verified product link.
          if (row.productId || (!loss && row.unitCost != null)) {
            const moved = await tx.product.updateMany({
              where: {
                tenantId: u.tenantId,
                ...(row.productId ? { id: row.productId } : { name: row.productName }),
                ...(!loss && { stock: { gte: row.qty } }),
              },
              data: { stock: { increment: loss ? row.qty : -row.qty } },
            });
            if (moved.count !== 1) throw new BadRequestException('Insufficient stock or missing product');
          }
          await table.deleteMany({ where });
        });
      else await this.table().deleteMany({ where: { tenantId: u.tenantId, id } });
      await this.rt.changed(u.tenantId, 'Sync', ...stockTags(model));
      return { success: true };
    }
  }
  Object.defineProperty(RecordController, 'name', { value: `${model}Controller` });
  return RecordController;
}

@Controller('supplier-accounts')
@Page('suppliers')
class SupplierAccounts {
  constructor(private db: PrismaService) {}
  @Get(':id')
  read(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: Record<string, string>) {
    return this.db.$transaction(
      async (tx) => {
        if (q.view === 'Choices')
          return supplierPage(
            await readAccount(tx, u.tenantId, 'supplier', id, 'choices', () =>
              payableOptions(tx, u.tenantId, id),
            ),
            q,
            {},
          );
        const { result, supplier } = await readAccount(tx, u.tenantId, 'supplier', id, 'full', async () => {
          const a = await account(tx, u.tenantId, id);
          const result = plain({
            purchases: a.purchases,
            payments: a.payments,
            advance: a.advance,
            balance: a.balance,
            due: Object.fromEntries(a.due),
            returned: Object.fromEntries(a.returned),
          });
          return { result, supplier: plain(a.supplier) };
        });
        if (!q.view) return result;
        const sections =
          q.view === 'Ledger' || q.view === 'export'
            ? await readAccount(tx, u.tenantId, 'supplier', id, 'sections', async () =>
                supplierStatement(supplier, result),
              )
            : undefined;
        return supplierPage(result, q, supplier, sections);
      },
      { isolationLevel: 'RepeatableRead', timeout: 20000 },
    );
  }
}
@Module({
  controllers: [
    SupplierAccounts,
    recordController('suppliers', 'supplier', SupplierDto, 'suppliers'),
    recordController('purchases', 'purchase', PurchaseDto, 'suppliers'),
    recordController('supplier-payments', 'supplierPayment', SupplierPaymentDto, 'suppliers'),
    recordController('expenses', 'expense', ExpenseDto, 'expenses'),
    recordController('returns', 'stockReturn', ReturnDto, 'returns'),
    recordController('losses', 'stockLoss', LossDto, 'loss'),
  ],
})
export class RecordsModule {}
