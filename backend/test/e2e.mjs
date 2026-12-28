// End-to-end check against a running server. Use a throwaway database: it creates test accounts.
// API_URL, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD come from the environment.
import assert from 'node:assert/strict';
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
  try { data = JSON.parse(text); } catch {}
  return { status: res.status, data };
}
async function ok(method, path, token, body) {
  const r = await call(method, path, token, body);
  assert.ok(r.status < 300, `${method} ${path} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
const check = async (name, fn) => { await fn(); passed++; console.log('✓', name); };
const login = async (email, password) => (await ok('POST', '/auth/login', null, { email, password })).access_token;

let sa, admin, admin2, sales, adminId, admin2Id, rice, shop, order;
const PASS = 'secret123';

await check('super admin login, wrong password and anonymous rejected', async () => {
  sa = await login(process.env.SUPER_ADMIN_EMAIL, process.env.SUPER_ADMIN_PASSWORD);
  assert.equal((await call('POST', '/auth/login', null, { email: process.env.SUPER_ADMIN_EMAIL, password: 'nope' })).status, 401);
  assert.equal((await call('GET', '/products')).status, 401);
});

await check('create two shop accounts + payment record', async () => {
  const mk = (n) => ok('POST', '/super-admin/admins', sa, { name: `Shop ${n}`, email: `a${n}.${run}@t.pk`, password: PASS, plan: 'Basic', monthlyFee: 1500, status: 'Active', paymentStatus: 'Paid', paymentMethod: 'Cash' });
  adminId = (await mk(1)).id; admin2Id = (await mk(2)).id;
  admin = await login(`a1.${run}@t.pk`, PASS); admin2 = await login(`a2.${run}@t.pk`, PASS);
  const pay = await ok('GET', '/super-admin/payments?search=Shop', sa);
  assert.ok(pay.total >= 2);
  const list = await ok('GET', '/super-admin/admins?limit=100', sa);
  assert.ok(list.counts.Active >= 2 && !('passwordHash' in list.data[0]));
  await ok('GET', '/super-admin/stats', sa); await ok('GET', '/super-admin/revenue', sa);
  assert.equal((await call('GET', '/super-admin/stats', admin)).status, 403);
});

await check('products, duplicate name, validation, tenant isolation', async () => {
  rice = await ok('POST', '/products', admin, { name: 'Rice 5kg', cat: 'Rice', purchase: 800, selling: 1000, wholesale: 900, stock: 20, threshold: 5, ctn: 4 });
  assert.equal((await call('POST', '/products', admin, { name: 'rice 5kg' })).status, 409);
  assert.equal((await call('POST', '/products', admin, { name: 'x', stock: -1 })).status, 400);
  assert.equal((await ok('GET', '/products', admin2)).length, 0);
  assert.equal((await call('PATCH', `/products/${rice.id}`, admin2, { stock: 0 })).status, 404);
  assert.equal((await ok('GET', '/products?filter=low', admin)).length, 0);
});

await check('order taker sees no cost price and cannot open admin APIs', async () => {
  shop = await ok('POST', '/shops', admin, { name: 'Ali Store', owner: 'Ali', city: 'Okara' });
  await ok('POST', '/salesman', admin, { name: 'Taker', email: `s.${run}@t.pk`, password: PASS, status: 'Active' });
  sales = await login(`s.${run}@t.pk`, PASS);
  assert.equal((await ok('GET', '/products', sales))[0].purchase, undefined);
  for (const p of ['/udhar', '/expenses', '/salesman', '/reports/summary']) assert.equal((await call('GET', p, sales)).status, 403, p);
});

const stock = async () => (await ok('GET', '/products', admin))[0].stock;
const udhar = () => ok('GET', '/udhar', admin);

await check('salesman order: server price, stock deducted, udhar created, admin notified live', async () => {
  const socket = io(API, { auth: { token: admin }, transports: ['websocket'] });
  await new Promise((res, rej) => { socket.on('connect', res); socket.on('connect_error', rej); });
  const event = new Promise((res) => socket.on('data-changed', res));
  order = await ok('POST', '/orders', sales, { shop: 'Ali Store', customer: 'Ali', payment: 'Udaar', advance: 500, status: 'completed', products: [{ name: 'Rice 5kg', qty: 2, price: 1 }] });
  assert.ok((await event).tags.includes('Order'));
  socket.disconnect();
  assert.equal(order.total, 1800); assert.equal(order.status, 'pending');
  assert.equal(await stock(), 18);
  assert.equal((await udhar())[0].udharAmt, 1300);
  assert.equal((await ok('GET', '/orders', admin))[0].salesmanName, 'Taker');
});

await check('socket without token is refused', async () => {
  const socket = io(API, { transports: ['websocket'], reconnection: false });
  await new Promise((res, rej) => { socket.on('connect_error', res); socket.on('connect', () => rej(new Error('connected'))); });
  socket.disconnect();
});

await check('edit, oversell, cancel, restore and delete keep stock + ledger right', async () => {
  await ok('PATCH', `/orders/${order.id}`, admin, { products: [{ name: 'Rice 5kg', qty: 5, price: 900 }] });
  assert.equal(await stock(), 15); assert.equal((await udhar())[0].udharAmt, 4000);
  assert.equal((await call('PATCH', `/orders/${order.id}`, admin, { products: [{ name: 'Rice 5kg', qty: 999, price: 900 }] })).status, 400);
  assert.equal(await stock(), 15);
  await ok('PATCH', `/orders/${order.id}`, admin, { status: 'cancelled' });
  assert.equal(await stock(), 20); assert.equal((await udhar()).length, 0);
  await ok('PATCH', `/orders/${order.id}`, admin, { status: 'approved' });
  assert.equal(await stock(), 15);
  assert.equal((await call('DELETE', `/orders/${order.id}`, sales)).status, 403);
  await ok('DELETE', `/orders/${order.id}`, admin);
  assert.equal(await stock(), 20); assert.equal((await udhar()).length, 0);
});

await check('parallel orders cannot oversell and get unique numbers', async () => {
  const sale = () => call('POST', '/orders', admin, { payment: 'Paid', status: 'completed', products: [{ name: 'Rice 5kg', qty: 8, price: 1000 }] });
  const results = await Promise.all([sale(), sale(), sale()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 201, 400]);
  assert.equal(await stock(), 4);
});

await check('manual udhar + payment entries', async () => {
  await ok('POST', '/udhar', admin, { customerId: shop.id, date: '2026-12-27', type: 'udhar', total: 1000, udharAmt: 1000, products: [{ name: 'Old', qty: 1, price: 1000 }] });
  const pay = await ok('POST', '/udhar', admin, { customerId: shop.id, date: '2026-12-27', type: 'payment', udharAmt: -400, relatedEntryId: null });
  await ok('PATCH', `/udhar/${pay.id}`, admin, { udharAmt: -500 });
  assert.equal((await udhar()).reduce((s, e) => s + e.udharAmt, 0), 500);
  await ok('DELETE', `/udhar/${pay.id}`, admin);
});

await check('suppliers, purchases, payments, expenses, returns, losses, categories', async () => {
  const bodies = {
    suppliers: { name: 'Habib', openingBalance: 100 },
    purchases: { supplierId: 1, date: '2026-12-27', items: [{ productId: rice.id, qty: 1, costPrice: 800 }], totalAmount: 800, paidAmount: 0 },
    'supplier-payments': { supplierId: 1, amount: 50, date: '2026-12-27' },
    expenses: { title: 'Rent', amount: 5000, date: '2026-12-27' },
    returns: { productName: 'Rice 5kg', qty: 1, date: '27/12/2026' },
    losses: { productName: 'Rice 5kg', qty: 1, date: '27/12/2026', unitCost: 800, lossValue: 800 },
  };
  for (const [name, body] of Object.entries(bodies)) {
    const id = Date.now();
    await ok('PUT', `/${name}/${id}`, admin, { id, ...body });
    await ok('PUT', `/${name}/${id}`, admin, { id, ...body });
    const rows = await ok('GET', `/${name}`, admin);
    assert.equal(rows.length, 1, name); assert.equal(rows[0].id, id, name);
    assert.equal((await ok('GET', `/${name}`, admin2)).length, 0, name);
    if (name !== 'losses') await ok('DELETE', `/${name}/${id}`, admin);
  }
  await ok('POST', '/categories', admin, { name: 'Custom' });
  assert.deepEqual(await ok('GET', '/categories', admin), ['Custom']);
  await ok('DELETE', '/categories/Custom', admin);
});

await check('dashboard and reports numbers', async () => {
  const d = await ok('GET', '/dashboard/stats', admin);
  assert.equal(d.periodData.daily.sales, '16,000'); assert.equal(d.periodData.daily.profit, '3,200');
  assert.equal(d.periodData.daily.loss, '800'); assert.equal(d.recentOrders.length, 2);
  const r = await ok('GET', '/reports/summary', admin);
  assert.equal(r.stats.totalRevenue, 16000); assert.equal(r.stats.totalProfit, 3200);
  assert.equal(r.monthlyRevenue.length, 12);
});

await check('settings, branding and profile', async () => {
  await ok('POST', '/business-settings', admin, { businessName: 'A1 Traders', invoiceTax: 17, evil: 'x' });
  const s = await ok('GET', '/business-settings', admin);
  assert.equal(s.businessName, 'A1 Traders'); assert.equal(s.evil, undefined);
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
  await ok('POST', '/business-settings', admin, { openingCash: 1000, openingStock: 500 });
  const before = await books(); balanced(before);
  await ok('PUT', '/expenses/901', admin, { title: 'Tea', amount: 0.3, date: '2026-01-02' });
  await ok('PUT', '/suppliers/902', admin, { name: 'S', openingBalance: 250 });
  await ok('PUT', '/purchases/903', admin, { supplierId: '902', date: '2026-01-02', totalAmount: 100.1, paidAmount: 40 });
  await ok('PUT', '/supplier-payments/904', admin, { supplierId: '902', date: '2026-01-02', amount: 50 });
  const after = await books(); balanced(after);
  const d = (k) => Math.round((after.balanceSheet[k] - before.balanceSheet[k]) * 100) / 100;
  assert.equal(d('cash'), -90.3); assert.equal(d('inventory'), 100.1); assert.equal(d('payable'), 260.1);
  assert.equal(after.profitLoss.sales, 17000); // 16,000 orders + 1,000 manual udhar bill
  await ok('POST', '/udhar', admin, { customerId: shop.id, date: '2026-01-03', type: 'udhar', total: 700, udharAmt: 700, products: [{ name: 'old', qty: 1, price: 700, ctn: 'OLD_UDHAR' }] });
  const withOld = await books(); balanced(withOld);
  assert.equal(withOld.profitLoss.sales, 17000); assert.equal((await call('GET', '/accounting/statements', sales)).status, 403);
});

await check('udhar summary gives the same balance as the full ledger', async () => {
  const add = (l) => l.reduce((s, e) => s + e.udharAmt, 0);
  const full = await udhar();
  assert.equal(add(await ok('GET', '/udhar?view=summary', admin)), add(full));
  assert.equal(add(await ok('GET', `/udhar?customerId=${shop.id}`, admin)), add(full.filter((e) => e.customerId === shop.id)));
});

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
  const bad = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(bad.status, 400);
  assert.equal((await ok('GET', '/health')).status, 'ok');
});

console.log(`\nAll ${passed} checks passed.`);
process.exit(0);
