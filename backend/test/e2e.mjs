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

let sa, admin, admin2, sales, adminId, admin2Id, rice, shop, order;
const PASS = 'secret123';

await check('super admin login, wrong password and anonymous rejected', async () => {
  sa = await login(process.env.SUPER_ADMIN_EMAIL, process.env.SUPER_ADMIN_PASSWORD);
  assert.equal(
    (await call('POST', '/auth/login', null, { email: process.env.SUPER_ADMIN_EMAIL, password: 'nope' }))
      .status,
    401,
  );
  assert.equal((await call('GET', '/products')).status, 401);
});

await check('create two shop accounts + payment record', async () => {
  const mk = (n) =>
    ok('POST', '/super-admin/admins', sa, {
      name: `Shop ${n}`,
      email: `a${n}.${run}@t.pk`,
      password: PASS,
      plan: 'Basic',
      monthlyFee: 1500,
      status: 'Active',
      paymentStatus: 'Paid',
      paymentMethod: 'Cash',
    });
  adminId = (await mk(1)).id;
  admin2Id = (await mk(2)).id;
  admin = await login(`a1.${run}@t.pk`, PASS);
  admin2 = await login(`a2.${run}@t.pk`, PASS);
  const pay = await ok('GET', '/super-admin/payments?search=Shop', sa);
  assert.ok(pay.total >= 2);
  const list = await ok('GET', '/super-admin/admins?limit=100', sa);
  assert.ok(list.counts.Active >= 2 && !('passwordHash' in list.data[0]));
  await ok('GET', '/super-admin/stats', sa);
  await ok('GET', '/super-admin/revenue', sa);
  assert.equal((await call('GET', '/super-admin/stats', admin)).status, 403);
});

await check('products, duplicate name, validation, tenant isolation', async () => {
  rice = await ok('POST', '/products', admin, {
    name: 'Rice 5kg',
    cat: 'Rice',
    purchase: 800,
    selling: 1000,
    wholesale: 900,
    stock: 20,
    threshold: 5,
    ctn: 4,
  });
  assert.equal((await call('POST', '/products', admin, { name: 'rice 5kg' })).status, 409);
  assert.equal((await call('POST', '/products', admin, { name: 'x', stock: -1 })).status, 400);
  assert.equal((await ok('GET', '/products', admin2)).length, 0);
  assert.equal((await call('PATCH', `/products/${rice.id}`, admin2, { stock: 0 })).status, 404);
  assert.equal((await ok('GET', '/products?filter=low', admin)).length, 0);
});

await check('order taker sees no cost price and cannot open admin APIs', async () => {
  shop = await ok('POST', '/shops', admin, { name: 'Ali Store', owner: 'Ali', city: 'Okara' });
  await ok('POST', '/salesman', admin, {
    name: 'Taker',
    email: `s.${run}@t.pk`,
    password: PASS,
    status: 'Active',
  });
  sales = await login(`s.${run}@t.pk`, PASS);
  assert.equal((await ok('GET', '/products', sales))[0].purchase, undefined);
  for (const p of ['/udhar', '/expenses', '/salesman', '/reports/summary'])
    assert.equal((await call('GET', p, sales)).status, 403, p);
});

const stock = async () => (await ok('GET', '/products', admin))[0].stock;
const udhar = () => ok('GET', '/udhar', admin);

await check('salesman order: server price, stock deducted, udhar created, admin notified live', async () => {
  const socket = io(API, { auth: { token: admin }, transports: ['websocket'] });
  await new Promise((res, rej) => {
    socket.on('connect', res);
    socket.on('connect_error', rej);
  });
  const event = new Promise((res) => socket.on('data-changed', res));
  order = await ok('POST', '/orders', sales, {
    shop: 'Ali Store',
    customer: 'Ali',
    payment: 'Udaar',
    advance: 500,
    status: 'completed',
    products: [{ name: 'Rice 5kg', qty: 2, price: 1 }],
  });
  assert.ok((await event).tags.includes('Order'));
  socket.disconnect();
  assert.equal(order.total, 1800);
  assert.equal(order.status, 'pending');
  assert.equal((await call('PATCH','/products/'+rice.id,admin,{expectedStock:20,stock:22})).status,409)
  assert.equal(await stock(), 18);
  assert.equal((await udhar())[0].udharAmt, 1300);
  assert.equal((await ok('GET', '/orders', admin))[0].salesmanName, 'Taker');
});

await check('socket without token is refused', async () => {
  const socket = io(API, { transports: ['websocket'], reconnection: false });
  await new Promise((res, rej) => {
    socket.on('connect_error', res);
    socket.on('connect', () => rej(new Error('connected')));
  });
  socket.disconnect();
});

