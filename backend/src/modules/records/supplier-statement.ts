export const money = (v: any) => 'Rs ' + (v / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
export const cents = (n: any) => Math.round(n * 100);
export const ref = (p: any) => p.billNo || 'P-' + String(p.id).replaceAll('-', '').slice(-7).toUpperCase();
const dash = (v: any) => (v ? money(v) : '—');
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Karachi',
  hour: '2-digit',
  minute: '2-digit',
});
const priceFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
function dateLabel(row: any) {
  if (!row.date) return 'Opening';
  const d = dateFmt.format(new Date(row.date + 'T12:00:00')).replaceAll(' ', '-');
  return d + (row.createdAt ? ', ' + timeFmt.format(new Date(row.createdAt)).toLowerCase() : '');
}
export function supplierStatement(s: any, a: any) {
  const sales: any[] = [],
    paid: any[] = [],
    advance: any[] = [];
  const purchases = new Map<string, any>(a.purchases.map((p: any) => [p.id, p]));
  const lookup = new Map<string, string>(a.purchases.map((p: any) => [p.id, ref(p)]));
  const row = (t: any, label: string, billed: number, received: number, to = '') => ({
    date: t.date || '',
    createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : '',
    label,
    billed,
    received,
    to,
  });
  if (s.openingBalance) sales.push(row({}, 'Old balance · OLD', cents(s.openingBalance), 0));
  for (const p of a.purchases) {
    const inv = ref(p);
    sales.push(
      row(
        p,
        'Purchase · ' +
          inv +
          ' — ' +
          p.items
            .map((i: any) => i.productName + ' × ' + i.qty + ' @ Rs ' + priceFmt.format(Number(i.costPrice)))
            .join(', '),
        cents(p.totalAmount),
        0,
      ),
    );
    for (const [label, value] of [
      ['Paid on purchase', p.paidAmount],
      ['Advance used', p.advanceUsed],
    ]) {
      if (!value) continue;
      const r = row(p, label + ' · ' + inv, 0, cents(value), inv);
      sales.push(r);
      paid.push(r);
      if (label === 'Advance used') advance.push(r);
    }
  }
  for (const p of a.payments) {
    const n = cents(p.amount),
      memo = p.note ? ' — ' + p.note : '';
    if (p.kind === 'opening') sales.push(row(p, 'Old balance · OLD' + memo, n, 0));
    if (p.kind === 'advance') advance.push(row(p, 'Advance paid' + memo, n, 0));
    if (p.kind === 'return') {
      const k = cents(p.credit),
        bill = purchases.get(p.purchaseId);
      const label =
        'Purchase return · ' +
        lookup.get(p.purchaseId) +
        ' — ' +
        (bill?.items[p.line]?.productName || 'Item') +
        ' × ' +
        p.qty +
        memo;
      sales.push(row(p, label, -n, -k));
      if (k) advance.push(row(p, label, k, 0));
    }
    if (p.kind === 'payment') {
      const splits = p.splits.map((x: any) => (lookup.get(x.id) || x.id) + ' · ' + money(x.value)).join('\n');
      const r = row(
        p,
        'Payment — ' + (p.purchaseId ? 'Invoice payment' : 'Overall payment') + ' · ' + p.method + memo,
        0,
        n,
        splits || 'General',
      );
      sales.push(r);
      paid.push(r);
    }
  }
  function section(
    title: string,
    info: string,
    heads: string[],
    entries: any[],
    footer: string,
    receipts = false,
  ) {
    let x = 0,
      y = 0;
    const rows = entries
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
      .map((r: any) => {
        x += r.billed;
        y += r.received;
        return [
          dateLabel(r),
          r.label,
          ...(receipts ? [r.to, money(r.received)] : [dash(r.billed), dash(r.received), money(x - y)]),
        ];
      })
      .reverse();
    return {
      title,
      info,
      heads,
      rows,
      total: receipts ? [footer, '', '', money(y)] : [footer, '', money(x), money(y), money(x - y)],
    };
  }
  return [
    section(
      'Purchase & payment ledger',
      'Every purchase and payment to ' +
        s.name +
        ', in one chronological statement. Returns reduce purchases and excess credit moves to advances.',
      ['Date', 'Entry', 'Purchased', 'Paid', 'Running balance'],
      sales,
      'Total',
    ),
    section(
      'Payment ledger',
      'Payments to ' + s.name + ' and applied advances, with the invoices they settled.',
      ['Date', 'Payment', 'Applied to', 'Amount'],
      paid,
      'Total paid',
      true,
    ),
    section(
      'Supplier advance ledger',
      'Advances and return credits available for future purchases.',
      ['Date', 'Entry', 'Added', 'Used', 'Balance'],
      advance,
      'Advance balance',
    ),
  ];
}
