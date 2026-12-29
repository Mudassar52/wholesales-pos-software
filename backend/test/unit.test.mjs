import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isoDate, prettyDate } from '../dist/common/date.js';
import { linesTotal, subtract } from '../dist/common/money.js';
import { plain } from '../dist/common/serialize.js';
import prismaPkg from '@prisma/client';

test('money adds without floating point drift', () => {
  assert.equal(
    linesTotal([
      { qty: 1, price: 0.1 },
      { qty: 1, price: 0.2 },
    ]),
    0.3,
  );
  assert.equal(linesTotal([{ qty: 3, price: 19.99 }]), 59.97);
  assert.equal(linesTotal([]), 0);
  assert.equal(subtract(1.1, 1), 0.1);
});

test('dates use the local calendar day', () => {
  const d = new Date(2026, 0, 5, 23, 30);
  assert.equal(isoDate(d), '2026-01-05');
  assert.equal(prettyDate(d), '05 Jan 2026');
});

test('decimals become numbers at any depth', () => {
  const value = new prismaPkg.Prisma.Decimal('12.50');
  assert.deepEqual(plain({ a: [{ b: value }] }), { a: [{ b: 12.5 }] });
});

const { AuthGuard } = await import('../dist/auth/guard.js');

// Runs the real guard with a given signed-in user and route metadata.
function guard(user, meta = {}) {
  const auth = { authenticate: async () => ({ user: { lockedPages: [], locked: false, ...user } }) };
  const reflector = { getAllAndOverride: (key) => meta[key] };
  const ctx = {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer x' } }) }),
  };
  return new AuthGuard(auth, reflector).canActivate(ctx);
}

test('routes are shop-admin only unless they say otherwise', async () => {
  assert.equal(await guard({ role: 'admin' }), true);
  await assert.rejects(guard({ role: 'salesman' }));
  await assert.rejects(guard({ role: 'super-admin' }));
  assert.equal(await guard({ role: 'salesman' }, { roles: ['admin', 'salesman'] }), true);
});

test('locked accounts and locked pages are refused by the API', async () => {
  await assert.rejects(guard({ role: 'admin', locked: true }));
  assert.equal(await guard({ role: 'admin', locked: true }, { allowLocked: true }), true);
  await assert.rejects(guard({ role: 'admin', lockedPages: ['expenses'] }, { page: 'expenses' }));
  assert.equal(await guard({ role: 'admin', lockedPages: ['expenses'] }, { page: 'reports' }), true);
});

import { dbDate } from '../dist/common/date.js';
import { fence, validate, meters } from '../dist/common/tracking.js';
test('reject impossible dates and support legacy day-first dates', () => {
  assert.throws(() => dbDate('2025-02-29'));
  assert.equal(dbDate('29/02/2024').toISOString().slice(0, 10), '2024-02-29');
});
test('accuracy hysteresis and distance', () => {
  assert.equal(fence(98, 100, 7, false), false);
  assert.equal(fence(105, 100, 7, true), true);
  assert.equal(fence(109, 100, 7, true), false);
  assert.ok(Math.abs(meters({ lat: 0, lng: 0 }, { lat: 0.001, lng: 0 }) - 111.2) < 1);
});
test('GPS rejects weak, stale, fabricated ranges and suppresses unknown speed', () => {
  const p = { lat: 31, lng: 73, time: Date.now(), accuracy: 7 };
  for (const bad of [{ time: 0 }, { accuracy: 30 }, { lat: 100 }, { lng: 182 }, { accuracy: NaN }])
    assert.throws(() => validate({ ...p, ...bad }, 25));
  assert.equal(validate(p).speed, null);
  assert.equal(validate({ ...p, speed: 0, heading: 90 }).heading, null);
});

test('cookie parsing does not accept lookalike cookie names', async () => {
  const { cookieToken } = await import('../dist/auth/browser.js');
  assert.equal(cookieToken('old_pos_session=old; pos_session=fresh; other=1'), 'fresh');
  assert.equal(cookieToken('old_pos_session=old'), undefined);
});