await check('edit, oversell, cancel, restore and delete keep stock + ledger right', async () => {
  await ok('PATCH', `/orders/${order.id}`, admin, { products: [{ name: 'Rice 5kg', qty: 5, price: 900 }] });
  assert.equal(await stock(), 15);
  assert.equal((await udhar())[0].udharAmt, 4000);
  assert.equal(
    (
      await call('PATCH', `/orders/${order.id}`, admin, {
        products: [{ name: 'Rice 5kg', qty: 999, price: 900 }],
      })
    ).status,
    400,
  );
  assert.equal(await stock(), 15);
  await ok('PATCH', `/orders/${order.id}`, admin, { status: 'cancelled' });
  assert.equal(await stock(), 20);
  assert.equal((await udhar()).length, 0);
  await ok('PATCH', `/orders/${order.id}`, admin, { status: 'approved' });
  assert.equal(await stock(), 15);
  assert.equal((await call('DELETE', `/orders/${order.id}`, sales)).status, 403);
  await ok('DELETE', `/orders/${order.id}`, admin);
  assert.equal(await stock(), 20);
  assert.equal((await udhar()).length, 0);
});

await check('parallel orders cannot oversell and get unique numbers', async () => {
  const sale = () =>
    call('POST', '/orders', admin, {
      payment: 'Paid',
      status: 'completed',
      products: [{ name: 'Rice 5kg', qty: 8, price: 1000 }],
    });
  const results = await Promise.all([sale(), sale(), sale()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 201, 400]);
  assert.equal(await stock(), 4);
});

await check('manual udhar + payment entries', async () => {
  await ok('POST', '/udhar', admin, {
    customerId: shop.id,
    date: '2026-12-27',
    type: 'udhar',
    total: 1000,
    udharAmt: 1000,
    products: [{ name: 'Old', qty: 1, price: 1000 }],
  });
  const pay = await ok('POST', '/udhar', admin, {
    customerId: shop.id,
    date: '2026-12-27',
    type: 'payment',
    udharAmt: -400,
    relatedEntryId: null,
  });
  await ok('PATCH', `/udhar/${pay.id}`, admin, { udharAmt: -500 });
  assert.equal(
    (await udhar()).reduce((s, e) => s + e.udharAmt, 0),
    500,
  );
  await ok('DELETE', `/udhar/${pay.id}`, admin);
});

