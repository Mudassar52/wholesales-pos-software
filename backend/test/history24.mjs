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
const shop=await ok('POST','/shops',token,{name:'Test shop'})
await db.query(`INSERT INTO "Order"(id,"tenantId",seq,code,"shopId",payment,total,"createdAt")
 SELECT $1||'-o'||n,$1,n,'INV-'||n,$2,'Udaar',10.25,now() AT TIME ZONE 'UTC' - (3001-n)*interval '1 second' FROM generate_series(1,3000)n`,[t,shop.id])
const path='/shops/'+shop.id+'/account'
await db.query(`INSERT INTO "Supplier" ("tenantId",id,name) VALUES ($1,'v','Vendor')`,[t])
await db.query(`INSERT INTO "Purchase"("tenantId",id,"supplierId",date,"billNo","totalAmount") SELECT $1,n::text,'v',$2,'Bill-'||n,12.50 FROM generate_series(1,3000)n`,[t,date])
const base='/supplier-accounts/v?'
async function measure(label,route,verify){
 const timings=[]
 for(const n of [1,125,250,2]){
  const before=performance.now()
  const a=await get(route+n)
  timings.push(Math.round(performance.now()-before))
  verify(a,n)
 }
 console.log('PASS',label,'first read and three further pages (ms)',timings)
}
await measure('customer',path+'?view=Ledger&l0=',(a,n)=>{
 assert.equal(a.sales.balance,3075000)
 assert.equal(a.sales.list[0].balance,(3000-(n-1)*12)*1025)
 assert.equal(a.sales.totalRows,3000)
})
await measure('supplier',base+'view=Ledger&l0=',(a,n)=>{
 assert.equal(a.balance,3750000)
 assert.equal(a.sections[0].page,n)
 assert.equal(a.sections[0].totalRows,3000)
})
const find=async()=> (await get(path+'?view=Choices&search=INV-3000')).items[0].due
assert.equal(await find(),1025)
const update='UPDATE "Order" SET total=15.50 WHERE "tenantId"=$1 AND seq=3000'
await db.query('BEGIN')
await db.query(update,[t])
assert.equal(await find(),1025)
await db.query('ROLLBACK')
assert.equal(await find(),1025)
await db.query(update,[t])
assert.equal(await find(),1550)
assert.equal((await get(path+'?view=Ledger')).sales.balance,3075525)
await db.query('UPDATE "Purchase" SET "totalAmount"=20.25 WHERE "tenantId"=$1 AND id=$2',[t,'1'])
assert.equal((await get(base+'view=Ledger')).balance,3750775)
await db.query('UPDATE "Supplier" SET "openingBalance"=10 WHERE "tenantId"=$1 AND id=$2',[t,'v'])
assert.equal((await get(base+'view=Ledger')).balance,3751775)
console.log('PASS independent writer, rollback, supplier opening and purchase invalidation')
const info=await get(path+'?view=Transaction%20History&page=250&compact=1')
assert.equal(info.history.rows[11].balance,1025)
assert.equal(info.history.balance,3075525)
const payment={kind:'payment',amount:30755.25,id:crypto.randomUUID()}
await ok('POST',path,token,payment)
assert.equal((await get(path+'?view=Ledger')).sales.balance,0)
assert.equal((await get(path+'?view=Choices')).items.length,0)
assert.equal((await call('POST',path,token,payment)).status,409)
assert.equal((await get(path+'?view=Paid&page=250')).total,3000)
console.log('PASS full allocation across 3000 invoices, refreshed paid list and duplicate rejection')
}finally{await db.end()}
