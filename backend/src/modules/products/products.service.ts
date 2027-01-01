import {windowOf} from '../../common/window'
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

  async list(user: AuthUser, search?: string, filter?: string, sort?: string,page?:string,category?:string) {
    const orders: Record<string, any> = {
      'price-h': { selling: 'desc' }, 'price-l': { selling: 'asc' }, 'stock-l': { stock: 'asc' },
    };
    const tenantId=user.tenantId
    if(filter==='suggest' && page==='1'){
      const name=(search||'').trim().slice(0,160)
      if(!name)return {items:[]}
      const rows=await this.prisma.product.findMany({where:{tenantId,name:{contains:name,mode:'insensitive'}},
        select:{id:true,name:true,purchase:true,selling:true,wholesale:true},orderBy:[{name:'asc'},{id:'asc'}],take:8})
      return {items:rows.map(p=>this.view(p,user))}
    }
    if(filter==='alerts'&&page===undefined){
     const lots=await this.prisma.lot.findMany({where:{tenantId,qty:{gt:0},expiry:{not:null}},select:{productId:true,expiry:true,batch:true,qty:true,warn:true},orderBy:{expiry:'asc'}})
     const today=+dbDate(isoDate())
     const alerts=new Map<string,any[]>()
     for(const l of lots){
      if(!l.expiry||+l.expiry-today>86400000*l.warn)continue
      if(!alerts.has(l.productId))alerts.set(l.productId,[])
      alerts.get(l.productId)!.push({expiry:dayText(l.expiry),qty:l.qty,batch:l.batch,expired:+l.expiry<today})
     }
     const rows=await this.prisma.product.findMany({where:{tenantId,OR:[{stock:{lte:this.prisma.product.fields.threshold}},{id:{in:[...alerts.keys()]}}]},select:{id:true,name:true,stock:true,threshold:true},orderBy:{name:'asc'}})
     return rows.map(p=>({...p,expiryAlerts:alerts.get(p.id)||[]}))
    }
    const matches=search?await this.prisma.barcode.findMany({where:{tenantId,code:{contains:search,mode:'insensitive'}},select:{productId:true}}):[]
    const where={tenantId,...(category&&category!=="all"?{cat:category}:{}),...(search&&{OR:[{name:{contains:search,mode:'insensitive' as const}},...(category?[]:[{cat:{contains:search,mode:'insensitive' as const}}]),{id:{in:matches.map(c=>c.productId)}}]}),
      ...(filter==='out'?{stock:0}:filter==='low'?{stock:{gt:0,lte:this.prisma.product.fields.threshold}}:filter==='in-stock'||filter==='instock'?{stock:{gt:this.prisma.product.fields.threshold}}:{})}
    const rows=await this.prisma.product.findMany({where,orderBy:[Object.hasOwn(orders,sort||'')?orders[sort!]:{name:'asc'},{id:'asc'}],...(page===undefined?{}:windowOf(page,category&&user.role==="salesman"?16:20))})
    if(category&&page!==undefined)return {items:rows.map(p=>({id:p.id})),total:await this.prisma.product.count({where})}
    const scope=page===undefined?{tenantId}:{tenantId,productId:{in:rows.map(r=>r.id)}}
    const codes=await this.prisma.barcode.findMany({where:scope})
    const bins=await this.prisma.lot.groupBy({by:['productId'],where:{...scope,warehouse:'main',OR:[{expiry:null},{expiry:{gte:dbDate(isoDate())}}]},_sum:{qty:true}})
    const sites=user.role==='admin'&&!user.lockedPages.includes('distribution')?await this.prisma.operation.findMany({where:{tenantId:user.tenantId,kind:'Warehouse'},select:{id:true,ref:true}}):[];
    const places=sites.length?await this.prisma.lot.groupBy({by:['productId','warehouse'],where:{...scope,warehouse:{not:'main'},qty:{gt:0},OR:[{expiry:null},{expiry:{gte:dbDate(isoDate())}}]},_sum:{qty:true}}):[];
    const stocks=new Map(places.map(b=>[b.productId+':'+b.warehouse,b._sum.qty]));
    const available=new Map(bins.map(b=>[b.productId,b._sum.qty]))
    const soon=await this.prisma.lot.findMany({where:{...scope,qty:{gt:0},expiry:{not:null}},orderBy:{expiry:'asc'}})
    const warnings=new Map<string,{expiry:string,batch:string,qty:number,expired:boolean}[]>()
    const today=+dbDate(isoDate())
    for(const lot of soon){
      if(!lot.expiry||+lot.expiry-today>86400000*lot.warn)continue
      const list=warnings.get(lot.productId)||[]
      list.push({expiry:dayText(lot.expiry),batch:lot.batch,qty:lot.qty,expired:+lot.expiry<today})
      warnings.set(lot.productId,list)
    }
    const labels=new Map<string,any[]>()
    for(const {productId,unit,size,code} of codes){
      if(!labels.has(productId))labels.set(productId,[])
      labels.get(productId)!.push({unit,size,code})
    }
    const items=rows.map(p=>({...this.view(p,user),sites:sites.map(s=>({...s,qty:stocks.get(p.id+":"+s.id)||0})),expiryAlerts:warnings.get(p.id)||[],available:available.get(p.id)||0,barcodes:labels.get(p.id)||[]}));
    if(page===undefined)return items
    const total=await this.prisma.product.count({where})
    const [stats]=await this.prisma.$queryRaw<any[]>`SELECT count(*)::int total,count(*) FILTER(WHERE stock>threshold)::int instock,count(*) FILTER(WHERE stock>0 AND stock<=threshold)::int low,count(*) FILTER(WHERE stock=0)::int out,
     coalesce(sum(stock*purchase),0)::float8 cost,coalesce(sum(stock*selling),0)::float8 retail,coalesce(sum(stock*coalesce(nullif(wholesale,0),selling)),0)::float8 wholesale
     FROM "Product" WHERE "tenantId"=${user.tenantId}`
    if(user.role!=='admin')delete stats.cost
    return {items,total,stats}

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