await check('suppliers, purchases, payments, expenses, returns, losses, categories', async () => {
  const bodies = {
    suppliers: { name: 'Habib', openingBalance: 100 },
    purchases: {
      supplierId: 1,
      date: '2026-12-27',
      items: [{ productId: rice.id, qty: 1, costPrice: 800 }],
      totalAmount: 800,
      paidAmount: 0,
    },
    'supplier-payments': { supplierId: 1, amount: 50, date: '2026-12-27' },
    expenses: { title: 'Rent', amount: 5000, date: '2026-12-27' },
    returns: { productName: 'Rice 5kg', qty: 1, date: '27/12/2026' },
    losses: { productName: 'Rice 5kg', qty: 1, date: new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Karachi'}), unitCost: 800, lossValue: 800 },
  };
  const fixture=Date.now()
  for (const [name, body] of Object.entries(bodies)) {
    const id=fixture; if(body.supplierId)body.supplierId=fixture;
    await ok('PUT', `/${name}/${id}`, admin, { id, ...body });
    await ok('PUT', `/${name}/${id}`, admin, { id, ...body });
    const rows = await ok('GET', `/${name}`, admin);
    assert.equal(rows.length, 1, name);
    assert.equal(rows[0].id, id, name);
    assert.equal((await ok('GET', `/${name}`, admin2)).length, 0, name);
    }
  for(const name of Object.keys(bodies).reverse())if(name!=='losses')await ok('DELETE','/'+name+'/'+fixture,admin)
  await ok('POST', '/categories', admin, { name: 'Custom' });
  assert.deepEqual(await ok('GET', '/categories', admin), ['Custom']);
  await ok('DELETE', '/categories/Custom', admin);
});

await check('dashboard and reports numbers', async () => {
  const d = await ok('GET', '/dashboard/stats', admin);
  assert.equal(d.periodData.daily.sales, '16,000');
  assert.equal(d.periodData.daily.profit, '3,200');
  assert.equal(d.periodData.daily.loss, '800');
  assert.equal(d.recentOrders.length, 2);
  const perf=await ok('GET','/dashboard/performance?period=daily',admin)
  assert.equal(perf.totals.sales,16000)
  assert.equal(perf.points[0].profit,2400)
  const custom=await ok('GET','/dashboard/performance?period=custom&from='+perf.from+'&to='+perf.to,admin)
  assert.deepEqual(custom,perf)
  assert.equal((await call('GET','/dashboard/performance?period=custom&from=2026-02-31',admin)).status,400)
  assert.equal((await ok('GET','/dashboard/performance?period=all',admin2)).totals.sales,0)
  const r = await ok('GET', '/reports/summary', admin);
  assert.equal(r.stats.totalRevenue, 16000);
  assert.equal(r.stats.totalProfit, 3200);
  assert.equal(r.monthlyRevenue.length, 12);
});

await check('settings, branding and profile', async () => {
  await ok('POST', '/business-settings', admin, { businessName: 'A1 Traders', invoiceTax: 17, evil: 'x' });
  const s = await ok('GET', '/business-settings', admin);
  assert.equal(s.businessName, 'A1 Traders');
  assert.equal(s.evil, undefined);
  await ok('PATCH', '/auth/profile', admin, { name: 'Renamed', phone: '0300', role: 'super-admin' });
  assert.equal((await ok('GET', '/auth/profile', admin)).role, 'admin');
  await ok('POST', '/platform-settings', sa, { brandName: 'MyBrand' });
  assert.equal((await ok('GET', '/platform-settings')).brandName, 'MyBrand');
});

await check('public booking, super admin manages it', async () => {
  await ok('POST', '/bookings', null, { name: 'Lead', phone: '03001234567' });
  const [b] = await ok('GET', '/bookings', sa);
  await ok('PATCH', `/bookings/${b.id}`, sa, { status: 'contacted' });
  await ok('DELETE', `/bookings/${b.id}`, sa);
  assert.equal((await call('GET', '/bookings', admin)).status, 403);
});

await check('books balance to the paisa and follow every event', async () => {
  const books = () => ok('GET', '/accounting/statements?from=2020-01-01', admin);
  const balanced = (b) => {
    assert.equal(b.totals.debit, b.totals.credit);
    assert.equal(b.balanceSheet.assets, b.balanceSheet.liabilitiesAndEquity);
  };
  assert.equal((await call('POST','/business-settings',admin,{openingStock:'NaN'})).status,400);
  await Promise.all([ok('POST','/business-settings',admin,{openingCash:1000}),ok('POST','/business-settings',admin,{openingStock:500})]);
  const settings=await ok('GET','/business-settings',admin)
  assert.equal(settings.openingCash,1000)
  assert.equal(settings.openingStock,500)
  const before = await books();
  balanced(before);
  await ok('PUT', '/expenses/901', admin, { title: 'Tea', amount: 0.3, date: '2026-01-02' });
  await ok('PUT', '/suppliers/902', admin, { name: 'S', openingBalance: 250 });
  await ok('PUT', '/purchases/903', admin, {
    supplierId: '902',
    date: '2026-01-02',
    totalAmount: 100.1,
    paidAmount: 40,
  });
  await ok('PUT', '/supplier-payments/904', admin, { supplierId: '902', date: '2026-01-02', amount: 50 });
  const after = await books();
  balanced(after);
  const d = (k) => Math.round((after.balanceSheet[k] - before.balanceSheet[k]) * 100) / 100;
  assert.equal(d('cash'), -90.3);
  assert.equal(d('inventory'), 100.1);
  assert.equal(d('payable'), 260.1);
  assert.equal(after.profitLoss.sales, 17000); // 16,000 orders + 1,000 manual udhar bill
  await ok('POST', '/udhar', admin, {
    customerId: shop.id,
    date: '2026-01-03',
    type: 'udhar',
    total: 700,
    udharAmt: 700,
    products: [{ name: 'old', qty: 1, price: 700, ctn: 'OLD_UDHAR' }],
  });
  const withOld = await books();
  balanced(withOld);
  assert.equal(withOld.profitLoss.sales, 17000);
  assert.equal((await call('GET', '/accounting/statements', sales)).status, 403);
});

await check('udhar summary gives the same balance as the full ledger', async () => {
  const add = (l) => l.reduce((s, e) => s + e.udharAmt, 0);
  const full = await udhar();
  assert.equal(add(await ok('GET', '/udhar?view=summary', admin)), add(full));
  assert.equal(
    add(await ok('GET', `/udhar?customerId=${shop.id}`, admin)),
    add(full.filter((e) => e.customerId === shop.id)),
  );
});

await check('stored order cost/profit follow the items', async () => {
  const s = await ok('GET', '/reports/summary?from=2020-01-01', admin);
  const orders = await ok('GET', '/orders', admin);
  const expected = orders
    .filter((o) => o.status !== 'cancelled')
    .flatMap((o) => o.products)
    .reduce((t, p) => t + (p.cost > 0 ? (p.price - p.cost) * p.qty : 0), 0);
  assert.equal(s.stats.totalProfit, Math.round(expected));
});

await check('password reset by emailed code', async () => {
  let mail = '';
  const server = createServer((req, res) => {
    req.on('data', (c) => (mail += c));
    req.on('end', () => res.end('{}'));
  }).listen(3999);
  const email = `s.${run}@t.pk`;
  assert.equal(
    (await call('POST', '/auth/forgot-password', null, { email: `nobody.${run}@t.pk` })).status,
    200,
  );
  await ok('POST', '/auth/forgot-password', null, { email });
  await new Promise((r) => setTimeout(r, 500));
  const code = JSON.parse(mail).textContent.match(/\d{6}/)[0];
  assert.equal(
    (await call('POST', '/auth/reset-password', null, { email, code: '000000', password: 'newpass123' }))
      .status,
    400,
  );
  await ok('POST', '/auth/reset-password', null, { email, code, password: 'newpass123' });
  assert.equal((await call('GET', '/products', sales)).status, 401); // old sessions end
  assert.equal(
    (await call('POST', '/auth/reset-password', null, { email, code, password: 'again12345' })).status,
    400,
  );
  sales = await login(email, 'newpass123');
  server.close();
});

await check('returns and losses move stock with the record, exactly once', async () => {
  const before = await stock();
  const put = (path, id, body) =>
    call('PUT', `/${path}/${id}`, admin, { date: '02/01/2026', productName: 'Rice 5kg', ...body });
  await put('returns', 7001, { qty: 3 });
  await put('returns', 7001, { qty: 3 }); // retry is harmless
  assert.equal(await stock(), before + 3);
  const originalCost=Number((await ok('GET','/products',admin))[0].purchase);
  assert.equal((await put('losses',7005,{qty:1.2})).status,400);
  assert.equal((await put('returns',7006,{qty:1.5})).status,400);
  await put('losses',7005,{qty:2,unitCost:1,lossValue:1});
  await put('losses',7005,{qty:2,unitCost:3,lossValue:6});
  assert.equal((await put('losses',7005,{qty:3})).status,400);
  const loss=(await ok('GET','/losses',admin)).find(l=>l.id===7005);
  assert.equal(Number(loss.lossValue),originalCost*2);
  assert.equal(await stock(),before+1);
  await Promise.all([1,2].map(()=>ok('DELETE','/losses/7005',admin)));
  assert.equal(await stock(),before+3);
  await put('losses', 7002, { qty: 2 });
  assert.equal(await stock(), before + 1);
  assert.equal((await put('losses', 7003, { qty: 9999 })).status, 400);
  assert.equal(
    (await ok('GET', '/losses', admin)).some((l) => l.id === 7003),
    false,
  ); // nothing half-saved
  assert.equal(
    (
      await call('PUT', '/returns/7004?import=1', admin, {
        qty: 5,
        productName: 'Rice 5kg',
        date: '2026-01-02',
      })
    ).status,
    200,
  );
  assert.equal(await stock(), before + 1); // imported history never moves stock
});

await check('customer return: partial quantities, cash + ledger split, books, locks and undo', async () => {
  const s2 = await ok('POST', '/shops', admin, { name: 'Return Store' });
  const inv = await ok('POST', '/orders', admin, {
    shop: 'Return Store',
    payment: 'Udaar',
    advance: 1000,
    status: 'completed',
    products: [{ name: 'Rice 5kg', qty: 3, price: 1000 }],
  });
  const balance = async () =>
    (await ok('GET', `/udhar?customerId=${s2.id}`, admin)).reduce((t, e) => t + e.udharAmt, 0);
  const books = () => ok('GET', '/accounting/statements?from=2020-01-01', admin);
  const [stock0, bal0, b0] = [await stock(), await balance(), await books()];
  const info = await ok('GET', `/sales-returns/returnable?order=${inv.id}`, admin);
  assert.equal(info.items[0].available, 3);
  assert.equal(info.balance, 2000);
  const item = info.items[0].itemId;
  const send = (qty, cashRefund) =>
    call('POST', '/sales-returns', admin, { orderId: inv.id, items: [{ itemId: item, qty }], cashRefund });
  assert.equal((await send(4, 0)).status, 400);
  assert.equal((await send(1, 1500)).status, 400);
  const ret = (await send(2, 500)).data; // 2000 back: 500 cash, 1500 off the udhar
  assert.equal(ret.total, 2000);
  assert.equal(ret.credit, 1500);
  assert.equal(await stock(), stock0 + 2);
  assert.equal(await balance(), bal0 - 1500);
  assert.equal((await send(2, 0)).status, 400); // only 1 left
  await new Promise((r) => setTimeout(r, 100));
  const b1 = await books();
  assert.equal(b1.totals.debit, b1.totals.credit);
  assert.equal(b1.balanceSheet.assets, b1.balanceSheet.liabilitiesAndEquity);
  assert.equal(b1.balanceSheet.cash - b0.balanceSheet.cash, -500);
  assert.equal(b1.balanceSheet.receivable - b0.balanceSheet.receivable, -1500);
  assert.equal(b0.profitLoss.sales - b1.profitLoss.sales, 2000);
  assert.equal((await ok('GET', '/orders', admin)).find((o) => o.id === inv.id).baki, 500);
  assert.equal((await call('DELETE', `/orders/${inv.id}`, admin)).status, 409);
  assert.equal((await call('PATCH', `/orders/${inv.id}`, admin, { status: 'cancelled' })).status, 409);
  assert.equal((await call('DELETE', `/udhar/ret_${ret.code}`, admin)).status, 400);
  const second = (await send(1, 0)).data; // 1000 to the ledger while only 500 is owed
  assert.equal(await balance(), 0);
  assert.equal((await ok('GET','/shops/'+s2.id+'/account',admin)).advances.balance,50000);
  await ok('DELETE', `/sales-returns/${second.id}`, admin);
  await ok('DELETE', `/sales-returns/${ret.id}`, admin);
  assert.equal(await stock(), stock0);
  assert.equal(await balance(), bal0);
  await ok('DELETE', `/orders/${inv.id}`, admin);
  assert.equal((await call('GET', '/sales-returns', sales)).status, 403);
});

await check('GPS cookie sockets, concurrent capture, isolation, resume and stop', async () => {
  const clients = [];
  async function connect(token) {
    const s = io(API, {
      extraHeaders: { cookie: 'pos_session=' + token },
      transports: ['websocket'],
      reconnection: false,
    });
    clients.push(s);
    await new Promise((yes, no) => {
      s.once('connect', yes);
      s.once('connect_error', no);
    });
    return async (op, p = {}) => s.timeout(4000).emitWithAck('gps', { op, ...p });
  }
  try {
    const owner = await connect(admin),
      worker = await connect(sales),
      other = await connect(admin2);
    const store = await ok('POST', '/shops', admin, { name: 'GPS QA' });
    assert.equal(store.latitude, null);
    await ok('POST', '/salesman', admin, { name: 'Second', email: 'two' + run + '@t.pk', password: PASS });
    const second = await connect(await login('two' + run + '@t.pk', PASS));
    assert.ok((await worker('list')).error);
    assert.ok((await owner('start')).error);
    await owner('list');
    const a = (await worker('start')).live,
      b = (await second('start')).live;
    assert.ok(a.sid !== b.sid);
    const point = { lat: 31, lng: 73, accuracy: 4, time: Date.now() - 6000, speed: 0 };
    assert.ok((await worker('point', { sid: a.sid, point: { ...point, lat: 95 } })).error);
    for (const [send, sid] of [
      [worker, a.sid],
      [second, b.sid],
    ])
      assert.ok((await send('point', { sid, point })).live);
    const changed = new Promise((resolve) => clients[0].once('data-changed', resolve));
    const capture = (send, sid) => send('save', { sid, shop: store.id, point });
    const results = await Promise.all([capture(worker, a.sid), capture(second, b.sid)]);
    assert.equal(results.filter((x) => x.saved).length, 1);
    assert.ok((await changed).tags.includes('Shop'));
    assert.ok((await capture(worker, a.sid)).error);
    assert.equal((await call('PATCH', '/shops/' + store.id, sales, { latitude: 12 })).status, 403);
    assert.equal(
      (await ok('PATCH', '/shops/' + store.id, admin, { radius: 120, latitude: 12 })).latitude,
      31,
    );
    assert.equal((await other('list')).staff.length, 0);
    const entered = await worker('point', { sid: a.sid, point: { ...point, time: Date.now() - 3500 } });
    assert.ok(entered.live.inside.includes(store.id));
    const left = await worker('point', { sid: a.sid, point: { ...point, lat: 31.00125, time: Date.now() } });
    assert.ok(!left.live.inside.length && left.live.distance > 130);
    clients[1].disconnect();
    const resumed = await connect(sales),
      current = (await resumed('resume')).live;
    assert.equal(current.sid, a.sid);
    assert.ok(current.segment > 0);
    const list = (await owner('list')).staff;
    assert.equal(list.filter((x) => x.live).length, 2);
    assert.ok(!('trail' in list[0].live));
    await resumed('stop', { sid: a.sid });
    assert.equal((await resumed('resume')).live, null);
    assert.ok((await resumed('point', { sid: a.sid, point })).error);
    await second('stop', { sid: b.sid });
    assert.equal((await owner('list')).staff.filter((x) => x.live).length, 0);
    assert.equal((await ok('GET', '/shops', admin)).find((x) => x.id === store.id).latitude, 31);
  } finally {
    clients.forEach((s) => s.disconnect());
  }
});
await check('GPS expiry, immutable database pin and cookie CSRF', async () => {
  const { default: Redis } = await import('ioredis');
  const { default: pg } = await import('pg');
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  const redis = new Redis(process.env.GPS_REDIS_URL || process.env.REDIS_URL);
  const socket = io(API, { extraHeaders: { cookie: 'pos_session=' + sales }, transports: ['websocket'] });
  try {
    await db.connect();
    const id = (await ok('GET', '/auth/profile', sales)).id;
    const key = 'live:' + adminId + ':' + id;
    const emit = (op, b = {}) => socket.timeout(5000).emitWithAck('gps', { op, ...b });
    const a = await emit('start');
    const sid = a.live.sid;
    await emit('point', { sid, point: { lat: 31, lng: 73, accuracy: 4, time: Date.now() } });
    const raw = JSON.parse(await redis.get(key));
    assert.ok(raw.point && !raw.trail && !raw.history);
    assert.ok((await redis.pttl(key)) > 0);
    await redis.pexpire(key, 50);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await emit('resume')).live, null);
    await assert.rejects(
      db.query('UPDATE "Shop" SET latitude=25 WHERE "tenantId"=$1 AND name=$2', [adminId, 'GPS QA']),
      /Already Saved/,
    );
    const request = await fetch(API + '/auth/logout', {
      method: 'POST',
      headers: { cookie: 'pos_session=' + sales },
    });
    assert.equal(request.status, 403);
    const replay = await fetch(API + '/auth/profile', { headers: { cookie: 'pos_session=' + sales } });
    assert.equal(replay.status, 200);
  } finally {
    socket.disconnect();
    redis.disconnect();
    await db.end();
  }
});
await check('journal validation, close, equity roll and backdate lock', async () => {
  const entry = {
    id: crypto.randomUUID(),
    date: '2020-02-29',
    dr: 'cash',
    cr: 'sales',
    amount: 51.25,
    memo: 'QA',
  };
  assert.equal((await call('POST', '/accounting/journal', admin2, { ...entry, dr: 'sales' })).status, 400);
  await ok('POST', '/accounting/journal', admin2, entry);
  await ok('POST', '/accounting/close', admin2, { date: '2020-12-31', confirm: '2020-12-31' });
  const stmt = await ok('GET', '/accounting/statements?from=2020-01-01&to=2020-12-31', admin2);
  assert.equal(stmt.profitLoss.net, 51.25);
  assert.equal(stmt.balanceSheet.opening, 51.25);
  assert.ok(
    (await call('PUT', '/expenses/456', admin2, { title: 'closed', date: entry.date, amount: 1 })).status >=
      400,
  );
  assert.ok((await ok('GET', '/accounting/books', admin2)).audit.length);
});
await check('Customer account: deposits, partial refunds, concurrent balance guard, order allocations and accounting',async()=>{
 const s=await ok('POST','/shops',admin,{name:'Ledger QA'})
 const path='/shops/'+s.id+'/account'
 const read=()=>ok('GET',path,admin)
 const post=(kind,amount,key,id=crypto.randomUUID())=>ok('POST',path,admin,{id,kind,amount,key})
 const books=()=>ok('GET','/accounting/statements?from=2020-01-01',admin)
 assert.equal((await call('GET',path,sales)).status,403)
 assert.equal((await call('GET',path,admin2)).status,404)
 const before=await books()
 const uuid=crypto.randomUUID()
 await post('deposit',1350,undefined,uuid)
 assert.equal((await call('POST',path,admin,{id:uuid,kind:'deposit',amount:1350})).status,409)
 const refund=()=>call('POST',path,admin,{id:crypto.randomUUID(),kind:'refund',amount:800})
 assert.equal((await Promise.all([refund(),refund()])).filter(r=>r.status===201).length,1)
 await post('refund',50)
 await post('deposit',350)
 const held=await books()
 assert.equal(held.balanceSheet.advances-before.balanceSheet.advances,850)
 assert.equal(held.balanceSheet.cash-before.balanceSheet.cash,850)
 assert.equal(held.profitLoss.net,before.profitLoss.net)
 const sale=price=>ok('POST','/orders',admin,{shop:s.name,payment:'Udaar',status:'completed',products:[{name:'Rice 5kg',qty:1,price}]})
 const first=await sale(1080)
 await post('use',850,'sync_'+first.id)
 assert.equal((await read()).sales.balance,23000)
 await sale(2940)
 await post('payment',3170)
 const acc=await read()
 assert.equal(acc.sales.balance,0);assert.equal(acc.advances.balance,0)
 assert.equal(acc.sales.billed,402000);assert.equal(acc.sales.received,402000)
 assert.deepEqual(acc.payments.list[0].allocations.map(x=>x.value),[23000,294000])
 assert.ok(acc.bills.every(x=>!x.due))
 const after=await books()
 assert.equal(after.balanceSheet.cash-before.balanceSheet.cash,4020)
 assert.equal(after.balanceSheet.receivable,before.balanceSheet.receivable)
 assert.equal(after.balanceSheet.advances,before.balanceSheet.advances)
 assert.equal(after.totals.debit,after.totals.credit)
 assert.equal((await call('DELETE','/orders/'+first.id,admin)).status,409)
 assert.equal((await call('POST',path,admin,{id:crypto.randomUUID(),kind:'refund',amount:1})).status,400)
 const info=await ok('GET','/sales-returns/returnable?order='+first.id,admin)
 const returned=await ok('POST','/sales-returns',admin,{orderId:first.id,items:[{itemId:info.items[0].itemId,qty:1}],cashRefund:230})
 const result=await read()
 assert.equal(result.advances.balance,85000)
 assert.equal(result.sales.balance,0)
 assert.equal(result.sales.billed,294000)
 await post('refund',850)
 assert.equal((await call('DELETE','/sales-returns/'+returned.id,admin)).status,400)
 const old=await ok('POST','/udhar',admin,{customerId:s.id,date:'2026-12-01',type:'udhar',total:5000,udharAmt:5000,products:[{name:'Old',ctn:'OLD_UDHAR',price:5000,qty:1}]})
 await post('deposit',500);await post('use',500,old.id)
 assert.equal((await read()).sales.balance,450000)
 assert.equal((await call('DELETE','/udhar/'+old.id,admin)).status,409)
})
await check('Supplier advance, allocation, return, quantity, concurrent payment and double entry',async()=>{
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Karachi'})
 const supplierId='sup12'
 const put=(path,data)=>ok('PUT',path,admin,data)
 const account=()=>ok('GET','/supplier-accounts/'+supplierId,admin)
 const books=()=>ok('GET','/accounting/statements?from=2020-01-01',admin)
 const stats=async()=>(await ok('GET','/dashboard/stats',admin)).periodData.daily
 const before=await books(),dash=await stats()
 const product=await ok('POST','/products',admin,{name:'Soap12',stock:0,purchase:100,selling:125})
 await put('/suppliers/'+supplierId,{name:'Test supplier'})
 const pay=(id,kind,amount,more={})=>put('/supplier-payments/'+id,{supplierId,date,kind,amount,...more})
 await pay('opening12','opening',500)
 await pay('adv12','advance',850)
 const buy=(id,qty,costPrice=100)=>put('/purchases/'+id,{supplierId,date,items:[{productId:product.id,qty,costPrice}],totalAmount:qty*costPrice,paidAmount:0})
 await buy('p12',10)
 assert.equal((await call('DELETE','/products/'+product.id,admin)).status,409)
 assert.equal((await account()).due.p12,15000)
 await pay('pay12','payment',150,{purchaseId:'p12'})
 await pay('ret12','return',300,{purchaseId:'p12',line:0,qty:3})
 assert.equal((await account()).advance,30000)
 assert.equal((await call('DELETE','/purchases/p12',admin)).status,400)
 assert.equal((await call('PUT','/supplier-payments/too',admin,{supplierId,date,kind:'return',amount:800,purchaseId:'p12',line:0,qty:8})).status,400)
 assert.equal((await call('DELETE','/supplier-payments/pay12',admin)).status,400)
 await buy('p13',4)
 assert.equal((await account()).due.p13,10000)
 const post=id=>call('PUT','/supplier-payments/'+id,admin,{supplierId,date,amount:100,purchaseId:'p13'})
 assert.equal((await Promise.all([post('once'),post('twice')])).filter(x=>x.status===200).length,1)
 assert.equal((await account()).balance,50000)
 await pay('old12','payment',500,{purchaseId:'OLD'})
 await buy('older',2,111);await buy('newer',2,145);await buy('older',1,112)
 const price=async()=>Number((await ok('GET','/products',admin)).find(i=>i.id===product.id).purchase)
 assert.equal(await price(),145)
 await ok('DELETE','/purchases/newer',admin);assert.equal(await price(),112)
 await buy('newest',1,150);await ok('DELETE','/purchases/older',admin)
 await ok('DELETE','/purchases/newest',admin);assert.equal(await price(),100)
 await buy('p14',3,110);await buy('p14',2,120);await ok('DELETE','/purchases/p14',admin)
 const after=await books(),d=await stats()
 assert.equal(after.balanceSheet.cash-before.balanceSheet.cash,-1600)
 assert.equal(after.balanceSheet.inventory-before.balanceSheet.inventory,1100)
 assert.equal(after.balanceSheet.supplierAdvances,0)
 assert.equal(after.balanceSheet.payable,before.balanceSheet.payable)
 assert.equal(after.balanceSheet.assets,after.balanceSheet.liabilitiesAndEquity)
 assert.equal(d.valuation-dash.valuation,1100)
 assert.equal(d.valuation,after.balanceSheet.inventory)
 await ok('PATCH','/products/'+product.id,admin,{purchase:135.25})
 const repriced=await stats()
 assert.equal(repriced.valuation,after.balanceSheet.inventory)
 assert.equal(repriced.currentCostEstimate-d.currentCostEstimate,387.75)
 assert.equal(d.payable,dash.payable)
 assert.equal((await call('GET','/supplier-accounts/'+supplierId,admin2)).status,404)
})
await check('Customer opening balances and selected multiple invoices',async()=>{
 const s=await ok('POST','/shops',admin,{name:'Old customer'})
 const path='/shops/'+s.id+'/account'
 const post=(kind,amount,keys)=>ok('POST',path,admin,{kind,amount,keys,id:crypto.randomUUID()})
 const read=()=>ok('GET',path,admin)
 for(const v of [500,600,700])await post('opening',v)
 const a=await read()
 await post('payment',1200,[a.bills[0].key,a.bills[2].key])
 const result=await read()
 assert.deepEqual(result.bills.map(b=>b.due),[0,60000,0])
 assert.equal(result.sales.balance,60000)
 assert.equal((await call('POST',path,admin,{id:crypto.randomUUID(),amount:1,kind:'payment',keys:[a.bills[2].key]})).status,400)
})
await check('page lock, renew, account lock, expiry, logout, delete', async () => {
  await ok('PATCH', `/super-admin/admins/${adminId}`, sa, { lockedPages: ['expenses'] });
  assert.equal((await call('GET', '/expenses', admin)).status, 403);
  await ok('PATCH', `/super-admin/admins/${adminId}`, sa, { status: 'Locked' });
  assert.equal((await call('GET', '/products', admin)).status, 403);
  assert.equal((await call('GET', '/products', sales)).status, 403);
  assert.equal((await ok('GET', '/auth/profile', admin)).status, 'Locked');
  await ok('POST', `/super-admin/admins/${adminId}/renew`, sa, { days: 30 });
  await ok('GET', '/products', admin);
  await ok('PATCH', `/super-admin/admins/${adminId}`, sa, { expiryDate: '2020-01-01' });
  assert.equal((await call('GET', '/products', admin)).status, 403);
  await ok('POST', '/auth/logout', admin2);
  assert.equal((await call('GET', '/products', admin2)).status, 401);
  await ok('DELETE', `/super-admin/admins/${adminId}`, sa);
  await ok('DELETE', `/super-admin/admins/${admin2Id}`, sa);
  assert.equal((await call('GET', '/products', sales)).status, 401);
});

await check('security headers, error shape, health and database constraints', async () => {
  const res = await fetch(`${API}/nope`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const body = await res.json();
  assert.ok(res.status >= 400 && body.requestId && typeof body.message === 'string');
  const bad = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{oops',
  });
  assert.equal(bad.status, 400);
  assert.equal((await ok('GET', '/health')).status, 'ok');
});

console.log(`\nAll ${passed} checks passed.`);
process.exit(0);
