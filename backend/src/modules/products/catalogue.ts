import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { dbDate, isoDate } from '../../common/date';
const sql = Prisma.sql;
export async function catalogue(db: PrismaService, u: AuthUser, q: Record<string, string>) {
  const tenantId = u.tenantId,
    wh = q.warehouse || 'main',
    page = Number(q.page || 1),
    mode = q.mode || 'page';
  if (
    Object.values(q).some((v) => typeof v !== 'string' || v.length > 200) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 1000000 ||
    !['page', 'meta', 'scan', 'suggest', 'stock'].includes(mode)
  )
    throw new BadRequestException('Invalid product request');
  const term = (q.search || '').trim();
  const sitesAllowed = u.role === 'admin' && !u.lockedPages.includes('distribution');
  if (
    wh !== 'main' &&
    (!sitesAllowed ||
      !(await db.operation.findFirst({
        where: { tenantId, kind: 'Warehouse', id: wh },
        select: { id: true },
      })))
  )
    throw new ForbiddenException();
  const stock = sql`SELECT "productId",SUM(qty)::int n FROM "Lot" WHERE "tenantId"=${tenantId} AND warehouse=${wh} AND (expiry IS NULL OR expiry>=${dbDate(isoDate())})`;
  if (mode === 'meta') {
    const [stats] = await db.$queryRaw<any[]>(
      sql`SELECT count(*)::int total,count(*) FILTER(WHERE coalesce(l.n,0)>p.threshold)::int ready,coalesce(array_agg(distinct p.cat ORDER BY p.cat),'{}') categories FROM "Product" p LEFT JOIN (${stock} GROUP BY 1) l ON p.id=l."productId" WHERE p."tenantId"=${tenantId}`,
    );
    const sites = sitesAllowed
      ? await db.operation.findMany({
          where: { tenantId, kind: 'Warehouse' },
          orderBy: [{ stamp: 'asc' }, { id: 'asc' }],
          select: { id: true, ref: true },
        })
      : [];
    return { ...stats, sites };
  }
  const size = mode === 'scan' ? 1 : mode !== 'page' ? 8 : u.role === 'salesman' ? 16 : 20;
  const scan = mode === 'scan';
  if (scan && !term) throw new BadRequestException('Missing barcode');
  const cat = q.category && q.category !== 'all' ? sql`AND p.cat=${q.category}` : Prisma.empty;
  const names = term
    ? sql`AND (strpos(lower(p.name),lower(${term}))>0 ${mode === 'page' ? sql`OR EXISTS(SELECT 1 FROM "Barcode" b WHERE b."tenantId"=p."tenantId" AND b."productId"=p.id AND strpos(lower(b.code),lower(${term}))>0)` : Prisma.empty})`
    : Prisma.empty;
  const src = scan
    ? sql`FROM "Barcode" b JOIN "Product" p ON p."tenantId"=b."tenantId" AND p.id=b."productId" WHERE b."tenantId"=${tenantId} AND upper(b.code)=upper(${term})`
    : sql`FROM "Product" p WHERE p."tenantId"=${tenantId} ${cat} ${names}`;
  const cost = u.role === 'admin' && mode === 'stock' ? sql`,p.purchase::float8 purchase` : Prisma.empty;
  const items = await db.$queryRaw<
    any[]
  >(sql`WITH matched AS (SELECT p.id,p.name,p.cat,p.ctn,p.threshold,p.stock AS original,p.selling::float8 selling,p.wholesale::float8 wholesale ${cost} ${scan ? sql`,b.size` : Prisma.empty} ${src} ORDER BY p.name,p.id LIMIT ${size} OFFSET ${(page - 1) * size})
 SELECT m.*,coalesce(l.n,0) available,${mode === 'stock' ? sql`m.original` : sql`coalesce(l.n,0)`} stock FROM matched m LEFT JOIN (${stock} AND "productId" IN(SELECT id FROM matched) GROUP BY 1) l ON l."productId"=m.id ORDER BY m.name,m.id`);
  if (mode !== 'page') return { items };
  const [count] = await db.$queryRaw<{ total: number }[]>(sql`SELECT count(*)::int total ${src}`);
  return { items, total: count.total };
}
