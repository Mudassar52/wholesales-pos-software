import { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
const sql = Prisma.sql;

// Only static SQL fragments are used as identifiers. All user values are parameters.
export async function choices(tx: Prisma.TransactionClient, t: string, q: Record<string, string>) {
  const page = Number(q.page || 1),
    term = q.search || '',
    size = 20;
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 1000000 ||
    Object.values(q).some((v) => typeof v !== 'string' || v.length > 160)
  )
    throw new BadRequestException('Invalid search');
  let query: Prisma.Sql;
  switch (q.kind) {
    case 'order':
      query = sql`SELECT o.id, o.code, o.shop, o.total::float8 total FROM "Order" o
 WHERE o."tenantId"=${t} AND o.status<>'cancelled' AND coalesce(o."shopId",'')<>''
 AND NOT EXISTS (SELECT 1 FROM "Operation" m WHERE m."tenantId"=${t} AND m.kind='Issue' AND m.ref=o.id)
 AND NOT EXISTS (SELECT 1 FROM "SalesReturn" r WHERE r."tenantId"=${t} AND r."orderId"=o.id)
 AND strpos(lower(concat_ws(' ',o.code,o.shop)),lower(${term}))>0 ORDER BY o.seq DESC,o.id`;
      break;
    case 'supplier':
      query = sql`SELECT id,name FROM "Supplier" WHERE "tenantId"=${t} AND strpos(lower(concat_ws(' ',name,phone)),lower(${term}))>0 ORDER BY name,id`;
      break;
    case 'product':
      query = sql`SELECT id,name,stock FROM "Product" WHERE "tenantId"=${t} AND strpos(lower(name),lower(${term}))>0 ORDER BY name,id`;
      break;
    case 'lot':
      query = sql`SELECT jsonb_build_array(l.warehouse,l.batch)::text id,l.warehouse,l.batch,l.qty,coalesce(w.ref,'Main warehouse') name
 FROM "Lot" l LEFT JOIN "Operation" w ON w."tenantId"=l."tenantId" AND w.kind='Warehouse' AND w.id=l.warehouse
 WHERE l."tenantId"=${t} AND l."productId"=${q.productId || ''} AND l.qty>0 ${q.unbatched === '1' ? sql`AND l.batch=''` : Prisma.empty}
 AND strpos(lower(concat_ws(' ',coalesce(w.ref,'Main warehouse'),coalesce(nullif(l.batch,''),'Unbatched'))),lower(${term}))>0
 ORDER BY (l.warehouse='main') DESC,l.warehouse,l.batch`;
      break;
    default:
      throw new BadRequestException('Unknown list');
  }
  const rows = await tx.$queryRaw<any[]>(sql`${query} LIMIT ${size + 1} OFFSET ${(page - 1) * size}`);
  return { items: rows.slice(0, size), more: rows.length > size };
}
export async function metrics(tx: Prisma.TransactionClient, t: string, warehouse: string, today: string) {
  const [r] = await tx.$queryRaw<any[]>(sql`WITH lots AS (
 SELECT "productId",qty,expiry,warn FROM "Lot" WHERE "tenantId"=${t} AND qty>0 ${warehouse ? sql`AND warehouse=${warehouse}` : Prisma.empty}
 ), inventory AS (
 SELECT p.purchase,p.threshold,${warehouse ? sql`coalesce(b.qty,0)` : sql`p.stock`} units FROM "Product" p
 ${warehouse ? sql`LEFT JOIN (SELECT "productId",sum(qty) qty FROM lots GROUP BY 1) b ON b."productId"=p.id` : Prisma.empty}
 WHERE p."tenantId"=${t})
 SELECT coalesce(sum(purchase*units),0)::float8 AS value,count(*) FILTER (WHERE units<=threshold)::int AS low,
 (SELECT count(*)::int FROM lots WHERE expiry BETWEEN ${today}::date AND ${today}::date+warn) AS near,
 (SELECT count(*)::int FROM lots WHERE expiry<${today}::date) AS expired FROM inventory`);
  return r;
}
