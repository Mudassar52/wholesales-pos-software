import {dbDate,dayText,isoDate} from '../../common/date';
import {reference} from '../../common/context';
import { ConflictException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { plain } from '../../common/serialize';
import { RealtimeGateway } from '../../common/realtime';
import { ProductDto, ProductPatchDto } from './dto';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view(p: any, user?: AuthUser) {
    const out = plain({ ...p, _id: p.id, tenantId: undefined });
    if (user?.role === 'salesman') delete out.purchase;
    return out;
  }

  async list(user: AuthUser, search?: string, filter?: string, sort?: string) {
    const orders: Record<string, any> = {
      'price-h': { selling: 'desc' }, 'price-l': { selling: 'asc' }, 'stock-l': { stock: 'asc' },
    };
    const codes=await this.prisma.barcode.findMany({where:{tenantId:user.tenantId}})
    const bins=await this.prisma.lot.groupBy({by:['productId'],where:{tenantId:user.tenantId,warehouse:'main',OR:[{expiry:null},{expiry:{gte:dbDate(isoDate())}}]},_sum:{qty:true}})
    const sites=user.role==='admin'&&!user.lockedPages.includes('distribution')?await this.prisma.operation.findMany({where:{tenantId:user.tenantId,kind:'Warehouse'},select:{id:true,ref:true}}):[];
    const places=sites.length?await this.prisma.lot.groupBy({by:['productId','warehouse'],where:{tenantId:user.tenantId,warehouse:{not:'main'},qty:{gt:0},OR:[{expiry:null},{expiry:{gte:dbDate(isoDate())}}]},_sum:{qty:true}}):[];
    const stocks=new Map(places.map(b=>[b.productId+':'+b.warehouse,b._sum.qty]));
    const available=new Map(bins.map(b=>[b.productId,b._sum.qty]))
    const soon=await this.prisma.lot.findMany({where:{tenantId:user.tenantId,qty:{gt:0},expiry:{not:null}},orderBy:{expiry:'asc'}})
    const warnings=new Map<string,{expiry:string,batch:string,qty:number,expired:boolean}[]>()
    const today=+dbDate(isoDate())
    for(const lot of soon){
      if(!lot.expiry||+lot.expiry-today>86400000*lot.warn)continue
      const list=warnings.get(lot.productId)||[]
      list.push({expiry:dayText(lot.expiry),batch:lot.batch,qty:lot.qty,expired:+lot.expiry<today})
      warnings.set(lot.productId,list)
    }
    const labels=new Map<string,any[]>()
    for(const {productId,unit,size,code} of codes)labels.set(productId,[...(labels.get(productId)||[]),{unit,size,code}])
    let rows = await this.prisma.product.findMany({
      where: {
        tenantId: user.tenantId,
        ...(search && {OR:[{name:{contains:search,mode:'insensitive'}},{cat:{contains:search,mode:'insensitive'}},{id:{in:codes.filter(c=>c.code.toLowerCase().includes(search.toLowerCase())).map(c=>c.productId)}}]}),
      },
      orderBy: orders[sort ?? ''] ?? { name: 'asc' },
    });
    if (filter === 'out') rows = rows.filter((p) => p.stock === 0);
    if (filter === 'low') rows = rows.filter((p) => p.stock > 0 && p.stock <= p.threshold);
    if (filter === 'in-stock' || filter === 'instock') rows = rows.filter((p) => p.stock > p.threshold);
    return rows.map(p=>({...this.view(p,user),sites:sites.map(s=>({...s,qty:stocks.get(p.id+":"+s.id)||0})),expiryAlerts:warnings.get(p.id)||[],available:available.get(p.id)||0,barcodes:labels.get(p.id)||[]}));
  }

  private async assertName(tenantId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.product.findFirst({
      where: { tenantId, name: { equals: name, mode: 'insensitive' }, NOT: { id: exceptId ?? '' } },
    });
    if (clash) throw new ConflictException('A product with this name already exists.');
  }

  async create(user: AuthUser, dto: ProductDto) {
    await this.assertName(user.tenantId, dto.name);
    const p = await this.prisma.product.create({ data: { ...dto, tenantId: user.tenantId } });
    await this.rt.changed(user.tenantId, 'Product');
    await this.rt.stockChanged(user.tenantId, [p.id]);
    return this.view(p);
  }

  async update(user: AuthUser, id: string, dto: ProductPatchDto) {
    if (dto.name) await this.assertName(user.tenantId, dto.name, id);
    const {expectedStock,stockReason,...data}=dto;
    const where = {id,tenantId:user.tenantId};
    const p = await this.prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.tenantId}))`;
      await reference(tx,stockReason?.trim()||'Manual stock correction',id)
      if (expectedStock == null) return tx.product.update({where,data});
      const moved = await tx.product.updateMany({where:{...where,stock:expectedStock},data});
      if (!moved.count) throw new ConflictException('Stock changed since this form opened. Reopen the product and review its current stock.');
      return tx.product.findFirstOrThrow({where});
    });
    await this.rt.changed(user.tenantId, 'Product');
    await this.rt.stockChanged(user.tenantId, [p.id]);
    return this.view(p);
  }

  async remove(user: AuthUser, id: string) {
    const { tenantId } = user;
    await this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
      const product = await tx.product.findFirstOrThrow({ where: { id, tenantId } });
      if (await tx.operation.count({where:{tenantId,kind:'PO',detail:{path:['lines'],array_contains:[{productId:id}]}}}) ||
          await tx.operation.count({where:{tenantId,subject:id,kind:{in:['PO','Adjustment','Stock transfer','Batch','Expired']}}}) ||
          await tx.orderItem.findFirst({where:{productId:id,order:{tenantId}}}) ||
          await tx.purchase.findFirst({where:{tenantId,items:{array_contains:[{productId:id}]}}}) ||
          await tx.stockLoss.findFirst({where:{tenantId,productId:id}}) ||
          await tx.stockReturn.findFirst({where:{tenantId,OR:[{productId:id},{productId:null,productName:product.name,unitCost:{not:null}}]}})) {
        throw new ConflictException('Product has linked invoices or stock movements. Keep it for returns and corrections.');
      }
      await tx.product.delete({where:{id,tenantId}});
    });
    await this.rt.changed(user.tenantId, 'Product');
    return { success: true };
  }
}
