// Run on a read-only v8 copy before SQL date conversion. No customer data is printed.
import 'dotenv/config';
import pg from 'pg';
import { dbDate } from '../dist/common/date.js';
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query('BEGIN READ ONLY');
  const fields = [
    'UdharEntry',
    'Purchase',
    'SupplierPayment',
    'Expense',
    'StockReturn',
    'StockLoss',
    'Payment',
  ].map((t) => [t, 'date']);
  for (const k of ['expiryDate', 'purchasedOn', 'joined']) fields.push(['User', k]);
  for (const t of ['Supplier', 'Purchase', 'SupplierPayment']) fields.push([t, 'createdAt']);
  for (const [table, field] of fields) {
    let errors = 0;
    const { rows } = await db.query('SELECT DISTINCT "' + field + '"::text AS v FROM "' + table + '"');
    for (const { v } of rows) {
      if (!v && field !== 'date') continue;
      try {
        if (field === 'createdAt') {
          if (!/^\d{4}-\d\d-\d\dT/.test(v) || isNaN(Date.parse(v))) throw Error();
        } else if (/^\d{1,2} [A-Za-z]+ \d{4}$/.test(v)) {
          if (isNaN(Date.parse(v))) throw Error();
        } else dbDate(v);
      } catch {
        errors++;
      }
    }
    console.log(table, field, 'distinct values needing review', errors);
    if (errors) process.exitCode = 1;
  }
  await db.query('ROLLBACK');
} finally {
  await db.end();
}
