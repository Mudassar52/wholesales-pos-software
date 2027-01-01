import {Prisma} from '@prisma/client'
import {BadRequestException} from '@nestjs/common'
import {PrismaService} from '../../common/prisma.service'
import {dbDate} from '../../common/date'
const sql=Prisma.sql
// All filters are bound parameters. Row identity breaks ties for stable paging.
export async function reportPage(db:PrismaService,t:string,q:Record<string,string>){
 const page=Number(q.page||1),size=Number(q.size||15),group=Number(q.group||0),term=q.search||''
 if(!Number.isInteger(page)||page<1||page>1000000||![15,250].includes(size)||!Number.isInteger(group)||group<0||group>4||typeof term!=='string'||term.length>120)throw new BadRequestException('Invalid report filter')
 const a=dbDate(q.from),b=dbDate(q.to)
 if(+b<+a)throw new BadRequestException('Check dates')
 const begin=new Date(+a-18000000),end=new Date(+b+68400000)
 const sales=sql`SELECT (o."createdAt"+interval '5 hours')::date d,o.code inv,coalesce(nullif(o.shop,''),nullif(o.customer,''),'Walk-in') shop,coalesce(nullif(o.salesman,''),'Counter') rep,i.name product,i.qty n,i.price*i.qty amount,i.cost*i.qty cost,'i'||i.id uid FROM "Order" o JOIN "OrderItem" i ON i."orderId"=o.id WHERE o."tenantId"=${t} and o.status<>'cancelled' AND o."createdAt">=${begin} AND o."createdAt"<${end}
 UNION ALL SELECT (r."createdAt"+interval '5 hours')::date,r."orderCode",coalesce(nullif(r.shop,''),'Walk-in'),coalesce(nullif(o.salesman,''),'Counter'),x->>'name',-(x->>'qty')::int,-(x->>'price')::numeric*(x->>'qty')::int,-(x->>'cost')::numeric*(x->>'qty')::int,'r'||r.id||':'||idx FROM "SalesReturn" r LEFT JOIN "Order" o ON o.id=r."orderId" AND o."tenantId"=r."tenantId" CROSS JOIN LATERAL jsonb_array_elements(r.items) WITH ORDINALITY l(x,idx) WHERE r."tenantId"=${t} AND r."createdAt">=${begin} AND r."createdAt"<${end}`
 const purchases=sql`SELECT p.date d,coalesce(nullif(p."billNo",''),p.id) ref,p."supplierName" vendor,coalesce(nullif(x->>'productName',''),v.name,x->>'productId') product,(x->>'qty')::int n,(x->>'costPrice')::numeric unit,round((x->>'costPrice')::numeric*(x->>'qty')::int,2) amount,'p'||p.id||':'||idx uid FROM "Purchase" p CROSS JOIN LATERAL jsonb_array_elements(p.items) WITH ORDINALITY l(x,idx) LEFT JOIN "Product" v ON v.id=x->>'productId' AND v."tenantId"=p."tenantId" WHERE p."tenantId"=${t} AND p.date BETWEEN ${a} AND ${b}
 UNION ALL SELECT s.date,s."purchaseId",s."supplierName",coalesce(nullif(x->>'productName',''),v.name,x->>'productId'),-s.qty,(x->>'costPrice')::numeric,-s.amount,'s'||s.id FROM "SupplierPayment" s JOIN "Purchase" p ON p.id=s."purchaseId" AND p."tenantId"=s."tenantId" CROSS JOIN LATERAL (SELECT p.items->coalesce(s.line,0) x) l LEFT JOIN "Product" v ON v.id=x->>'productId' AND v."tenantId"=p."tenantId" WHERE s."tenantId"=${t} AND s.kind='return' AND s.date BETWEEN ${a} AND ${b}`
 const key=[sql`d::text`,sql`inv`,sql`shop`,sql`rep`,sql`product`][group]
 const wh=q.warehouse||''
 const days=Number(q.days||90)
 if(typeof wh!=='string'||wh.length>160||!Number.isSafeInteger(days)||days<1||days>100000)throw new BadRequestException('Invalid warehouse filter')
 const selected=wh?sql`AND warehouse=${wh}`:Prisma.empty
 let query:Prisma.Sql
 switch(q.view){
 case 'stock':case 'inactive':
  query=sql`WITH balances AS (SELECT "productId",sum(qty) qty FROM "Lot" WHERE "tenantId"=${t} ${selected} GROUP BY 1),
  sold AS (SELECT i."productId",max(o."createdAt") atdate FROM "Order" o JOIN "OrderItem" i ON i."orderId"=o.id WHERE o."tenantId"=${t} and o.status<>'cancelled' ${selected} GROUP BY 1),
  summary AS (SELECT p.*, ${wh?sql`coalesce(b.qty,0)`:sql`p.stock`} units, (s.atdate+interval '5 hours')::date lastdate FROM "Product" p LEFT JOIN balances b ON b."productId"=p.id LEFT JOIN sold s ON s."productId"=p.id WHERE p."tenantId"=${t})
  SELECT jsonb_build_array(name,units,purchase,units*purchase,case when units=0 then 'Out of stock' when units<=threshold then 'Low stock' else 'In stock' end,coalesce(lastdate::text,'No sales')) cells,name k,id uid FROM summary
  ${q.view==='inactive'?sql`WHERE units>0 AND ${b}::date-coalesce(lastdate,("createdAt"+interval '5 hours')::date)>=${days}`:Prisma.empty}`;break
 case 'batches':
  query=sql`SELECT jsonb_build_array(p.name,coalesce(w.ref,'Main warehouse'),coalesce(nullif(l.batch,''),'Unbatched'),l.qty,coalesce(l.expiry::text,'—'),case when expiry is null then 'Untracked' when expiry<${b} then 'Expired' when expiry<=${b}::date+warn then 'Near expiry' else 'Current' end) cells,expiry k,jsonb_build_array(l."productId",l.warehouse,l.batch)::text uid FROM "Lot" l JOIN "Product" p ON p.id=l."productId" AND p."tenantId"=l."tenantId" LEFT JOIN "Operation" w ON w."tenantId"=l."tenantId" AND w.id=l.warehouse AND w.kind='Warehouse' WHERE l."tenantId"=${t} AND l.qty>0 ${selected}`;break
 case 'transfers': case 'expired':{
 const expired=q.view==='expired'
 const field=expired?'warehouse':'source'
 query=sql`SELECT ${expired?sql`jsonb_build_array(to_char(e.stamp+interval '5 hours','YYYY-MM-DD HH24:MI'),e.ref,coalesce(w.ref,'Main warehouse'),e.detail->>'batch',e.qty,e.amount,e.detail->>'reason')`:sql`jsonb_build_array(to_char(e.stamp+interval '5 hours','YYYY-MM-DD HH24:MI'),e.ref,coalesce(w.ref,'Main warehouse'),coalesce(v.ref,'Main warehouse'),e.qty,e.detail->>'reason')`} cells,-extract(epoch from e.stamp) k,e.id uid FROM "Operation" e LEFT JOIN "Operation" w ON w.id=e.detail->>${field} AND w."tenantId"=e."tenantId" LEFT JOIN "Operation" v ON v.id=e.detail->>'target' AND v."tenantId"=e."tenantId" WHERE e."tenantId"=${t} AND e.kind=${expired?'Expired':'Stock transfer'} ${wh?sql`AND (e.detail->>${field}=${wh} OR e.detail->>'target'=${wh})`:Prisma.empty}`
 break}
 case 'sales':query=sql`SELECT jsonb_build_array(${key},sum(n),sum(amount),sum(cost),sum(amount-cost)) cells, ${key} k,'' uid FROM (${sales}) z GROUP BY 2`;break
 case 'invoices':query=sql`SELECT jsonb_build_array(d,inv,shop,rep,product,n,amount,cost,amount-cost) cells,d k,uid FROM (${sales}) z`;break
 case 'purchases':query=sql`SELECT jsonb_build_array(d,ref,vendor,product,n,unit,amount) cells,d k,uid FROM (${purchases}) z`;break
 case 'products':query=sql`SELECT jsonb_build_array(product,sum(greatest(n,0)),sum(greatest(-n,0)),sum(n),sum(amount),case when sum(n)>0 then round(sum(amount)/sum(n),2) end) cells,product k,'' uid FROM (${purchases}) z GROUP BY product`;break
 case 'losses':query=sql`SELECT jsonb_build_array(date,"productName",reason,qty,"lossValue") cells,date k,'l'||id uid FROM "StockLoss" WHERE "tenantId"=${t} AND date BETWEEN ${a} AND ${b}
 UNION ALL SELECT jsonb_build_array((stamp+interval '5 hours')::date,ref,kind||' · '||coalesce(detail->>'reason',''),abs(qty),amount),(stamp+interval '5 hours')::date,'a'||id FROM "Operation" WHERE "tenantId"=${t} AND (kind='Expired' OR (kind='Adjustment' AND qty<0)) AND stamp>=${begin} AND stamp<${end}`;break
 default:throw new BadRequestException('Invalid report')
 }
 const rows=await db.$queryRaw<{cells:unknown[],uid:string}[]>(sql`SELECT cells,uid FROM (${query}) y ${term?sql`WHERE strpos(lower(cells::text),lower(${term}))>0`:Prisma.empty} ORDER BY k,uid LIMIT ${size+1} OFFSET ${(page-1)*size}`)
 return {...(q.view==='batches'?{keys:rows.slice(0,size).map(r=>JSON.parse(r.uid))}:{}),page,more:rows.length>size,rows:rows.slice(0,size).map(x=>x.cells)}
}
