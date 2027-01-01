// End-to-end check against a running server. Use a throwaway database: it creates test accounts.
// API_URL, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD come from the environment.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { io } from 'socket.io-client';

const API = process.env.API_URL || 'http://127.0.0.1:3000';
const run = Date.now();
let passed = 0;

async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {}
  if (path === '/auth/login' && res.ok) {
    assert.ok(!data.access_token);
    assert.match(res.headers.get('set-cookie'), /HttpOnly/i);
    data.access_token = res.headers.get('set-cookie').split(';')[0].split('=')[1];
  }
  return { status: res.status, data };
}
async function ok(method, path, token, body) {
  const r = await call(method, path, token, body);
  assert.ok(r.status < 300, `${method} ${path} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
const check = async (name, fn) => {
  await fn();
  passed++;
  console.log('✓', name);
};
const login = async (email, password) =>
  (await ok('POST', '/auth/login', null, { email, password })).access_token;

assert.equal(process.env.DATABASE_URL,"postgresql://postgres@127.0.0.1:55432/postgres");assert.equal(API,"http://127.0.0.1:3000");assert.equal(process.env.QA_SCALE,"1");
const owner = await login(process.env.SUPER_ADMIN_EMAIL, process.env.SUPER_ADMIN_PASSWORD);
const password = 'P@ssword1234';
async function admin(email) {
  await ok('POST', '/super-admin/admins', owner, {
    email,
    password,
    name: 'QA warehouse',
    plan: 'Basic',
    status: 'Active',
    paymentStatus: 'Paid',
    monthlyFee: 1300,
  });
  return login(email, password);
}
const token = await admin('qa' + run + '@example.test');
const get=(path)=>ok('GET',path,token)
import pg from 'pg'
const db=new pg.Client({connectionString:process.env.DATABASE_URL})
await db.connect()
try{
const t=(await db.query('SELECT id FROM "User" WHERE email=$1',['qa'+run+'@example.test'])).rows[0].id
const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Karachi'})
const range='from='+date+'&to='+date
const report=(view,options='')=>get('/distribution/analytics?'+range+'&view='+view+options)
await db.query(`INSERT INTO "Order"(id,"tenantId",seq,code,shop,salesman,total,"createdAt")
SELECT $1||'-'||n,$1,n,'I-'||n,'Shop '||n,'Rep '||n,100,now() AT TIME ZONE 'UTC' FROM generate_series(1,40)n`,[t])
await db.query(`INSERT INTO "OrderItem"(id,"orderId",name,qty,price,cost) SELECT id,id,'Rice',2,50,30 FROM "Order" WHERE "tenantId"=$1`,[t])
await db.query(`INSERT INTO "Purchase"(id,"tenantId","supplierId",date,items,"totalAmount") VALUES('p',$1,'s',$2,'[{"productName":"Rice","qty":40,"costPrice":30}]',1200)`,[t,date])
for(const key of ['stock','inactive','batches','expired','transfers','sales','invoices','products','purchases','losses','book']){
 const r=await report(key)
 console.log(key, r.rows?.[0]||r.more||!!r.book)
}
assert.deepEqual((await report('sales','&group=4')).rows[0],['Rice',80,4000,2400,1600])
assert.equal((await report('products')).rows[0][4],1200)
const first=await report('invoices'),second=await report('invoices','&page=2&revision='+first.revision)
assert.equal(new Set([...first.rows,...second.rows].map(r=>r[1])).size,30)
assert.equal((await report('invoices','&search=I-40')).rows.length,1)
const sum=await get('/reports/summary?'+range+'&staffPage=2&ordersPage=2&shopsPage=2')
assert.equal(sum.counts.orders,40)
for(const k of ['topShops','topSalesmen','recentOrders'])assert.equal(sum[k].length,10)
console.log('PASS summaries and pages')
await db.query(`INSERT INTO "StockMove"("tenantId","productId",name,previous,current,actor,reason,ref) SELECT $1,'qa','QA',n,n+1,'Test','QA',n::text FROM generate_series(1,200000)n`,[t])
await db.query(`INSERT INTO "StockLoss"("tenantId",id,"productName",qty,date,"lossValue") SELECT $1,n::text,'QA',1,$2,1 FROM generate_series(1,100000)n`,[t,date])
const lossPage=await get('/losses?page=6667')
assert.equal(lossPage.total,100000)
assert.equal(lossPage.items.length,10)
assert.equal(lossPage.stats.value,100000)
console.log('PASS legacy loss page 6667 and totals across 100000 records')
for(const [name,load] of [['200k stock',()=>get('/distribution/history?type=stock&page=4000')],['100k losses',()=>report('losses','&page=6667')]]){
 const before=performance.now()
 const result=await load()
 assert.equal(result.rows.length,name.startsWith('2')?50:10)
 assert.equal(result.more,false)
 console.log('PASS',name,'last page',Math.round(performance.now()-before),'ms')
}
}finally{await db.end()}
