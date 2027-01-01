import { BadRequestException } from '@nestjs/common';
import { dbDate, isoDate } from '../../common/date';

type RecordRow = Record<string, any>;
const date = (s: any) => isoDate(new Date(s));
const time = (s: any) =>
  new Date(s).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
const sum = (rows: RecordRow[], key = 'amount') =>
  rows.reduce((n, r) => n + Math.round(Number(r[key]) * 100), 0) / 100;
const bad = () => {
  throw new BadRequestException('Invalid page or filters');
};
export function options(q: Record<string, string>) {
  if (Object.values(q).some((x) => typeof x !== 'string' || x.length > 160)) bad();
  if (q.from) dbDate(q.from);
  if (q.to) dbDate(q.to);
  if (q.from && q.to && q.from > q.to) bad();
  if (q.table && !/^[a-z]+$/i.test(q.table)) bad();
  if (q.page && (!Number.isSafeInteger(+q.page) || +q.page < 1 || +q.page > 1000000)) bad();
  if (q.size && !['15', '250'].includes(q.size)) bad();
  if (
    !['supply', 'bank', 'credit', 'buy', 'codes', 'inventory', 'audit', 'stock', 'analytics'].includes(
      q.panel,
    )
  )
    bad();
}
export function operational(d: RecordRow, q: Record<string, string>) {
  const events: RecordRow[] = d.events;
  const of = (k: string, rows = events) => rows.filter((x) => x.kind === k);
  const dates = (rows: RecordRow[]) =>
    rows.filter((x) => (!q.from || date(x.stamp) >= q.from) && (!q.to || date(x.stamp) <= q.to));
  const names = new Map(of('Warehouse').map((w) => [w.id, w.ref]));
  const site = (x: string) => (!x || x === 'main' ? 'Main warehouse' : names.get(x));
  const tables: RecordRow = {};
  const out: RecordRow = {
    today: d.today,
    tables,
    products: [],
    lots: [],
    cash: { accounts: [] },
    events: of('Warehouse'),
    orders: [],
    suppliers: [],
  };
  function table(key: string, rows: RecordRow[], cells: (row: any) => any[], meta?: (row: any) => any) {
    if (q.table && q.table !== key) return;
    const term = (q.search || '').toLowerCase().trim(),
      size = Number(q.size || 15);
    const filtered = term ? rows.filter((x) => cells(x).join(' ').toLowerCase().includes(term)) : rows;
    const page = Math.min(Number(q.page || 1), Math.max(1, Math.ceil(filtered.length / size)));
    const slice = filtered.slice((page - 1) * size, page * size);
    tables[key] = { page, total: filtered.length, rows: slice.map(cells), meta: meta ? slice.map(meta) : [] };
  }
  if (q.panel === 'supply') {
    out.cash = { accounts: d.cash.accounts };
    const profiles = new Map(of('Profile').map((x) => [x.subject, x]));
    const staff = of('Employee').map((e) => profiles.get(e.id) || e);
    out.staff = staff;
    const moves = events.filter(
      (x) =>
        (!q.person || q.person === x.subject) &&
        ['Issue', 'Collect', 'Accounted', 'Return', 'Damage', 'Shortage', 'Deposit', 'Settle'].includes(
          x.kind,
        ),
    );
    const orders = new Map<string, any>(d.orders.map((o: any) => [o.id, o]));
    const related = new Map<string, RecordRow[]>();
    for (const e of moves)
      if (e.kind !== 'Issue') {
        if (!related.has(e.ref)) related.set(e.ref, []);
        related.get(e.ref)!.push(e);
      }
    const docs = of('Issue', moves).map((e) => {
      const rows = related.get(e.ref) || [];
      return {
        ...e,
        rows,
        due: orders.get(e.ref)?.due || 0,
        left: e.qty - sum(rows, 'qty'),
        paid: sum(of('Collect', rows)),
      };
    });
    const filter = dates(docs);
    const period = dates(moves);
    out.metrics = {
      ...Object.fromEntries(
        ['Issue', 'Collect', 'Deposit', 'Damage', 'Shortage', 'Return'].map((k) => [k, sum(of(k, moves))]),
      ),
      due: sum(docs, 'due'),
      left: sum(docs, 'left'),
    };
    table(
      'issues',
      filter,
      (e) => [e.detail.code, e.detail.employee + ' / ' + e.detail.shop, e.amount, e.paid, e.due, e.left],
      (e) => ({ subject: e.subject, ref: e.ref, left: e.left, due: e.due }),
    );
    table(
      'goods',
      filter.flatMap((e) => e.detail.lines.map((l: any) => ({ e, l }))),
      ({ e, l }) => [
        e.detail.code,
        l.name,
        l.qty,
        ...['Accounted', 'Return', 'Damage', 'Shortage'].map((k) =>
          sum(
            of(k, e.rows).filter((x) => x.detail.itemId === l.itemId),
            'qty',
          ),
        ),
      ],
    );
    table('activity', [...period].reverse(), (e) => [
      time(e.stamp),
      e.detail.employee,
      e.kind,
      e.detail.code || e.detail.reason,
      e.qty,
      e.amount,
    ]);
    // Index each time window once, preserving the original order and paisa rounding.
    function byEmployee(rows: RecordRow[]) {
      const groups=new Map<string,RecordRow[]>();
      for(const r of rows) {
        if(!groups.has(r.subject)) groups.set(r.subject,[]);
        groups.get(r.subject)!.push(r);
      }
      return (id:string)=>groups.get(id)||[];
    }
    const byStaff=byEmployee(moves), inPeriod=byEmployee(period), issued=byEmployee(docs);
    table(
      'staff',
      staff.filter((e) => !q.person || e.subject === q.person),
      (s) => {
        const all = byStaff(s.subject), r = inPeriod(s.subject);
        return [
          s.ref,
          sum(of('Issue', r)),
          sum(of('Collect', r)),
          sum(of('Deposit', r)),
          sum(of('Collect', all)) - sum(of('Deposit', all)),
          sum(issued(s.subject), 'due'),
        ];
      },
    );
    table('settled', of('Settle', period), (e) => [
      time(e.stamp),
      e.detail.employee,
      e.detail.issued,
      e.detail.collected,
      e.amount,
      e.detail.discrepancy,
      e.detail.reason,
    ]);
    if (q.form === 'Issue') {
      const assigned = new Set(events.filter(m=>m.kind==='Issue').map(m=>m.ref));
      out.orders = d.orders.filter((o: any) => !assigned.has(o.id));
    }
    if (q.orderId) {
      out.events = events.filter((e) => e.ref === q.orderId);
      out.orders = d.orders.filter((e: any) => e.id === q.orderId);
    }
  }
  if (q.panel === 'buy') {
    const receipts = of('Receive').reverse();
    const counts = new Map<string, number>();
    for (const r of receipts) {
      for (const i of r.detail.items || [{ productId: r.subject, qty: r.qty }]) {
        const key = r.ref + ':' + i.productId;
        counts.set(key, (counts.get(key) || 0) + i.qty);
      }
    }
    const purchases = of('PO')
      .reverse()
      .map((e) => {
        const lines = (
          e.detail.lines || [{ productId: e.subject, name: e.ref, qty: e.qty, cost: e.detail.cost }]
        ).map((x: any) => ({ ...x, open: x.qty - (counts.get(e.id + ':' + x.productId) || 0) }));
        return { ...e, lines, received: e.qty - sum(lines, 'open') };
      });
    table(
      'purchases',
      purchases,
      (e) => [
        e.id.slice(0, 8),
        e.detail.supplier,
        e.lines.map((l: any) => l.name + ' × ' + l.qty + ' @ ' + l.cost).join(' · '),
        e.amount,
        e.qty,
        e.received,
        e.qty - e.received,
      ],
      (e) => ({ id: e.id, subject: e.subject, qty: e.qty, received: e.received, lines: e.lines }),
    );
    table('receipts', receipts, (e) => [
      time(e.stamp),
      e.ref.slice(0, 8),
      e.detail.invoice,
      e.detail.supplier,
      site(e.detail.warehouse),
      e.qty,
      e.amount,
    ]);
    if (q.form === 'PO') {
      out.suppliers = d.suppliers;
      out.products = d.products;
    }
  }
  if (q.panel === 'bank') {
    out.cash = { total: d.cash.total, accounts: d.cash.accounts };
    const a = d.cash.accounts.find((r: any) => r.id === (q.account || 'cash')) || d.cash.accounts[0];
    const all = d.cash.rows.filter((x: any) => x.account === a.id);
    const entries = dates(all).reverse();
    out.opening = q.from ? (all.filter((x: any) => x.date < q.from).at(-1)?.balance ?? a.opening) : a.opening;
    out.closing = entries[0]?.balance ?? out.opening;
    table(
      'cash',
      entries,
      (e) => [e.date, e.kind, e.ref, e.value, e.balance],
      (e) => ({ kind: e.kind, ref: e.ref }),
    );
    table('closings', dates(of('Close').filter((x) => x.subject === a.id)).reverse(), (e) => [
      time(e.stamp),
      a.name,
      e.detail.expected,
      e.amount,
      e.detail.difference,
      e.detail.reason,
    ]);
  }
  if (q.panel === 'credit') {
    const shops = new Map(d.shops.map((s: any) => [s.id, s.name]));
    table(
      'shops',
      d.shops,
      (s) => [
        s.name,
        s.balance,
        s.policy?.ceiling ?? 'Unlimited',
        s.policy ? Math.max(0, s.policy.ceiling - s.balance) : '—',
        s.policy?.days,
        s.policy ? s.overdue : 'No terms',
      ],
      (s) => s,
    );
    table('aging', d.aging, (r) => [shops.get(r.shopId), r.invoice, r.issued, r.deadline, r.late, r.due]);
  }
  if (q.panel === 'codes') {
    const names = new Map(d.products.map((p: any) => [p.id, p.name]));
    table(
      'codes',
      d.codes,
      (c) => [names.get(c.productId), c.code, c.unit, c.size],
      (c) => ({ ...c, productName: names.get(c.productId) }),
    );
    if (q.form) out.products = d.products;
  }
  if (['stock', 'inventory'].includes(q.panel)) out.products = d.products;
  if (q.panel === 'inventory') out.lots = d.lots;
  if (q.table && !Object.hasOwn(tables, q.table)) bad();
  return out;
}
