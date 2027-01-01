import { BadRequestException } from '@nestjs/common';
import { dbDate, isoDate } from './date';
import { supplierStatement, ref } from '../modules/records/supplier-statement';
type Row = Record<string, any>;
type Query = Record<string, string>;
function validate(q: Query, views: string[]) {
  if (
    !views.includes(q.view) ||
    Object.values(q).some((v) => typeof v !== 'string' || v.length > 160) ||
    [q.page, q.l0, q.l1, q.l2].some((x) => x && !/^[1-9]\d{0,7}$/.test(x))
  )
    throw new BadRequestException('Invalid list parameters');
  if (q.from) dbDate(q.from);
  if (q.to) dbDate(q.to);
}
function chunk<T>(rows: T[], n?: string) {
  const total = rows.length,
    page = Math.min(Number(n || 1), Math.max(1, Math.ceil(total / 12)));
  return { total, page, rows: rows.slice((page - 1) * 12, page * 12) };
}
// Arrays are immutable after assembly. Discard indices with the cached snapshot.
const groups = new WeakMap<Row, { paid: Row[]; unpaid: Row[] }>();
function billGroups(a: Row, bills: Row[]) {
  let found = groups.get(a);
  if (!found) {
    found = { paid: [], unpaid: [] };
    for (const b of bills) (b.due > 0 ? found.unpaid : found.paid).push(b);
    groups.set(a, found);
  }
  return found;
}
function newest(rows: Row[], page?: string) {
  const { total, page: n } = chunk(rows, page);
  const end = total - (n - 1) * 12;
  return { total, page: n, rows: rows.slice(Math.max(0, end - 12), end).reverse() };
}
export function customerPage(a: Row, q: Query, name: string) {
  if (q.view === 'Choices') {
    validate(q, ['Choices']);
    const term = q.search?.trim().toLowerCase() || '',
      offset = (Number(q.page || 1) - 1) * 20,
      today = isoDate();
    const items = [];
    let n = 0;
    for (const [position, b] of a.bills.entries()) {
      if (q.kind !== 'history' && (b.due <= 0 || b.date > today)) continue;
      if (term && !(b.code + ' ' + b.date).toLowerCase().includes(term)) continue;
      if (n++ < offset) continue;
      items.push({
        id: b.key,
        key: b.key,
        date: b.date,
        code: b.code,
        due: b.due,
        amount: b.amount,
        position,
      });
      if (items.length > 20) break;
    }
    return { items: items.slice(0, 20), more: items.length > 20 };
  }
  if (!q.view) return a;
  validate(q, ['Unpaid', 'Paid', 'Ledger', 'Transaction History']);
  const bills: Row[] = a.bills,
    counts = billGroups(a, bills),
    unpaid = counts.unpaid;
  const res: Row = {
    unpaid: unpaid.length,
    paid: bills.length - unpaid.length,
    bills: [],
    options: [],
    total: 0,
  };
  for (const [i, k] of ['sales', 'payments', 'advances'].entries()) {
    const { list, ...summary } = a[k];
    const part = chunk(q.view === 'Ledger' ? list : [], q['l' + i]);
    res[k] = { ...summary, page: part.page, totalRows: part.total, list: part.rows };
  }
  if (q.view === 'Ledger')
    res.latest = a.payments.list.find((r: Row) => r.received > 0 && r.source !== 'use');
  const history = q.view === 'Transaction History';
  if (q.compact === '1' && q.options === '1') {
    const today = isoDate();
    res.eligible = 0;
    for (const [position, b] of bills.entries())
      if (b.due > 0 && b.date <= today) {
        res.eligible += b.due;
        if (res.options.length < 20 || b.key === q.selected)
          res.options.push({
            key: b.key,
            code: b.code,
            date: b.date,
            amount: b.amount,
            due: b.due,
            position,
          });
      }
  } else if (q.compact !== '1' && (history || q.options === '1'))
    res.options = (history ? bills : unpaid).map(({ key, date, code, amount, due }) => ({
      key,
      date,
      code,
      amount,
      due,
    }));
  if (history && !q.key) {
    const rows =
      !q.from && !q.to
        ? a.sales.list
        : a.sales.list.filter((r: Row) => (!q.from || r.date >= q.from) && (!q.to || r.date <= q.to));
    res.history = { ...chunk(rows, q.page), balance: a.sales.balance };
  } else if (history) {
    let balance = 0;
    const rows = [...a.sales.list]
      .reverse()
      .flatMap((r) => {
        const part = r.allocations?.find((v: Row) => v.key === q.key);
        if (q.key && r.billKey !== q.key && !part) return [];
        const received = part ? part.value : r.received;
        balance += r.billed - received;
        if ((q.from && r.date < q.from) || (q.to && r.date > q.to)) return [];
        return [{ ...r, received, balance }];
      })
      .reverse();
    res.history = { ...chunk(rows, q.page), balance };
  } else if (q.view !== 'Ledger') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    if (q.range === 'week') start.setDate(start.getDate() - 7);
    else if (q.range === 'month') start.setMonth(start.getMonth() - 1);
    else if (q.range === 'year') start.setFullYear(start.getFullYear() - 1);
    const term = q.search?.trim().toLowerCase();
    const group = q.view === 'Paid' ? counts.paid : unpaid;
    if (!term && (!q.range || q.range === 'all')) {
      const { total, page, rows } = newest(group, q.page);
      return { ...res, total, page, bills: rows };
    }
    const list = group
      .filter(
        (b) =>
          (q.view === 'Paid' ? b.due <= 0 : b.due > 0) &&
          (!q.range || q.range === 'all' || new Date(b.createdAt || b.date) >= start) &&
          (!term ||
            [b.code, b.customer, name, ...b.products.map((p: Row) => p.name)]
              .join(' ')
              .toLowerCase()
              .includes(term)),
      )
      .reverse();
    const { total, rows, page } = chunk(list, q.page);
    Object.assign(res, { total, page, bills: rows });
  }
  return res;
}
export function supplierPage(a: Row, q: Query, s: Row, prepared?: ReturnType<typeof supplierStatement>) {
  if (q.view === 'Choices') {
    validate(q, ['Choices']);
    const term = q.search?.trim().toLowerCase() || '',
      offset = (Number(q.page || 1) - 1) * 20;
    const items = [];
    let n = 0;
    if (a.due.OLD > 0 && 'old balance'.includes(term) && n++ >= offset)
      items.push({ id: 'OLD', due: a.due.OLD });
    for (const p of a.purchases) {
      if (!(a.due[p.id] > 0) || !ref(p).toLowerCase().includes(term) || n++ < offset) continue;
      items.push({ id: p.id, billNo: p.billNo, due: a.due[p.id] });
      if (items.length > 20) break;
    }
    return { items: items.slice(0, 20), more: items.length > 20 };
  }
  validate(q, ['Purchase', 'Payments', 'Ledger', 'export']);
  const purchases: Row[] = a.purchases,
    payments: Row[] = a.payments;
  const result: Row = {
    advance: a.advance,
    balance: a.balance,
    purchaseCount: purchases.length,
    due: { OLD: a.due.OLD },
    returned: {},
    payments: [],
    purchases: [],
    total: 0,
  };
  if (q.view === 'Ledger' || q.view === 'export') {
    const sections = prepared ?? supplierStatement(s, a);
    if (q.view === 'export') return sections;
    result.sections = sections.map((section, i) => {
      const part = chunk(section.rows, q['l' + i]);
      return { ...section, page: part.page, totalRows: part.total, rows: part.rows };
    });
  } else if (q.view === 'Payments') {
    const part = chunk(payments.filter((x) => ['payment', 'advance'].includes(x.kind)).reverse(), q.page);
    const locked = new Set(
      payments.filter((r) => r.kind === 'return' && Number(r.credit) > 0).map((r) => r.purchaseId),
    );
    result.payments = part.rows.map((p) => ({
      ...p,
      locked: locked.size > 0 && (!p.splits?.length || p.splits.some((x: Row) => locked.has(x.id))),
    }));
    result.total = part.total;
  } else {
    const term = q.search?.trim().toLowerCase();
    const part = !term
      ? newest(purchases, q.page)
      : chunk(
          purchases
            .filter(
              (p) =>
                !term ||
                [ref(p), ...p.items.map((i: Row) => i.productName)].join(' ').toLowerCase().includes(term),
            )
            .reverse(),
          q.page,
        );
    result.purchases = part.rows;
    result.total = part.total;
    const ids = new Set(part.rows.map((p) => p.id));
    result.payments = payments.filter((p) => ids.has(p.purchaseId) && p.kind === 'return');
    for (const p of part.rows) {
      result.due[p.id] = a.due[p.id];
      p.items.forEach((_: unknown, i: number) => {
        const key = p.id + ':' + i;
        result.returned[key] = a.returned[key];
      });
    }
  }
  if (q.form === 'payment' && q.compact !== '1') {
    const open = purchases.filter((p) => a.due[p.id] > 0);
    result.options = open.map(({ id, billNo }) => ({ id, billNo }));
    for (const p of open) result.due[p.id] = a.due[p.id];
  }
  if (q.form === 'purchase') {
    const day = new Map<string, number>();
    for (const p of payments)
      day.set(p.date, (day.get(p.date) || 0) + (p.kind === 'advance' ? p.amount : p.credit || 0));
    result.credits = Array.from(day, ([date, amount]) => ({ date, amount }));
    result.used = purchases.reduce((n, p) => n + p.advanceUsed, 0);
  }
  return result;
}
