import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isoDate, prettyDate } from '../dist/common/date.js';
import { linesTotal, subtract } from '../dist/common/money.js';
import { plain } from '../dist/common/serialize.js';
import prismaPkg from '@prisma/client';

test('money adds without floating point drift', () => {
  assert.equal(linesTotal([{ qty: 1, price: 0.1 }, { qty: 1, price: 0.2 }]), 0.3);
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
