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
const get = (url = '/distribution') => ok('GET', url, token);
const post = (url, data) => ok('POST', url, token, data);
const id = () => crypto.randomUUID();
const submit = async (kind, data = {}) => {
  const key = data.id || id();
  await post('/distribution', { id: key, kind, ...data });
  return key;
};
const fail = async (kind, data = {}) => {
  const r = await call('POST', '/distribution', token, { id: id(), kind, ...data });
  assert.ok([400, 403, 404, 409].includes(r.status), JSON.stringify(r));
};
const shopId = (await post('/shops', { name: 'QA shop' })).id;
const productId = (await post('/products', { name: 'Test rice', stock: 20, purchase: 60, selling: 100 })).id;
const supplierId = '1001';
await ok('PUT', '/suppliers/' + supplierId, token, { name: 'QA vendor', status: 'Active' });
const second = (await post('/products', { name: 'Tea', stock: 10, purchase: 25, selling: 40 })).id;
const warehouse = await submit('Warehouse', { name: 'East' });
const po = await submit('PO', {
  supplierId,
  productId,
  qty: 4,
  cost: 60,
  extra: [{ productId: second, qty: 6, cost: 25 }],
});
const receipt = {
  po,
  warehouse,
  productId,
  qty: 5,
  received: [
    { productId, qty: 2 },
    { productId: second, qty: 3 },
  ],
};
const bins = async () =>
  (await get('/products'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => [p.available, p.sites[0].qty]);
await check('Multi-line partial receipt and per-line limit', async () => {
  assert.deepEqual(await bins(), [
    [10, 0],
    [20, 0],
  ]);
  await submit('Receive', receipt);
  assert.deepEqual(await bins(), [
    [10, 3],
    [20, 2],
  ]);
  await fail('Receive', { ...receipt, received: [{ productId, qty: 3 }] });
  assert.equal((await get()).events.find((x) => x.kind === 'Receive').amount, 195);
});
await check('Warehouse sale, oversell, cancel', async () => {
  const sale = {
    warehouse,
    shop: 'QA shop',
    payment: 'Udaar',
    products: [{ name: 'Test rice', qty: 1, price: 100 }],
  };
  const order = await post('/orders', sale);
  assert.deepEqual(await bins(), [
    [10, 3],
    [20, 1],
  ]);
  assert.ok(
    (await call('POST', '/orders', token, { ...sale, products: [{ ...sale.products[0], qty: 2 }] })).status >=
      400,
  );
  await ok('PATCH', '/orders/' + order.id, token, { status: 'cancelled' });
  assert.deepEqual(await bins(), [
    [10, 3],
    [20, 2],
  ]);
});
await check('Sales return, undo and purchase return preserve warehouse', async () => {
  const sale = await post('/orders', {
    warehouse,
    shop: 'QA shop',
    payment: 'Udaar',
    products: [{ name: 'Test rice', qty: 1, price: 100 }],
  });
  const info = await get('/sales-returns/returnable?order=' + sale.id);
  const ret = await post('/sales-returns', {
    orderId: sale.id,
    items: [{ itemId: info.items[0].itemId, qty: 1 }],
    cashRefund: 0,
  });
  assert.deepEqual(await bins(), [
    [10, 3],
    [20, 2],
  ]);
  await ok('DELETE', '/sales-returns/' + ret.id, token);
  assert.deepEqual(await bins(), [
    [10, 3],
    [20, 1],
  ]);
  const purchaseId = (await get()).events.find((x) => x.kind === 'Receive').id;
  const date = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Karachi' });
  await ok('PUT', '/supplier-payments/return19', token, {
    supplierId,
    date,
    kind: 'return',
    amount: 25,
    purchaseId,
    line: 1,
    qty: 1,
  });
  assert.deepEqual(await bins(), [
    [10, 2],
    [20, 1],
  ]);
});
const email = 'r' + run + '@example.test';
await post('/salesman', { name: 'Field', email, password, status: 'Active' });
const staff = await login(email, password);
const sock = io(API, { auth: { token: staff }, transports: ['websocket'], reconnection: false });
try {
  await new Promise((yes, no) => {
    sock.once('connect', yes);
    sock.once('connect_error', no);
  });
  const send = (op, b = {}) => sock.timeout(5000).emitWithAck('gps', { op, ...b });
  const { sid } = (await send('start')).live;
  const point = { lat: 31, lng: 73, accuracy: 4, time: Date.now() - 8000 };
  assert.ok((await send('point', { sid, point })).live);
  assert.ok((await send('save', { sid, point, shop: shopId })).saved);
  const points = [2000, 4500, 7000].map((t, i) => ({ ...point, time: point.time + t, lat: 31 + i * 0.0001 }));
  assert.ok((await send('batch', { sid, points })).live);
  await send('batch', { sid, points });
  assert.ok((await send('point', { sid, point: { ...point, time: Date.now(), accuracy: 200 } })).error);
  await send('stop', { sid });
  const who = (await get('/salesman'))[0].id;
  const path = '/tracking/history/' + who;
  const h = await get(path);
  assert.equal(h.count, 4);
  assert.ok(h.sessions[0].endedAt);
  assert.ok(h.events.length);
  assert.equal((await call('GET', path, staff)).status, 403);
  assert.equal((await call('GET', path, await admin('b' + email))).status, 404);
  assert.equal((await call('GET', path + '?page=-1', token)).status, 400);
  console.log('PASS batch, duplicates, history after stop, proximity, permissions and tenant isolation');
} finally {
  sock.disconnect();
}
// Opt-in synthetic load fixture restricted to the disposable loopback database.
if (process.env.QA_SCALE === '1') {
  assert.equal(process.env.DATABASE_URL, 'postgresql://postgres@127.0.0.1:55432/postgres');
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const who = (await get('/salesman'))[0].id;
    const stamp = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Karachi' });
    const ref = id();
    await client.query(
      `INSERT INTO "TrackingSession" (id,"tenantId","salesmanId","startedAt","lastUpdateAt","endedAt",status)
      SELECT $1,"tenantId",id,$3::date-interval '5 hours',$3::date+interval '18 hours',$3::date+interval '18 hours','stopped' FROM "User" WHERE id=$2`,
      [ref, who, stamp],
    );
    await client.query(
      `INSERT INTO "TrackingLocation" ("tenantId","salesmanId","sessionId",lat,lng,accuracy,"clientAt",meters,segment,shops)
      SELECT "tenantId","salesmanId",id,31,73,6,"startedAt"+n*interval '5 seconds',0,0,ARRAY[]::text[] FROM "TrackingSession", generate_series(0,15999) n WHERE id=$1`,
      [ref],
    );
    const history = await get('/tracking/history/' + who + '?date=' + stamp + '&page=1');
    assert.equal(history.count, 16000);
    assert.equal(history.points.length, 300);
    assert.equal(history.events[0].seconds, 79995);
    const last = await get('/tracking/history/' + who + '?date=' + stamp + '&page=54');
    assert.equal(last.points.length, 100);
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Karachi' });
    const url = '/distribution/reports?from=' + today + '&to=' + today;
    const report = await get(url + '&page=1');
    assert.equal(report.more, false);
    assert.ok(report.purchases.length);
    assert.equal((await call('GET', url + '&page=2&revision=bad', token)).status, 400);
    console.log('PASS 16000 fixes, stationary time, history pages and report version guard');
    const {PrismaService}=await import('../dist/common/prisma.service.js')
    const {Archive}=await import('../dist/modules/tracking/tracking.module.js')
    const db=new PrismaService()
    try{
      const old=id()
      await client.query(`INSERT INTO "TrackingSession" (id,"tenantId","salesmanId","startedAt","lastUpdateAt","endedAt",status)
        SELECT $1,"tenantId",id,now()-interval '500 days',now()-interval '500 days',now()-interval '500 days','stopped' FROM "User" WHERE id=$2`,[old,who])
      await client.query(`INSERT INTO "TrackingLocation" ("tenantId","salesmanId","sessionId",lat,lng,accuracy,"clientAt",meters,segment,shops)
        SELECT "tenantId","salesmanId",id,31,73,6,"startedAt",0,0,ARRAY[]::text[] FROM "TrackingSession" WHERE id=$1`,[old])
      await new Archive(db).clean()
      assert.equal(await db.trackingLocation.count({where:{sessionId:old}}),0)
      assert.equal(await db.trackingSession.count({where:{id:old}}),0)
      assert.equal(await db.trackingLocation.count({where:{sessionId:ref}}),16000)
      assert.equal((await get('/shops'))[0].latitude,31)
      console.log('PASS retention cleanup preserves recent samples and permanent shop pin')
    }finally{await db.$disconnect()}
  } finally {
    await client.end();
  }
}
