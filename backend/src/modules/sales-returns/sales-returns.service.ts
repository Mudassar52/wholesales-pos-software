import {windowOf} from '../../common/window'
import {reference} from '../../common/context';
import {settlement,funds} from '../shops/statement';
import {dbDate,dayText} from '../../common/date';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isoDate } from '../../common/date';
import { linesTotal, subtract, toPaisa } from '../../common/money';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeGateway } from '../../common/realtime';
import { plain } from '../../common/serialize';
import { CreateReturnDto } from './dto';

interface SavedLine { itemId: string; productId: string | null; name: string; qty: number; price: number; cost: number }
type Tx = Prisma.TransactionClient;

@Injectable()
export class SalesReturnsService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private transaction<T>(tenantId: string, work: (tx: Tx) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
      return work(tx);
    }, { timeout: 20000, maxWait: 10000 });
  }

  /** The invoice's lines with how many of each can still come back, and the customer's balance. */
  private async invoice(tx: Tx, tenantId: string, ref: string) {
    const order = await tx.order.findFirst({
      where: { tenantId, OR: [{ code: ref }, { id: ref }] }, include: { items: true },
    });
    if (!order) throw new NotFoundException('Invoice not found.');
    if (order.status === 'cancelled') throw new BadRequestException('Cancelled invoices cannot be returned.');
    const previous = await tx.salesReturn.findMany({ where: { tenantId, orderId: order.id } });
    const returned = new Map<string, number>();
    previous.flatMap((r) => r.items as unknown as SavedLine[])
      .forEach((l) => returned.set(l.itemId, (returned.get(l.itemId) ?? 0) + l.qty));
    const items = order.items.map((i) => ({
      itemId: i.id, productId: i.productId, name: i.name, price: i.price.toNumber(), cost: i.cost.toNumber(),
      sold: i.qty, returned: returned.get(i.id) ?? 0, available: i.qty - (returned.get(i.id) ?? 0),
    }));
    const [ledger] = order.shopId
      ? await tx.$queryRaw<{ balance: number }[]>`
          SELECT COALESCE(SUM("udharAmt"), 0)::float8 AS balance FROM "UdharEntry"
          WHERE "tenantId" = ${tenantId} AND "shopId" = ${order.shopId}`
      : [{ balance: 0 }];
    const account=order.shopId?await settlement(tx,tenantId,order.shopId):null;
    const due=(account?.bills.find(x=>x.key==='sync_'+order.code)?.due??0)/100;
    return { order, items, balance: ledger.balance,due:Math.max(0,Math.min(due,ledger.balance)) };
  }

  async returnable(tenantId: string, ref: string) {
    const { order, items, balance,due } = await this.transaction(tenantId, (tx) => this.invoice(tx, tenantId, ref));
    return {
      orderId: order.code, shop: order.shop || order.customer || 'Walk-in', hasLedger: !!order.shopId, balance,due,
      items: items.map(({ cost, productId, ...i }) => i),
    };
  }

  async list(tenantId: string,page?:string) {
    const rows = await this.prisma.salesReturn.findMany({ where: { tenantId }, orderBy: { seq: 'desc' }, ...(page===undefined?{skip:0,take:100}:windowOf(page,10)) });
    const credits=await this.prisma.customerFund.findMany({where:{tenantId,id:{in:rows.map(r=>'return:'+r.id)}}})
    const items=rows.map(r=>this.view({...r,advanceCredit:Number(credits.find(c=>c.id==='return:'+r.id)?.amount??0)}));
    return page===undefined?items:{items,total:await this.prisma.salesReturn.count({where:{tenantId}})}
  }

  private view(r: any) {
    const { cost, profit, tenantId, items, ...rest } = plain(r);
    return {
      ...rest, credit: subtract(rest.total, rest.cashRefund),
      items: (items as SavedLine[]).map(({ name, qty, price }) => ({ name, qty, price })),
    };
  }

  async create(tenantId: string, dto: CreateReturnDto,actor:string,existing?:Tx) {
    const run=async(tx:Tx)=>{
      const { order, items,due } = await this.invoice(tx, tenantId, dto.orderId);
      if(!existing && await tx.operation.count({where:{tenantId,kind:'Issue',ref:order.id}}))throw new BadRequestException('Record returns for assigned goods in Supply Man.');
      const wanted = new Map<string, number>();
      dto.items.forEach((l) => wanted.set(l.itemId, (wanted.get(l.itemId) ?? 0) + l.qty));
      const lines: SavedLine[] = [...wanted].map(([itemId, qty]) => {
        const item = items.find((i) => i.itemId === itemId);
        if (!item) throw new BadRequestException('The product is missing from this invoice.');
        if (qty > item.available) {
          throw new BadRequestException(`Only ${item.available} units of "${item.name}" can be returned.`);
        }
        return { itemId, productId: item.productId, name: item.name, qty, price: item.price, cost: item.cost };
      });
      const total = linesTotal(lines);
      if (total <= 0) throw new BadRequestException('Enter a positive return value.');
      if (toPaisa(dto.cashRefund) > toPaisa(total)) {
        throw new BadRequestException('Cash refund exceeds the return value.');
      }
      const credit = subtract(total, dto.cashRefund);
      if (credit > 0 && !order.shopId) {
        throw new BadRequestException('This customer has no account. Refund the full amount in cash.');
      }

      const last = await tx.salesReturn.aggregate({ where: { tenantId }, _max: { seq: true } });
      const seq = (last._max.seq ?? 0) + 1;
      const code = `RET-${String(seq).padStart(3, '0')}`;
      const created = await tx.salesReturn.create({
        data: {
          tenantId, seq, code, orderId: order.id, orderCode: order.code, shopId: order.shopId,
          shop: order.shop || order.customer || 'Walk-in', total, cashRefund: dto.cashRefund,
          cost: linesTotal(lines.map((l) => ({ qty: l.qty, price: l.cost }))),
          profit: linesTotal(lines.filter((l) => l.cost > 0).map((l) => ({ qty: l.qty, price: subtract(l.price, l.cost) }))),
          items: lines as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.$executeRaw`SELECT set_config('pos.warehouse',${order.warehouse},true)`;
      await reference(tx,'Sales return',code+' / '+order.code);
      for (const l of lines) {
        if (l.productId) {
          await tx.product.updateMany({ where: { id: l.productId, tenantId }, data: { stock: { increment: l.qty } } });
        }
      }
      const applied=Math.min(due,credit), held=subtract(credit,applied);
      if(held>0)await tx.customerFund.create({data:{tenantId,id:'return:'+created.id,shopId:order.shopId!,amount:held,actor,kind:'credit',memo:code+' · '+order.code,date:dbDate(isoDate())}});
      if (applied > 0) {
        await tx.udharEntry.create({
          data: {
            tenantId, id: `ret_${code}`, shopId: order.shopId!, date: dbDate(isoDate()), type: 'payment',
            desc: `Sales return ${code} (${order.code})`, udharAmt: -applied, relatedEntryId: `sync_${order.code}`,
            products: lines.map(({ name, qty, price }) => ({ name, qty, price })),
          },
        });
      }
      return {...created,advanceCredit:held};
    };
    const saved=existing?await run(existing):await this.transaction(tenantId,run);
    if(!existing)await this.rt.changed(tenantId, 'Order', 'Product', 'Udhar');
    return this.view(saved);
  }

  /** Undoes a return entered by mistake: stock and ledger go back to how they were. */
  async remove(tenantId: string, id: string) {
    await this.transaction(tenantId, async (tx) => {
      await reference(tx,'Sales return reversal',id);
      const found = await tx.salesReturn.findFirst({ where: { id, tenantId } });
      if(await tx.operation.count({where:{tenantId,kind:{in:['Return','Damage','Shortage']},detail:{path:['returnId'],equals:id}}}))throw new BadRequestException('Settled return is locked');
      if (!found) throw new NotFoundException('Return not found.');
      const original=await tx.order.findFirstOrThrow({where:{id:found.orderId,tenantId}});
      await tx.$executeRaw`SELECT set_config('pos.warehouse',${original.warehouse},true)`;
      for (const l of found.items as unknown as SavedLine[]) {
        if (!l.productId) continue;
        const moved = await tx.product.updateMany({
          where: { id: l.productId, tenantId, stock: { gte: l.qty } }, data: { stock: { decrement: l.qty } },
        });
        if (!moved.count && (await tx.product.findFirst({ where: { id: l.productId, tenantId } }))) {
          throw new BadRequestException(`Insufficient stock of "${l.name}" to cancel this return.`);
        }
      }
      const key={tenantId,id:'return:'+found.id}
      const credit=await tx.customerFund.findFirst({where:key})
      if(credit){
        const rows=await tx.customerFund.findMany({where:{tenantId,shopId:credit.shopId},orderBy:{createdAt:'asc'}})
        let available=0
        for(const row of rows){
          if(row.id!==credit.id)available+=funds([row])
          if(available<0)throw new BadRequestException('Return credit has already been used or refunded.')
        }
        await tx.customerFund.deleteMany({where:key})
      }
      await tx.udharEntry.deleteMany({ where: { tenantId, id: `ret_${found.code}` } });
      await tx.salesReturn.delete({ where: { id } });
    });
    await this.rt.changed(tenantId, 'Order', 'Product', 'Udhar');
    return { success: true };
  }
}
