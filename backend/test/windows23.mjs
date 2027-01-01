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
await db.query(`INSERT INTO "Product"(id,"tenantId",name) SELECT $1||'-p'||n,$1,'Size '||lpad(n::text,6,'0') FROM generate_series(1,100000)n`,[t])
const last=await get('/products/catalogue?page=5000')
assert.equal(last.total,100000)
assert.equal(last.items.length,20)
assert.equal(last.items.at(-1).name,'Size 100000')
assert.equal((await get('/products/catalogue?search=100000')).items.length,1)
console.log('PASS 100000 products, page 5000, bytes',Buffer.byteLength(JSON.stringify(last)))
await db.query(`INSERT INTO "Order"(id,"tenantId",seq,code,"shopId",payment,total,"createdAt")
 SELECT $1||'-o'||n,$1,n,'INV-'||n,$2,'Udaar',10.25,now() AT TIME ZONE 'UTC' - (3001-n)*interval '1 second' FROM generate_series(1,3000)n`,[t,shop.id])
const path='/shops/'+shop.id+'/account'
const view=await get(path+'?view=Unpaid&compact=1&options=1')
assert.equal(view.eligible,3075000)
assert.equal(view.options.length,20)
assert.equal(view.unpaid,3000)
assert.equal(view.bills.length,12)
const choices=await get(path+'?view=Choices&page=150')
assert.equal(choices.items.length,20)
assert.equal(choices.items.at(-1).code,'INV-3000')
assert.equal(choices.more,false)
console.log('PASS 3000 open invoices, full due in paisa',view.eligible,'option page bytes',Buffer.byteLength(JSON.stringify(choices)))
await db.query(`INSERT INTO "Supplier" ("tenantId",id,name) VALUES ($1,'v','Vendor')`,[t])
await db.query(`INSERT INTO "Purchase"("tenantId",id,"supplierId",date,"billNo","totalAmount") SELECT $1,n::text,'v',$2,'Bill-'||n,12.50 FROM generate_series(1,3000)n`,[t,date])
const base='/supplier-accounts/v?'
const supplier=await get(base+'view=Purchase&compact=1&form=payment')
assert.equal(supplier.balance,3750000)
assert.equal(supplier.options,undefined)
assert.equal((await get(base+'view=Choices&page=150')).items.length,20)
assert.equal((await get(base+'view=Choices&search=Bill-3000')).items[0].due,1250)
console.log('PASS 3000 supplier invoices, full payable in paisa',supplier.balance)
}finally{await db.end()}
