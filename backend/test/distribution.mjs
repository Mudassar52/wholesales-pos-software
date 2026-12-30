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
const stock = async () => (await get()).products[0].stock;
await check('Opening and audit actor', async () => {
  const m = await get('/distribution/history');
  assert.equal(m.rows[0].current, 20);
  assert.notEqual(m.rows[0].actor, 'System');
  const log = await get('/distribution/history?type=audit');
  assert.equal(log.rows.find((x) => x.entity === 'Product').after.name, 'Test rice');
});
await check('Warehouse and expiry', async () => {
  const wh = await submit('Warehouse', { name: 'North' });
  await submit('Batch', {
    productId,
    qty: 5,
    source: 'main',
    reason: 'Lot label',
    expiry: '2030-05-06',
    newBatch: 'Q1',
    warn: 30,
  });
  const data = { productId, source: 'main', target: wh, batch: 'Q1', qty: 4, reason: 'Storage' };
  await submit('Stock transfer', data);
  await fail('Stock transfer', data);
  assert.equal(await stock(), 20);
  await fail('Adjustment', { productId, direction: 'Decrease', qty: 17, reason: 'Test' });
  await submit('Adjustment', { productId, direction: 'Increase', qty: 2, reason: 'Found' });
  assert.equal(await stock(), 22);
});
await check('Barcode uniqueness', async () => {
  await submit('Barcode', { productId, unit: 'Case', size: 3, code: 'CODE1' });
  await fail('Barcode', { productId, unit: 'Each', size: 1, code: 'CODE1' });
});
await check('Partial PO, repeat and excess receipt', async () => {
  const po = await submit('PO', { productId, qty: 12, supplierId, cost: 60 });
  for (const path of ['/products/' + productId, '/suppliers/' + supplierId]) {
    assert.ok([400, 409].includes((await call('DELETE', path, token)).status));
  }
  assert.equal(await stock(), 22);
  const data = { productId, po, qty: 7, id: id() };
  await submit('Receive', data);
  await fail('Receive', data);
  await fail('Receive', { ...data, id: id() });
  await submit('Receive', { productId, po, qty: 5 });
  assert.equal(await stock(), 34);
  assert.equal((await get('/purchases')).length, 2);
});
const sale = { shop: 'QA shop', payment: 'Udaar', products: [{ name: 'Test rice', qty: 5, price: 100 }] };
await submit('Credit', { shopId, ceiling: 500, days: 15 });
const orderId = (await post('/orders', sale))._id;
await check('Credit ceiling and rollback', async () => {
  const res = await call('POST', '/orders', token, sale);
  assert.equal(res.status, 409, JSON.stringify(res));
  assert.equal(await stock(), 29);
});
const staff = await submit('Employee', { name: 'Imran', phone: '03211234567' });
await submit('Profile', { staff, name: 'Field staff', phone: '03211234567', active: true });
await check('Supply issuance does not deduct stock twice', async () => {
  await submit('Issue', { staff, orders: [orderId] });
  await fail('Issue', { staff, orders: [orderId] });
  assert.equal(await stock(), 29);
});
const issue = (await get()).events.find((e) => e.kind === 'Issue');
const line = { staff, orderId, itemId: issue.detail.lines[0].itemId, qty: 1, reason: 'Inspection' };
await check('Returns, damage, shortages and reconciliation', async () => {
  await submit('Return', line);
  await submit('Damage', line);
  await submit('Shortage', line);
  assert.equal(await stock(), 30);
  assert.equal((await get()).orders[0].due, 200);
  await fail('Accounted', { ...line, qty: 3 });
  await submit('Accounted', { ...line, qty: 2 });
});
const bank = await submit('Bank', { name: 'Current' });
await check('Partial and full collections, cash custody and deposit', async () => {
  await submit('Collect', { staff, orderId, amount: 80 });
  assert.equal((await get()).orders[0].due, 120);
  await fail('Collect', { staff, orderId, amount: 121 });
  await submit('Collect', { staff, orderId, amount: 120 });
  assert.equal((await get()).orders[0].due, 0);
  await fail('Settle', { staff, reason: 'Unsettled' });
  await fail('Deposit', { staff, target: bank, amount: 201, reason: 'Excess' });
  await submit('Deposit', { staff, target: bank, amount: 200, reason: 'Deposit slip' });
  await submit('Settle', { staff, reason: 'Verified shortages' });
  await fail('Settle', { staff, reason: 'Duplicate' });
});
await check('Cash transfers and reconciliation', async () => {
  await submit('Transfer', { source: bank, target: 'cash', amount: 50, reason: 'Withdrawal' });
  const book = (await get()).cash;
  assert.equal(book.accounts[0].balance, 50);
  assert.equal(book.total, 200);
  const closing = { target: 'cash', amount: 50, reason: 'End' };
  await submit('Close', closing);
  await fail('Close', closing);
  await ok('PUT', '/expenses/assign1', token, { date: (await get()).today, amount: 10, title: 'QA fee' });
  const allocation = {
    source: 'cash',
    target: bank,
    entry: 'Expense',
    reference: 'assign1',
    reason: 'Correct account',
  };
  await submit('Allocate', allocation);
  await fail('Allocate', allocation);
  const after = (await get()).cash;
  assert.equal(after.total, 190);
  assert.equal(after.accounts.find((a) => a.id === bank).balance, 140);
  const report = await get('/distribution/reports?from=2020-01-01&to=2031-12-31');
  assert.equal(report.book.balanceSheet.cash, 190);
  assert.equal(report.book.profitLoss.losses, 120);
  assert.equal(report.book.profitLoss.net, -50);
});
await check('Tenant isolation, role guard', async () => {
  const other = await admin('other' + run + '@example.test');
  assert.equal((await ok('GET', '/distribution', other)).events.length, 0);
  const email = 'staff' + run + '@example.test';
  await post('/salesman', { name: 'Staff', email, password, status: 'Active' });
  const rep = await login(email, password);
  assert.equal((await call('GET', '/distribution', rep)).status, 403);
  assert.equal((await call('POST', '/distribution', rep, { kind: 'Employee', id: id() })).status, 403);
});
await check('Linked records, walk-in restriction and approved credit override', async () => {
  assert.equal((await call('DELETE', '/shops/' + shopId, token)).status, 409);
  assert.equal((await call('POST', '/orders', token, { ...sale, shop: '' })).status, 400);
  const walk = await post('/orders', { ...sale, payment: 'Paid', shop: 'Walk in' });
  await fail('Issue', { staff, orders: [walk._id] });
  await submit('Credit', { shopId, ceiling: 100, days: 15 });
  assert.equal((await call('POST', '/orders', token, sale)).status, 409);
  const approved = await post('/orders', { ...sale, overrideReason: 'Approved temporary increase' });
  assert.ok(approved._id);
});
await check('Barcode rename, stale edit and case collision', async () => {
  const change = { productId, unit: 'Carton', size: 6, originalCode: 'CODE1', code: 'BOX101' };
  await submit('Barcode', change);
  await fail('Barcode', { ...change, code: 'NEW01' });
  await fail('Barcode', { productId, unit: 'Pack', size: 4, code: 'box101' });
  assert.deepEqual(
    (await get()).codes.map((c) => c.code),
    ['BOX101'],
  );
});
await check('Expired stock isolation and exact warehouse disposal', async () => {
  const pid = (await post('/products', { name: 'Dated', purchase: 10, selling: 15, stock: 12 })).id;
  const batch = {
    productId: pid,
    source: 'main',
    qty: 8,
    newBatch: 'OLD',
    expiry: '2020-03-02',
    warn: 14,
    reason: 'QA',
  };
  await submit('Batch', batch);
  const product = async () => (await get('/products')).find((p) => p.name === 'Dated');
  assert.equal((await product()).available, 4);
  const buy = (qty) =>
    call('POST', '/orders', token, {
      payment: 'Paid',
      shop: 'QA shop',
      products: [{ name: 'Dated', price: 15, qty }],
    });
  assert.equal((await buy(5)).status, 400);
  assert.ok((await buy(4)).status < 300);
  const target = await submit('Warehouse', { name: 'Quarantine' });
  await submit('Stock transfer', {
    productId: pid,
    source: 'main',
    batch: 'OLD',
    qty: 6,
    target,
    reason: 'Hold',
  });
  const loss = { productId: pid, source: target, batch: 'OLD', qty: 5, reason: 'Expired units', id: id() };
  await submit('Expired', loss);
  await fail('Expired', loss);
  await fail('Expired', { ...loss, id: id() });
  const state = await get();
  assert.equal(state.lots.find((l) => l.productId === pid && l.warehouse === target).qty, 1);
  assert.equal(state.lots.find((l) => l.productId === pid && l.warehouse === 'main').qty, 2);
  assert.equal((await product()).available, 0);
  const reports = await get('/distribution/reports?from=2020-01-01&to=2031-12-31');
  assert.equal(reports.adjustments.find((a) => a.id === loss.id).amount, 50);
  assert.equal(reports.book.profitLoss.losses, 170);
});
await check('Order taker receipts enforce ownership, amount, allocation and retry', async () => {
  const account = async (name) => {
    const email = name + run + '@example.test';
    await post('/salesman', { name, email, password, status: 'Active' });
    return login(email, password);
  };
  const one = await account('First'),
    two = await account('Second');
  const shop = await post('/shops', { name: 'Outlet' });
  const invoice = await ok('POST', '/orders', one, {
    shop: 'Outlet',
    payment: 'Udaar',
    products: [{ name: 'Test rice', qty: 1, price: 100 }],
  });
  const path = '/orders/' + invoice.id + '/collection';
  const pay = { amount: 25.25, id: id() };
  assert.equal((await call('POST', path, two, pay)).status, 404);
  assert.equal((await call('POST', path, one, { ...pay, amount: 101 })).status, 400);
  const replies = await Promise.all([call('POST', path, one, pay), call('POST', path, one, pay)]);
  assert.deepEqual(replies.map((x) => x.status).sort(), [201, 409]);
  let state = await get('/shops/' + shop.id + '/account');
  assert.equal(state.sales.balance, 7475);
  const policy = await submit('Credit', { shopId: shop.id, ceiling: 100, days: 7 });
  assert.equal((await get()).aging.find((x) => x.shopId === shop.id).due, 74.75);
  await ok('POST', path, one, { id: id(), amount: 74.75 });
  state = await get('/shops/' + shop.id + '/account');
  assert.equal(state.sales.balance, 0);
  assert.equal(state.payments.list.length, 2);
  assert.equal(
    (await get()).aging.some((x) => x.shopId === shop.id),
    false,
  );
});
console.log(passed, 'distribution groups passed');
