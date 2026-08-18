import { useState, useMemo, useRef, useEffect } from 'react'
import { useOutletContext } from 'react-router-dom'
import { toast } from 'react-toastify'
import { confirmToast } from '../../utils/confirmToast'
import { useUpdateOrderMutation, useDeleteOrderMutation, useCreateOrderMutation } from '../../store/slices/ordersApiSlice'
import { useGetProductsQuery } from '../../store/slices/productsApiSlice'
import { useGetShopsQuery } from '../../store/slices/shopsApiSlice'
import { useGetUdharQuery } from '../../store/slices/udharApiSlice'
import { INITIAL_ORDERS } from './OrderManagement'
import { groupLedger, getBalance } from './UdharManagement'
import Pagination from '../../components/ui/Pagination'

const INVOICE_PAGE_SIZE = 12

export const fmt = n => '₨' + (Number(n) || 0).toLocaleString('en-PK')
export const orderTotal = o => (o.products || []).reduce((s, p) => s + p.qty * p.price, 0)

export const STATUS_COLORS = {
  pending:    { bg: '#fef9c3', color: '#b45309' },
  approved:   { bg: '#ede9fe', color: '#6d28d9' },
  dispatched: { bg: '#dcfce7', color: '#15803d' },
  completed:  { bg: '#dcfce7', color: '#16a34a' },
  cancelled:  { bg: '#fee2e2', color: '#dc2626' },
}
export const STATUS_LABELS = {
  pending: 'Pending', approved: 'Approved',
  dispatched: 'Dispatched', completed: 'Completed', cancelled: 'Cancelled',
}

export function buildInvoiceHTML(order, invoiceNumber, autoPrint = true, opts = {}) {
  const biz = (() => { try { return JSON.parse(localStorage.getItem('wholesale_biz') || '{}') } catch { return {} } })()
  const inv = (() => { try { return JSON.parse(localStorage.getItem('wholesale_inv') || '{}') } catch { return {} } })()
  const bizName     = biz.name       || 'WholesalePro'
  const ownerName   = biz.ownerName  || ''
  const ownerPhone  = biz.ownerPhone || ''
  const ownerName2  = biz.ownerName2  || ''
  const ownerPhone2 = biz.ownerPhone2 || ''
  const bizAddress  = biz.address    || 'Wholesale Distribution Center'
  const headerText  = inv.headerText || '' // Bismillah — set in Settings > Invoice Settings > Invoice Header Text
  const invNo       = invoiceNumber || order.id
  const orderDate   = order.date || ''
  const shopName    = order.shop || ''
  const orderTaker  = order.salesman || ''
  const customerName = order.customer || ''
  const customerPhone = order.phone || ''
  const shopAddress = opts.shopAddress || order.shopAddress || ''

  const grossTotal       = orderTotal(order)
  const advance          = Number(opts.advance ?? (order.payment === 'Udaar' ? order.advance : 0) ?? 0) || 0
  const discount         = Number(opts.discount ?? order.discount ?? 0) || 0
  const isAdvanceMode    = advance > 0
  const deduction        = isAdvanceMode ? advance : discount
  const deductionLabel   = isAdvanceMode ? 'Advance Paid' : 'Discount'
  const netTotal          = Math.max(0, grossTotal - deduction)
  const netLabel          = isAdvanceMode ? 'Remaining Udhar' : 'Total'
  const previousBalance = Number(opts.previousBalance ?? order.previousBalance ?? 0) || 0
  const totalBalance    = netTotal + previousBalance

  const fmtR = n => 'Rs ' + Number(n || 0).toLocaleString('en-PK')

  // Simple table mode (Date | Description | Amount) — used for Old Udhar / ledger-style entries.
  // Otherwise the normal Item / Qty / Ctn / Price / Total table is used.
  const simpleTable = !!opts.simpleTable
  const tableHeadHTML = simpleTable
    ? `<tr><th>Date</th><th>Description</th><th class="r">Amount</th></tr>`
    : `<tr><th>Item</th><th class="c">Qty</th><th class="c">Ctn</th><th class="r">Price</th><th class="r">Total</th></tr>`

  const rowsHTML = simpleTable
    ? (order.products || []).map(p => `
    <tr>
      <td class="it">${orderDate}</td>
      <td class="it">${p.name}</td>
      <td class="r">${fmtR(p.qty * p.price)}</td>
    </tr>`).join('')
    : (order.products || []).map(p => `
    <tr>
      <td class="it">${p.name}</td>
      <td class="c">${p.qty}</td>
      <td class="c">${p.ctn || 0}</td>
      <td class="r">${fmtR(p.price)}</td>
      <td class="r">${fmtR(p.qty * p.price)}</td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Invoice ${order.id}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  @page{size:80mm auto;margin:0}
  body{font-family:'Arial','Helvetica Neue',Helvetica,sans-serif;background:#d4d4d4;color:#000;display:flex;justify-content:center;padding:16px 0}
  .receipt{width:80mm;background:#fff;color:#000;padding:3mm 3.5mm 5mm}
  .center{text-align:center}
  .bismillah{font-size:12px;font-weight:700;color:#000;margin-bottom:3px;letter-spacing:.2px}
  .biz-name{font-size:16.5px;font-weight:900;color:#000;line-height:1.2;text-transform:uppercase;letter-spacing:.3px}
  .biz-address{font-size:10px;color:#000;margin-top:2px;line-height:1.35;font-weight:700}
  .owner-line{font-size:10px;color:#000;margin-top:1px;line-height:1.35;font-weight:700}
  .divider{border-top:1.2px solid #000;margin:6px 0}
  .divider.dashed{border-top:1px dashed #000}
  .info-block{margin:3px 0 2px}
  .row-line{display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:#000;margin:2.5px 0;font-weight:700}
  .info-line{font-size:10.5px;color:#000;margin:2.5px 0;font-weight:700}
  .info-line .lbl{font-weight:700}
  .box{padding:0;margin-top:6px}
  table{width:100%;border-collapse:collapse;font-size:8.5px;color:#000;margin-top:0;border:1px solid #000}
  thead th{padding:3px 2px;text-align:left;color:#000;font-size:7.5px;font-weight:800;text-transform:uppercase;letter-spacing:.1px;border:1px solid #000;background:#eee}
  thead th.c{text-align:center}
  thead th.r{text-align:right}
  tbody td{padding:2.5px 2px;color:#000;vertical-align:top;border:1px solid #000;font-size:8.5px}
  td.it{word-break:break-word;font-weight:600}
  td.c{text-align:center}
  td.r{text-align:right;white-space:nowrap;font-weight:700}
  .tot-box-wrap{display:flex;justify-content:flex-end}
  .tot-box{width:60%;margin-top:6px}
  .tot-table td{padding:3px 6px;font-size:8.5px;font-weight:700}
  .tot-table td:first-child{text-align:left}
  .tot-table tr.bold td{font-weight:800;font-size:9px}
  .tot-table tr.big td{font-size:9.5px}
  .footer{text-align:center;font-size:9.5px;color:#000;margin-top:8px;line-height:1.5}
  @media print{
    body{background:#fff;padding:0}
    .receipt{width:100%}
    .no-print{display:none!important}
  }
</style>
${autoPrint ? `<script>window.addEventListener('load',function(){window.print();});</script>` : ''}
</head>
<body>
<div class="receipt">
  <div class="center">
    ${headerText ? `<div class="bismillah">${headerText}</div>` : ''}
    <div class="biz-name">${bizName}</div>
    ${bizAddress ? `<div class="biz-address">${bizAddress}</div>` : ''}
    ${(ownerName || ownerPhone) ? `<div class="owner-line">${[ownerPhone, ownerName].filter(Boolean).join('  ')}</div>` : ''}
    ${(ownerName2 || ownerPhone2) ? `<div class="owner-line">${[ownerPhone2, ownerName2].filter(Boolean).join('  ')}</div>` : ''}
  </div>

  <div class="divider"></div>

  <div class="info-block">
    <div class="row-line"><span>Invoice # : ${invNo}</span><span>Date : ${orderDate}</span></div>
    <div class="info-line">Order Taker : ${orderTaker || '—'}</div>
    <div class="info-line">Shop : ${shopName}</div>
    ${shopAddress ? `<div class="info-line">Address : ${shopAddress}</div>` : ''}
    ${customerName ? `<div class="info-line">Customer : ${customerName}</div>` : ''}
    ${customerPhone ? `<div class="info-line">Phone : ${customerPhone}</div>` : ''}
  </div>

  <div class="box">
    <table>
      <thead>
        ${tableHeadHTML}
      </thead>
      <tbody>${rowsHTML}</tbody>
    </table>
  </div>

  <div class="tot-box-wrap">
    <div class="box tot-box">
      <table class="tot-table">
        <tbody>
          <tr><td>Gross Total</td><td class="r">${fmtR(grossTotal)}</td></tr>
          ${deduction > 0 ? `<tr><td>${deductionLabel}</td><td class="r">- ${fmtR(deduction)}</td></tr>` : ''}
          <tr class="bold"><td>${netLabel}</td><td class="r">${fmtR(netTotal)}</td></tr>
          ${previousBalance > 0 ? `
          <tr><td>Previous Udhar</td><td class="r">${fmtR(previousBalance)}</td></tr>
          <tr class="bold big"><td>Total Balance</td><td class="r">${fmtR(totalBalance)}</td></tr>` : ''}
        </tbody>
      </table>
    </div>
  </div>

  <div class="footer">Software Developed by Tech Riwaayat<br/>techriwaayat.com&nbsp;&nbsp;|&nbsp;&nbsp;0326-3555252</div>
</div>
<div class="no-print" style="text-align:center;margin-top:16px;padding-bottom:24px">
  <button onclick="window.print()" style="background:#111;color:#fff;border:none;padding:10px 28px;font-size:13px;font-weight:700;cursor:pointer;letter-spacing:.5px;border-radius:6px">
    Print Invoice
  </button>
</div>
</body></html>`
}

/* ─── Print a plain pick-list of products from one or more selected
   invoices — just Product name + Qty, nothing else. Used when products
   need to be physically pulled out of inventory. Quantities of the same
   product across multiple selected invoices are added together. ─── */
export function buildProductPickListHTML(selectedOrders, autoPrint = true) {
  const totals = new Map()
  selectedOrders.forEach(order => {
    (order.products || []).forEach(item => {
      const key = (item.name || '').trim()
      if (!key) return
      totals.set(key, (totals.get(key) || 0) + (Number(item.qty) || 0))
    })
  })
  const rows = Array.from(totals.entries())

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Product List</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  @page{size:80mm auto;margin:0}
  body{font-family:'Arial','Helvetica Neue',Helvetica,sans-serif;background:#d4d4d4;color:#000;display:flex;justify-content:center;padding:16px 0}
  .receipt{width:80mm;background:#fff;color:#000;padding:4mm 3.5mm 6mm}
  table{width:100%;border-collapse:collapse;font-size:11px;color:#000;border:1px solid #000}
  thead th{padding:7px 5px;text-align:left;color:#000;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.1px;border:1px solid #000;background:#eee}
  thead th.c{text-align:center}
  tbody td{padding:9px 5px;color:#000;vertical-align:top;border:1px solid #000;font-size:13px;font-weight:700}
  td.c{text-align:center}
  @media print{
    body{background:#fff;padding:0}
    .receipt{width:100%}
    .no-print{display:none!important}
  }
</style>
${autoPrint ? `<script>window.addEventListener('load',function(){window.print();});</script>` : ''}
</head>
<body>
<div class="receipt">
  <table>
    <thead><tr><th>Product</th><th class="c">Qty</th></tr></thead>
    <tbody>
      ${rows.map(([name, qty]) => `<tr><td>${name}</td><td class="c">${qty}</td></tr>`).join('')}
    </tbody>
  </table>
</div>
<div class="no-print" style="text-align:center;margin-top:16px;padding-bottom:24px">
  <button onclick="window.print()" style="background:#111;color:#fff;border:none;padding:10px 28px;font-size:13px;font-weight:700;cursor:pointer;letter-spacing:.5px;border-radius:6px">
    Print
  </button>
</div>
</body></html>`
}

/* ─── Small icon action button ─── */
function IconBtn({ onClick, bg, color, hoverBg, icon, title }) {
  return (
    <button onClick={onClick} title={title} style={{
      flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '10px', borderRadius: '10px', border: 'none',
      background: bg, color, fontSize: '14px', cursor: 'pointer', transition: 'all .18s',
    }}
      onMouseEnter={e => { e.currentTarget.style.background = hoverBg; e.currentTarget.style.transform = 'translateY(-1px)' }}
      onMouseLeave={e => { e.currentTarget.style.background = bg; e.currentTarget.style.transform = '' }}
    >
      <i className={`fa-solid ${icon}`} />
    </button>
  )
}

/* ─── Invoice Card ─── */
function InvoiceCard({ order, onPrint, onView, onEdit, onDelete, invNumber }) {
  const total = orderTotal(order)
  const sc = STATUS_COLORS[order.status] || STATUS_COLORS.pending
  const advAmt = order.payment === 'Udaar' ? (order.advance || 0) : 0
  const baki = Math.max(0, total - advAmt)
  const isPaid = order.payment === 'Paid'

  return (
    <div style={{
      background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '16px',
      overflow: 'hidden', transition: 'all .22s',
      boxShadow: '0 2px 8px rgba(0,0,0,.06)',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = '0 10px 30px rgba(0,0,0,.1)'; e.currentTarget.style.borderColor = '#c7d2fe' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,.06)'; e.currentTarget.style.borderColor = '#e2e8f0' }}
    >
      {/* Top color strip */}
      <div style={{ height: '5px', background: 'linear-gradient(90deg,#16a34a,#6366f1)' }} />

      <div style={{ padding: '16px 18px' }}>
        {/* Header row */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: 'linear-gradient(135deg,#dcfce7,#ede9fe)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <i className="fa-solid fa-file-invoice" style={{ color: '#16a34a', fontSize: '16px' }} />
            </div>
            <div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', color: '#1e293b', letterSpacing: '-.2px' }}>
                {invNumber || order.id}
              </div>
              <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '1px' }}>
                {order.date} · {order.time}
              </div>
            </div>
          </div>
          <span style={{ padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, background: sc.bg, color: sc.color, whiteSpace: 'nowrap' }}>
            {STATUS_LABELS[order.status]}
          </span>
        </div>

        {/* Info grid */}
        <div style={{ background: '#f8fafc', borderRadius: '10px', padding: '10px 12px', marginBottom: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            {[
              { icon: 'user', label: 'Customer', val: order.customer },
              { icon: 'store', label: 'Shop', val: order.shop },
              { icon: 'user-tie', label: 'Order Taker', val: order.salesman || '—' },
              { icon: 'boxes-stacked', label: 'Items', val: `${order.products.length} item${order.products.length !== 1 ? 's' : ''}` },
            ].map(({ icon, label, val }) => (
              <div key={label}>
                <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '1px' }}>
                  <i className={`fa-solid fa-${icon}`} style={{ marginRight: '3px' }} />{label}
                </div>
                <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{val}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Amount section */}
        <div style={{ borderRadius: '10px', border: `1.5px solid ${isPaid ? '#bbf7d0' : '#fde68a'}`, background: isPaid ? '#f0fdf4' : '#fffbeb', padding: '10px 13px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px' }}>Total Amount</div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '20px', color: '#1e293b', lineHeight: 1.1, marginTop: '2px' }}>{fmt(total)}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span style={{ display: 'inline-block', padding: '4px 12px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, background: isPaid ? '#dcfce7' : '#fef9c3', color: isPaid ? '#16a34a' : '#b45309' }}>
                <i className={`fa-solid fa-${isPaid ? 'circle-check' : 'clock'}`} style={{ marginRight: '4px' }} />
                {isPaid ? 'Paid' : 'Udaar'}
              </span>
              {!isPaid && baki > 0 && (
                <div style={{ fontSize: '11px', color: '#dc2626', fontWeight: 700, marginTop: '4px' }}>
                  Due: {fmt(baki)}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Action icons */}
        <div style={{ display: 'flex', gap: '7px' }}>
          <IconBtn onClick={() => onView(order)}   bg="#dcfce7" color="#15803d" hoverBg="#bbf7d0" icon="fa-eye"            title="View Invoice" />
          <IconBtn onClick={() => onPrint(order)}  bg="#ede9fe" color="#6d28d9" hoverBg="#ddd6fe" icon="fa-print"          title="Print Invoice" />
          <IconBtn onClick={() => onEdit(order)}   bg="#fef9c3" color="#b45309" hoverBg="#fef08a" icon="fa-pen-to-square" title="Edit Invoice" />
          <IconBtn onClick={() => onDelete(order)} bg="#fee2e2" color="#dc2626" hoverBg="#fecaca" icon="fa-trash"         title="Delete Invoice" />
        </div>
      </div>
    </div>
  )
}

/* ─── Invoice List Row (List View) ─── */
function InvoiceListRow({ order, onPrint, onView, onEdit, onDelete, invNumber, selected, onToggleSelect }) {
  const total = orderTotal(order)
  const sc = STATUS_COLORS[order.status] || STATUS_COLORS.pending
  const advAmt = order.payment === 'Udaar' ? (order.advance || 0) : 0
  const baki = Math.max(0, total - advAmt)
  const isPaid = order.payment === 'Paid'

  return (
    <div style={{
      background: '#fff', border: selected ? '1.5px solid #6366f1' : '1.5px solid #e2e8f0', borderRadius: '13px',
      overflow: 'hidden', transition: 'all .2s',
      boxShadow: selected ? '0 4px 16px rgba(99,102,241,.18)' : '0 1px 3px rgba(0,0,0,.05)',
      display: 'flex', flexDirection: 'column', position: 'relative',
    }}
      className="inv-list-row"
      onMouseEnter={e => { e.currentTarget.style.borderColor = '#bbf7d0'; e.currentTarget.style.boxShadow = '0 8px 22px rgba(0,0,0,.09)'; e.currentTarget.style.transform = 'translateY(-2px)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = selected ? '#6366f1' : '#e2e8f0'; e.currentTarget.style.boxShadow = selected ? '0 4px 16px rgba(99,102,241,.18)' : '0 1px 3px rgba(0,0,0,.05)'; e.currentTarget.style.transform = '' }}
    >
      <label
        onClick={e => e.stopPropagation()}
        style={{
          position: 'absolute', top: '10px', right: '10px', width: '22px', height: '22px', borderRadius: '6px',
          border: selected ? 'none' : '1.5px solid #cbd5e1', background: selected ? '#6366f1' : '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', zIndex: 2,
          boxShadow: selected ? '0 2px 6px rgba(99,102,241,.35)' : 'none',
        }}
        title="Is invoice ko print ke liye select karein"
      >
        <input type="checkbox" checked={!!selected} onChange={() => onToggleSelect(order)} style={{ position: 'absolute', opacity: 0, width: '22px', height: '22px', cursor: 'pointer' }} />
        {selected && <i className="fa-solid fa-check" style={{ color: '#fff', fontSize: '11px' }} />}
      </label>

      <div style={{ padding: '14px 16px' }}>
        {/* Icon + Invoice # + Date + Status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', paddingRight: '26px' }}>
          <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: 'linear-gradient(135deg,#dcfce7,#ede9fe)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <i className="fa-solid fa-file-invoice" style={{ color: '#16a34a', fontSize: '15px' }} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '14px', color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {invNumber || order.id}
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8' }}>{order.date} · {order.time}</div>
          </div>
          <span style={{ padding: '4px 10px', borderRadius: '20px', fontSize: '10.5px', fontWeight: 700, background: sc.bg, color: sc.color, whiteSpace: 'nowrap', flexShrink: 0 }}>
            {STATUS_LABELS[order.status]}
          </span>
        </div>

        {/* Customer / Shop / Order Taker */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
          <div>
            <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px' }}><i className="fa-solid fa-user" style={{ marginRight: '4px' }} />Customer</div>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{order.customer}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px' }}><i className="fa-solid fa-store" style={{ marginRight: '4px' }} />Shop</div>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{order.shop}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px' }}><i className="fa-solid fa-user-tie" style={{ marginRight: '4px' }} />Order Taker</div>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{order.salesman || '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px' }}>Payment</div>
            <span style={{ display: 'inline-block', marginTop: '1px', padding: '2px 9px', borderRadius: '20px', fontSize: '10.5px', fontWeight: 700, background: isPaid ? '#dcfce7' : '#fef9c3', color: isPaid ? '#16a34a' : '#b45309' }}>
              <i className={`fa-solid fa-${isPaid ? 'circle-check' : 'clock'}`} style={{ marginRight: '3px' }} />
              {isPaid ? 'Paid' : 'Udaar'}
            </span>
          </div>
        </div>

        {/* Amount */}
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '19px', color: '#1e293b' }}>{fmt(total)}</div>
          {!isPaid && baki > 0 && (
            <div style={{ fontSize: '11px', color: '#dc2626', fontWeight: 700 }}>Due: {fmt(baki)}</div>
          )}
        </div>
      </div>

      {/* Actions */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: '6px', padding: '10px 16px', borderTop: '1px solid #e2e8f0', background: '#f8fafc' }}>
        <IconBtn onClick={() => onView(order)}     bg="#dcfce7" color="#15803d" hoverBg="#bbf7d0" icon="fa-eye"            title="View Invoice" />
        <IconBtn onClick={() => onPrint(order)}    bg="#ede9fe" color="#6d28d9" hoverBg="#ddd6fe" icon="fa-print"          title="Print Invoice" />
        <IconBtn onClick={() => onEdit(order)}     bg="#fef9c3" color="#b45309" hoverBg="#fef08a" icon="fa-pen-to-square" title="Edit Invoice" />
        <IconBtn onClick={() => onDelete(order)}   bg="#fee2e2" color="#dc2626" hoverBg="#fecaca" icon="fa-trash"         title="Delete Invoice" />
      </div>
    </div>
  )
}

/* ─── New Invoice Modal (adds a complete invoice directly) ─── */
function NewInvoiceModal({ isOpen, onClose, onPlace, products = [], shops = [] }) {
  const [customer, setCustomer] = useState('')
  const [shop, setShop] = useState('')
  const [phone, setPhone] = useState('')
  const [payment, setPayment] = useState('Paid')
  const [advance, setAdvance] = useState('')
  const [priceMode, setPriceMode] = useState('retail') // 'retail' | 'wholesale'
  const [rows, setRows] = useState([{ id: 1, name: '', qty: 1, price: 0, ctn: '' }])
  const [error, setError] = useState('')
  const [prodSuggestions, setProdSuggestions] = useState({ id: null, list: [] })
  const [custSuggestions, setCustSuggestions] = useState([])
  const [saving, setSaving] = useState(false)
  const nextId = useRef(2)

  if (!isOpen) return null

  const inputStyle = {
    width: '100%', padding: '10px 13px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
    fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
    background: '#f5f7fa', outline: 'none', boxSizing: 'border-box',
  }
  const labelStyle = { fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'block' }

  const addRow = () => setRows(r => [...r, { id: nextId.current++, name: '', qty: 1, price: 0, ctn: '' }])
  const removeRow = id => { setRows(r => r.filter(x => x.id !== id)); if (prodSuggestions.id === id) setProdSuggestions({ id: null, list: [] }) }
  const updateRow = (id, field, val) => setRows(r => r.map(x => x.id === id ? { ...x, [field]: val } : x))

  const handleCustomerSearch = (val) => {
    setCustomer(val)
    if (val.trim().length < 1) { setCustSuggestions([]); return }
    const q = val.toLowerCase()
    setCustSuggestions(shops.filter(s => s.owner?.toLowerCase().includes(q) || s.name?.toLowerCase().includes(q)).slice(0, 6))
  }
  const selectShop = (s) => { setCustomer(s.owner); setShop(s.name); setPhone(s.phone || ''); setCustSuggestions([]) }

  const handleProductSearch = (rowId, val) => {
    updateRow(rowId, 'name', val)
    if (val.trim().length < 1) { setProdSuggestions({ id: null, list: [] }); return }
    const matches = products.filter(p => p.name.toLowerCase().includes(val.toLowerCase())).slice(0, 6)
    setProdSuggestions({ id: rowId, list: matches })
  }
  const priceForProduct = p => (priceMode === 'wholesale' && p.wholesale > 0) ? p.wholesale : p.selling

  const selectProduct = (rowId, product) => {
    setRows(r => r.map(x => x.id === rowId ? { ...x, name: product.name, price: priceForProduct(product) } : x))
    setProdSuggestions({ id: null, list: [] })
  }

  const total = rows.reduce((s, r) => s + (r.qty || 0) * (r.price || 0), 0)
  const advanceAmt = payment === 'Udaar' ? (parseInt(advance) || 0) : 0
  const remaining = Math.max(0, total - advanceAmt)

  const handleClose = () => {
    setCustomer(''); setShop(''); setPhone(''); setPayment('Paid'); setAdvance(''); setPriceMode('retail')
    setRows([{ id: 1, name: '', qty: 1, price: 0, ctn: '' }]); setError('')
    setProdSuggestions({ id: null, list: [] }); setCustSuggestions([]); nextId.current = 2
    onClose()
  }

  const handlePlace = async () => {
    if (!customer.trim()) { setError('Customer ka naam zaroori hai.'); return }
    const prods = rows.filter(r => r.name.trim() && r.qty > 0).map(r => ({ name: r.name.trim(), qty: parseInt(r.qty) || 1, price: parseInt(r.price) || 0, ctn: parseInt(r.ctn) || 0 }))
    if (!prods.length) { setError('Kam se kam ek product add karo.'); return }
    setSaving(true)
    const ok = await onPlace({
      customer: customer.trim(), shop: shop.trim() || customer.trim(), phone: phone.trim(),
      salesman: '', payment, advance: advanceAmt, status: 'completed', products: prods, priceMode,
    })
    setSaving(false)
    if (ok) handleClose()
  }

  return (
    <div onClick={e => { if (e.target === e.currentTarget) handleClose() }} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', backdropFilter: 'blur(4px)',
      zIndex: 2000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: '20px', overflowY: 'auto',
    }}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '24px', width: '100%', maxWidth: '640px', boxShadow: '0 24px 64px rgba(0,0,0,.18)', margin: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '19px' }}>
            <i className="fa-solid fa-file-circle-plus" style={{ color: '#16a34a', marginRight: '8px' }} />New Invoice
          </div>
          <button onClick={handleClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px' }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <div style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '18px' }}>Yeh invoice seedha Completed status ke sath banega.</div>

        {error && <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px 13px', fontSize: '13px', color: '#dc2626', marginBottom: '14px', fontWeight: 600 }}>{error}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }} className="no-half">
          <div style={{ position: 'relative' }}>
            <label style={labelStyle}><i className="fa-solid fa-user" style={{ marginRight: '4px' }} />Customer Name <span style={{ color: '#ef4444' }}>*</span></label>
            <input style={inputStyle} type="text" placeholder="Naam likhein ya shop se select karein..." value={customer} onChange={e => handleCustomerSearch(e.target.value)} />
            {custSuggestions.length > 0 && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 3000, background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '10px', boxShadow: '0 8px 24px rgba(0,0,0,.12)', marginTop: '4px', maxHeight: '180px', overflowY: 'auto' }}>
                {custSuggestions.map(s => (
                  <div key={s.id || s._id || s.name} onMouseDown={() => selectShop(s)}
                    style={{ padding: '9px 13px', cursor: 'pointer', fontSize: '12.5px', borderBottom: '1px solid #f1f5f9' }}
                    onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                  >
                    <div style={{ fontWeight: 700, color: '#1e293b' }}>{s.owner}</div>
                    <div style={{ color: '#94a3b8', fontSize: '11px' }}><i className="fa-solid fa-store" style={{ marginRight: '4px' }} />{s.name}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div>
            <label style={labelStyle}><i className="fa-solid fa-store" style={{ marginRight: '4px' }} />Shop Name</label>
            <input style={inputStyle} type="text" placeholder="e.g. Al-Noor Store" value={shop} onChange={e => setShop(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}><i className="fa-solid fa-phone" style={{ marginRight: '4px' }} />Customer Phone</label>
            <input style={inputStyle} type="text" placeholder="03067251356" inputMode="numeric" maxLength={11} value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} />
          </div>
          <div>
            <label style={labelStyle}><i className="fa-solid fa-credit-card" style={{ marginRight: '4px' }} />Payment Type</label>
            <select style={inputStyle} value={payment} onChange={e => { setPayment(e.target.value); setAdvance('') }}>
              <option value="Paid">Paid</option>
              <option value="Udaar">Udaar (Credit)</option>
            </select>
          </div>
        </div>

        {payment === 'Udaar' && (
          <div style={{ background: '#fef9c3', border: '1.5px solid #fde68a', borderRadius: '10px', padding: '13px 15px', marginBottom: '14px' }}>
            <label style={labelStyle}>Advance Paid (Rs)</label>
            <input style={inputStyle} type="number" min="0" max={total} placeholder="0" value={advance} onChange={e => setAdvance(e.target.value)} />
            <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '5px' }}>
              Total: {fmt(total)} — Baki rahega: <strong style={{ color: '#dc2626' }}>{fmt(remaining)}</strong>
            </div>
          </div>
        )}

        {/* Price Mode */}
        <div style={{ marginBottom: '14px' }}>
          <label style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'block' }}>
            <i className="fa-solid fa-tags" style={{ marginRight: '4px' }} />Price Mode
          </label>
          <div style={{ display: 'flex', background: '#f5f7fa', border: '1.5px solid #e2e8f0', borderRadius: '9px', padding: '3px', maxWidth: '260px' }}>
            {[
              { key: 'retail', label: 'Retail', icon: 'store' },
              { key: 'wholesale', label: 'Wholesale', icon: 'boxes-stacked' },
            ].map(m => (
              <button key={m.key} type="button" onClick={() => {
                setPriceMode(m.key)
                setRows(r => r.map(row => {
                  const prod = products.find(p => p.name === row.name)
                  return prod ? { ...row, price: (m.key === 'wholesale' && prod.wholesale > 0) ? prod.wholesale : prod.selling } : row
                }))
              }} style={{
                flex: 1, padding: '7px 10px', borderRadius: '7px', border: 'none', cursor: 'pointer',
                background: priceMode === m.key ? '#16a34a' : 'transparent',
                color: priceMode === m.key ? '#fff' : '#64748b',
                fontSize: '12.5px', fontWeight: 700, fontFamily: "'Plus Jakarta Sans',sans-serif",
                transition: 'all .15s',
              }}>
                <i className={`fa-solid fa-${m.icon}`} style={{ marginRight: '6px' }} />{m.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.5px' }}>
            <i className="fa-solid fa-boxes-stacked" style={{ marginRight: '5px' }} />Products
          </div>
          <button onClick={addRow} style={{ display: 'flex', alignItems: 'center', gap: '5px', background: '#dcfce7', color: '#15803d', border: 'none', padding: '5px 10px', borderRadius: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
            <i className="fa-solid fa-plus" /> Add Item
          </button>
        </div>

        {rows.map((row, idx) => (
          <div key={row.id} style={{ marginBottom: '8px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: '8px', alignItems: 'end' }} className="prod-row-grid">
              <div style={{ position: 'relative' }}>
                {idx === 0 && <label style={labelStyle}>Product Name</label>}
                <input style={inputStyle} type="text" placeholder="Search product..." value={row.name}
                  onChange={e => handleProductSearch(row.id, e.target.value)}
                  onBlur={() => setTimeout(() => setProdSuggestions(s => s.id === row.id ? { id: null, list: [] } : s), 180)}
                />
                {prodSuggestions.id === row.id && prodSuggestions.list.length > 0 && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 3000, background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '10px', boxShadow: '0 8px 24px rgba(0,0,0,.12)', marginTop: '4px', maxHeight: '180px', overflowY: 'auto' }}>
                    {prodSuggestions.list.map(p => (
                      <div key={p.id || p._id} onMouseDown={() => selectProduct(row.id, p)}
                        style={{ padding: '9px 13px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', borderBottom: '1px solid #f1f5f9' }}
                        onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                        onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                      >
                        <div>
                          <div style={{ fontWeight: 600, color: '#1e293b' }}>{p.name}</div>
                          <div style={{ fontSize: '11px', color: '#94a3b8' }}>{p.cat} · Stock: {p.stock}</div>
                        </div>
                        <div style={{ fontWeight: 700, color: '#10b981', fontSize: '12px' }}>₨{priceForProduct(p).toLocaleString()}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                {idx === 0 && <label style={labelStyle}>Qty</label>}
                <input style={inputStyle} type="number" min="1" value={row.qty} onChange={e => updateRow(row.id, 'qty', parseInt(e.target.value) || 0)} />
              </div>
              <div>
                {idx === 0 && <label style={labelStyle}>Price (₨)</label>}
                <input style={inputStyle} type="number" min="0" value={row.price} onChange={e => updateRow(row.id, 'price', parseInt(e.target.value) || 0)} />
              </div>
              <button onClick={() => removeRow(row.id)}
                style={{ background: '#fee2e2', color: '#dc2626', border: 'none', width: '34px', height: '41px', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', marginTop: idx === 0 ? '22px' : '0', flexShrink: 0 }}>
                <i className="fa-solid fa-minus" />
              </button>
            </div>
          </div>
        ))}

        <div style={{ textAlign: 'right', marginTop: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', color: '#1e293b' }}>
          Total: <span style={{ color: '#16a34a' }}>{fmt(total)}</span>
        </div>

        <div style={{ display: 'flex', gap: '9px', marginTop: '20px' }}>
          <button onClick={handlePlace} disabled={saving} style={{
            flex: 1, padding: '12px', borderRadius: '9px', border: 'none',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700,
            cursor: saving ? 'default' : 'pointer', background: '#10b981', color: '#fff', opacity: saving ? .7 : 1,
          }}>
            <i className={`fa-solid ${saving ? 'fa-circle-notch fa-spin' : 'fa-check'}`} style={{ marginRight: '6px' }} />
            {saving ? 'Adding…' : 'Add Complete Invoice'}
          </button>
          <button onClick={handleClose} style={{ padding: '12px 18px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─── Edit Invoice Modal (fully editable) ─── */
function EditInvoiceModal({ order, onClose, onSave, products = [] }) {
  const [customer, setCustomer] = useState(order.customer || '')
  const [shop,     setShop]     = useState(order.shop || '')
  const [phone,    setPhone]    = useState(order.phone || '')
  const [payment,  setPayment]  = useState(order.payment || 'Paid')
  const [advance,  setAdvance]  = useState(order.advance || 0)
  const [status,   setStatus]   = useState(order.status || 'pending')
  const [rows,     setRows]     = useState(() => (order.products || []).map((p, i) => ({ rowId: i + 1, name: p.name, price: p.price, qty: p.qty })))
  const [saving,   setSaving]   = useState(false)
  const [error,    setError]    = useState('')
  const [addSearch, setAddSearch] = useState('')
  const [addSuggestions, setAddSuggestions] = useState([])
  const nextRowId = useRef(rows.length + 1)

  const total = rows.reduce((s, r) => s + r.qty * r.price, 0)

  const inputStyle = {
    width: '100%', padding: '10px 13px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
    fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
    background: '#f5f7fa', outline: 'none', boxSizing: 'border-box',
  }
  const labelStyle = { fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'block' }

  const changeQty = (rowId, delta) => setRows(rs => rs.map(r => r.rowId === rowId ? { ...r, qty: Math.max(1, r.qty + delta) } : r))
  const setQtyDirect = (rowId, val) => setRows(rs => rs.map(r => r.rowId === rowId ? { ...r, qty: Math.max(1, parseInt(val) || 1) } : r))
  const setPriceDirect = (rowId, val) => setRows(rs => rs.map(r => r.rowId === rowId ? { ...r, price: Math.max(0, parseInt(val) || 0) } : r))
  const deleteRow = (rowId) => setRows(rs => rs.filter(r => r.rowId !== rowId))

  const handleAddSearch = (val) => {
    setAddSearch(val)
    if (val.trim().length < 1) { setAddSuggestions([]); return }
    const q = val.toLowerCase()
    setAddSuggestions(products.filter(p => p.name.toLowerCase().includes(q)).slice(0, 6))
  }
  const addProduct = (p) => {
    setRows(rs => {
      const existing = rs.find(r => r.name === p.name)
      if (existing) return rs.map(r => r.rowId === existing.rowId ? { ...r, qty: r.qty + 1 } : r)
      return [...rs, { rowId: nextRowId.current++, name: p.name, price: p.selling, qty: 1 }]
    })
    setAddSearch(''); setAddSuggestions([])
  }

  async function handleSave() {
    if (!customer.trim()) { setError('Customer ka naam zaroori hai.'); return }
    if (!rows.length) { setError('Kam se kam ek product zaroori hai.'); return }
    setError('')
    setSaving(true)
    const ok = await onSave({
      customer: customer.trim(),
      shop: shop.trim() || customer.trim(),
      phone: phone.trim(),
      payment,
      status,
      advance: payment === 'Udaar' ? Number(advance) || 0 : 0,
      products: rows.map(r => ({ name: r.name, qty: r.qty, price: r.price, ctn: 0 })),
    })
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', backdropFilter: 'blur(4px)',
      zIndex: 2000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: '16px', overflowY: 'auto',
    }}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '22px', width: '100%', maxWidth: '620px', boxShadow: '0 24px 64px rgba(0,0,0,.18)', margin: 'auto', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '19px' }}>Edit Invoice</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px' }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <div style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '16px' }}>{order.id}</div>

        {error && <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px 13px', fontSize: '13px', color: '#dc2626', marginBottom: '14px', fontWeight: 600 }}>{error}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }} className="pos-checkout-grid">
          <div style={{ gridColumn: '1/-1' }}>
            <label style={labelStyle}>Customer Name <span style={{ color: '#ef4444' }}>*</span></label>
            <input style={inputStyle} value={customer} onChange={e => setCustomer(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}><i className="fa-solid fa-store" style={{ marginRight: '4px' }} />Shop Name</label>
            <input style={inputStyle} value={shop} onChange={e => setShop(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}><i className="fa-solid fa-phone" style={{ marginRight: '4px' }} />Phone Number</label>
            <input style={inputStyle} type="text" inputMode="numeric" maxLength={11} value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} />
          </div>
        </div>

        <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '8px' }}>
          <i className="fa-solid fa-boxes-stacked" style={{ marginRight: '5px' }} />Products
        </div>
        <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden', marginBottom: '10px', maxHeight: '220px', overflowY: 'auto' }}>
          {rows.length === 0 && (
            <div style={{ padding: '18px', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px' }}>Koi product nahi</div>
          )}
          {rows.map(r => (
            <div key={r.rowId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 12px', borderBottom: '1px solid #f1f5f9', fontSize: '12.5px', gap: '8px', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 120px', minWidth: 0, fontWeight: 700, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                <span style={{ fontSize: '10.5px', color: '#94a3b8' }}>Qty</span>
                <button onClick={() => changeQty(r.rowId, -1)} style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#f5f7fa', cursor: 'pointer', fontSize: '11px' }}>−</button>
                <input value={r.qty} onChange={e => setQtyDirect(r.rowId, e.target.value)} style={{ width: '34px', textAlign: 'center', padding: '4px 2px', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }} />
                <button onClick={() => changeQty(r.rowId, 1)} style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#f5f7fa', cursor: 'pointer', fontSize: '11px' }}>+</button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                <span style={{ fontSize: '10.5px', color: '#94a3b8' }}>Price</span>
                <input value={r.price} onChange={e => setPriceDirect(r.rowId, e.target.value)} style={{ width: '58px', textAlign: 'center', padding: '4px 2px', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }} />
              </div>
              <div style={{ fontWeight: 800, color: '#16a34a', minWidth: '64px', textAlign: 'right', flexShrink: 0 }}>{fmt(r.qty * r.price)}</div>
              <button onClick={() => deleteRow(r.rowId)} style={{ background: '#fee2e2', color: '#dc2626', border: 'none', width: '24px', height: '24px', borderRadius: '6px', cursor: 'pointer', fontSize: '10px', flexShrink: 0 }}>
                <i className="fa-solid fa-trash" />
              </button>
            </div>
          ))}
        </div>

        <div style={{ position: 'relative', marginBottom: '16px' }}>
          <input style={inputStyle} placeholder="+ Item add karne ke liye search karo..." value={addSearch} onChange={e => handleAddSearch(e.target.value)} />
          {addSuggestions.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid #e2e8f0', borderRadius: '9px', marginTop: '4px', boxShadow: '0 8px 24px rgba(0,0,0,.1)', zIndex: 10, maxHeight: '180px', overflowY: 'auto' }}>
              {addSuggestions.map(p => (
                <div key={p.id || p._id} onClick={() => addProduct(p)}
                  style={{ padding: '9px 13px', cursor: 'pointer', fontSize: '12.5px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                  onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                >
                  <div style={{ fontWeight: 700, color: '#1e293b' }}>{p.name}</div>
                  <div style={{ fontWeight: 700, color: '#10b981' }}>{fmt(p.selling)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f5f7fa', borderRadius: '9px', padding: '10px 14px', marginBottom: '16px' }}>
          <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#64748b' }}>Total</div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '19px', color: '#1e293b' }}>{fmt(total)}</div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }} className="pos-checkout-grid">
          <div>
            <label style={labelStyle}>Payment Status</label>
            <select style={inputStyle} value={payment} onChange={e => setPayment(e.target.value)}>
              <option value="Paid">Paid</option>
              <option value="Udaar">Udaar</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>Order Status</label>
            <select style={inputStyle} value={status} onChange={e => setStatus(e.target.value)}>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
            </select>
          </div>

          {payment === 'Udaar' && (
            <div style={{ gridColumn: '1/-1' }}>
              <label style={labelStyle}>Advance Paid (Rs)</label>
              <input style={inputStyle} type="number" min="0" max={total} value={advance} onChange={e => setAdvance(e.target.value)} />
              <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '4px' }}>
                Total: {fmt(total)} — Baki: {fmt(Math.max(0, total - (Number(advance) || 0)))}
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '9px', marginTop: '22px' }}>
          <button onClick={handleSave} disabled={saving} style={{
            flex: 1, padding: '11px', borderRadius: '9px', border: 'none',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700,
            cursor: saving ? 'default' : 'pointer', background: '#6366f1', color: '#fff', opacity: saving ? .7 : 1,
          }}>
            <i className="fa-solid fa-floppy-disk" style={{ marginRight: '5px' }} />{saving ? 'Saving…' : 'Save Changes'}
          </button>
          <button onClick={onClose} style={{
            padding: '11px 18px', borderRadius: '9px', border: '1px solid #e2e8f0',
            background: '#f5f7fa', color: '#64748b',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 600, cursor: 'pointer',
          }}>Cancel</button>
        </div>
        <style>{`@media(max-width:520px){.pos-checkout-grid{grid-template-columns:1fr !important;}}`}</style>
      </div>
    </div>
  )
}

function StatBox({ icon, label, value, color, bg, trend }) {
  return (
    <div style={{
      background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px',
      padding: '13px 16px',
      boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)', transition: 'all .2s',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,.1)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', color }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '20px', color: '#1e293b', lineHeight: 1 }}>{value}</div>
    </div>
  )
}

// Returns true if the order's date falls within the chosen quick-range.
// Falls back to including the order if its date can't be parsed, rather
// than silently hiding it.
export function isWithinDayFilter(order, dayFilter) {
  if (dayFilter === 'all') return true
  const raw = order.createdAt || order.date
  const d = new Date(raw)
  if (isNaN(d.getTime())) return true
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (dayFilter === 'today') return d >= startOfToday
  if (dayFilter === 'week') {
    const from = new Date(startOfToday); from.setDate(from.getDate() - 7)
    return d >= from
  }
  if (dayFilter === 'month') {
    const from = new Date(startOfToday); from.setMonth(from.getMonth() - 1)
    return d >= from
  }
  if (dayFilter === 'year') {
    const from = new Date(startOfToday); from.setFullYear(from.getFullYear() - 1)
    return d >= from
  }
  return true
}


export default function InvoiceSystem() {
  const ctx = useOutletContext() || {}
  const orders = ctx.sharedOrders ?? INITIAL_ORDERS

  const [updateOrder] = useUpdateOrderMutation()
  const [deleteOrder] = useDeleteOrderMutation()
  const [createOrder] = useCreateOrderMutation()
  const { data: products = [] } = useGetProductsQuery({})
  const { data: shops = [] } = useGetShopsQuery({})
  const { data: dbLedger = [] } = useGetUdharQuery()
  const udharLedger = useMemo(() => groupLedger(dbLedger), [dbLedger])

  const [search, setSearch] = useState('')
  const [dayFilter, setDayFilter] = useState('all')
  const [filterPayment, setFilterPayment] = useState('all')
  const [sort, setSort] = useState('newest')

  const [editOrder, setEditOrder] = useState(null)
  const [showNewInvoice, setShowNewInvoice] = useState(false)
  const [page, setPage] = useState(1)
  const [selectedIds, setSelectedIds] = useState(() => new Set())

  const toggleSelect = (order) => {
    const id = order._id || order.id
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const getInvoiceNumber = (order) => order.id || '—'
  const getShopAddress = (order) => shops.find(s => s.name === order.shop)?.address || ''
  // Customer's outstanding udhar balance from Udhar Management, carried onto this invoice as "Previous Udhar"
  const getPreviousUdhar = (order) => {
    const shop = shops.find(s => s.name === order.shop)
    if (!shop) return 0
    return Math.max(0, getBalance(udharLedger, shop.id))
  }

  const handlePrint = (order) => {
    const html = buildInvoiceHTML(order, getInvoiceNumber(order), true, { shopAddress: getShopAddress(order), previousBalance: getPreviousUdhar(order) })
    const blob = new Blob([html], { type: 'text/html' })
    const url  = URL.createObjectURL(blob)
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  const handleView = (order) => {
    const html = buildInvoiceHTML(order, getInvoiceNumber(order), false, { shopAddress: getShopAddress(order), previousBalance: getPreviousUdhar(order) })
    const blob = new Blob([html], { type: 'text/html' })
    const url  = URL.createObjectURL(blob)
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  const handleEdit = (order) => setEditOrder(order)

  const handleSaveEdit = async (changes) => {
    try {
      await updateOrder({ id: editOrder._id || editOrder.id, ...changes }).unwrap()
      toast.success('Invoice update ho gaya.')
      return true
    } catch {
      toast.error('Invoice update nahi ho saka.')
      return false
    }
  }

  const handleDelete = async (order) => {
    const ok = await confirmToast(`Invoice "${order.id}" delete karna chahte hain? Yeh wapas nahi ho sakta.`)
    if (!ok) return
    try {
      await deleteOrder(order._id || order.id).unwrap()
      toast.success('Invoice delete ho gaya.')
    } catch {
      toast.error('Invoice delete nahi ho saka.')
    }
  }

  const handlePlaceInvoice = async (data) => {
    try {
      await createOrder(data).unwrap()
      toast.success('Invoice add ho gaya!')
      return true
    } catch (err) {
      toast.error(err?.data?.message || 'Invoice add karne mein error aaya.')
      return false
    }
  }

  // Prints just Product + Qty (nothing else) for every currently-selected
  // invoice — this is what's used to pull the sold items out of inventory.
  const handlePrintSelected = () => {
    const selectedOrders = orders.filter(o => selectedIds.has(o._id || o.id))
    if (selectedOrders.length === 0) return
    const html = buildProductPickListHTML(selectedOrders, true)
    const blob = new Blob([html], { type: 'text/html' })
    const url  = URL.createObjectURL(blob)
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    let list = orders.filter(o => {
      const mc = o.status === 'completed' // Invoice System only ever shows completed invoices, never pending
      const mp = filterPayment === 'all' || o.payment === filterPayment
      const md = isWithinDayFilter(o, dayFilter)
      const mq = !q || o.id.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q) || o.shop.toLowerCase().includes(q)
      return mc && mp && md && mq
    })
    if (sort === 'newest') list = [...list].reverse()
    else if (sort === 'oldest') list = [...list]
    else if (sort === 'amount-h') list = [...list].sort((a, b) => orderTotal(b) - orderTotal(a))
    else if (sort === 'amount-l') list = [...list].sort((a, b) => orderTotal(a) - orderTotal(b))
    return list
  }, [orders, search, dayFilter, filterPayment, sort])

  useEffect(() => { setPage(1) }, [search, dayFilter, filterPayment, sort])
  const invSysTotalPages = Math.max(1, Math.ceil(filtered.length / INVOICE_PAGE_SIZE))
  const pagedInvoicesList = filtered.slice((page - 1) * INVOICE_PAGE_SIZE, page * INVOICE_PAGE_SIZE)

  // Stats always from completed orders only — those are the actual invoices
  const completedOrders = orders.filter(o => o.status === 'completed')
  const totalInvoices = completedOrders.length
  const paidCount    = completedOrders.filter(o => o.payment === 'Paid').length
  const udaarCount   = completedOrders.filter(o => o.payment === 'Udaar').length
  const totalRevenue = completedOrders.reduce((s, o) => s + orderTotal(o), 0)

  const selStyle = {
    padding: '9px 13px', border: '1.5px solid #e2e8f0', borderRadius: '10px',
    fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
    background: '#fff', outline: 'none', boxShadow: '0 1px 3px rgba(0,0,0,.06)', cursor: 'pointer',
  }

  return (
    <div>
      {/* ── Page Header ── */}
      <div style={{
        background: 'linear-gradient(135deg,#16a34a 0%,#6366f1 100%)',
        borderRadius: '18px', padding: '24px 28px', marginBottom: '24px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px',
        boxShadow: '0 4px 20px rgba(99,102,241,.25)',
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '6px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'rgba(255,255,255,.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <i className="fa-solid fa-file-invoice" style={{ color: '#fff', fontSize: '20px' }} />
            </div>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '24px', color: '#fff' }}>
              Invoice System
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button onClick={() => setShowNewInvoice(true)} style={{
            display: 'flex', alignItems: 'center', gap: '7px', background: '#fff', color: '#16a34a',
            border: 'none', padding: '10px 18px', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif",
            fontSize: '13.5px', fontWeight: 700, cursor: 'pointer', boxShadow: '0 2px 10px rgba(0,0,0,.1)',
          }}>
            <i className="fa-solid fa-plus" /> New Invoice
          </button>
          <div style={{ background: 'rgba(255,255,255,.18)', borderRadius: '12px', padding: '10px 18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fa-solid fa-receipt" style={{ color: '#fff', fontSize: '18px' }} />
            <div>
              <div style={{ fontSize: '10px', color: 'rgba(255,255,255,.75)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px' }}>Total Orders</div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '22px', color: '#fff', lineHeight: 1 }}>{totalInvoices}</div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Stats ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: '14px', marginBottom: '24px' }}>
        <StatBox icon="file-invoice"          label="Total Invoices"     value={totalInvoices} color="#16a34a" bg="#dcfce7" />
        <StatBox icon="circle-check"          label="Paid Orders"        value={paidCount}     color="#16a34a" bg="#dcfce7" />
        <StatBox icon="clock"                 label="Udaar Orders"       value={udaarCount}    color="#b45309" bg="#fef9c3" />
        <StatBox icon="circle-dollar-to-slot" label="Completed Revenue"  value={fmt(totalRevenue)} color="#6d28d9" bg="#ede9fe" />
      </div>

      {/* ── Filters ── */}
      <div style={{ background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '16px 18px', marginBottom: '20px', boxShadow: '0 1px 4px rgba(0,0,0,.05)' }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
            <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
            <input
              type="text" placeholder="Search by Invoice ID, customer or shop..."
              value={search} onChange={e => setSearch(e.target.value)}
              style={{ width: '100%', padding: '9px 12px 9px 36px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', background: '#f8fafc', color: '#1e293b', outline: 'none' }}
            />
          </div>
          <select value={dayFilter} onChange={e => setDayFilter(e.target.value)} style={selStyle}>
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="week">This Week</option>
            <option value="month">This Month</option>
            <option value="year">This Year</option>
          </select>
          <select value={filterPayment} onChange={e => setFilterPayment(e.target.value)} style={selStyle}>
            <option value="all">All Payment</option>
            <option value="Paid">Paid</option>
            <option value="Udaar">Udaar</option>
          </select>
          <select value={sort} onChange={e => setSort(e.target.value)} style={selStyle}>
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="amount-h">Amount: High to Low</option>
            <option value="amount-l">Amount: Low to High</option>
          </select>
          <button
            onClick={handlePrintSelected}
            disabled={selectedIds.size === 0}
            title={selectedIds.size === 0 ? 'Pehle invoices select karein (card ke upar-right corner checkbox se)' : `${selectedIds.size} invoice(s) ke products print karein`}
            style={{
              position: 'relative', display: 'flex', alignItems: 'center', gap: '8px',
              padding: '9px 16px', borderRadius: '10px', border: 'none',
              background: selectedIds.size === 0 ? '#e2e8f0' : '#6366f1',
              color: selectedIds.size === 0 ? '#94a3b8' : '#fff',
              fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700,
              cursor: selectedIds.size === 0 ? 'not-allowed' : 'pointer',
              boxShadow: selectedIds.size === 0 ? 'none' : '0 2px 8px rgba(99,102,241,.35)',
              whiteSpace: 'nowrap',
            }}
          >
            <i className="fa-solid fa-print" />
            Print
            {selectedIds.size > 0 && (
              <span style={{
                background: '#fff', color: '#6366f1', borderRadius: '20px', fontSize: '11px', fontWeight: 800,
                padding: '1px 7px', minWidth: '18px', textAlign: 'center',
              }}>{selectedIds.size}</span>
            )}
          </button>
          {selectedIds.size > 0 && (
            <button
              onClick={() => setSelectedIds(new Set())}
              title="Selection clear karein"
              style={{
                padding: '9px 12px', borderRadius: '10px', border: '1.5px solid #e2e8f0', background: '#fff',
                color: '#64748b', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 600, cursor: 'pointer',
              }}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          )}
        </div>
      </div>

      <div style={{ fontSize: '12.5px', color: '#64748b', marginBottom: '16px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
        <i className="fa-solid fa-filter" style={{ color: '#6366f1', fontSize: '11px' }} />
        <strong style={{ color: '#1e293b' }}>{filtered.length}</strong> invoice{filtered.length !== 1 ? 's' : ''} found
      </div>

      {filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '80px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px dashed #e2e8f0' }}>
          <i className="fa-solid fa-file-circle-xmark" style={{ fontSize: '52px', marginBottom: '16px', display: 'block', opacity: .25 }} />
          <div style={{ fontSize: '16px', fontWeight: 700, color: '#64748b', marginBottom: '6px' }}>No invoice found</div>
          <div style={{ fontSize: '13px' }}>Try changing filter or search</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: '14px' }} className="inv-grid">
          {pagedInvoicesList.map(o => (
            <InvoiceListRow
              key={o.id} order={o} invNumber={getInvoiceNumber(o)}
              onPrint={handlePrint} onView={handleView} onEdit={handleEdit} onDelete={handleDelete}
              selected={selectedIds.has(o._id || o.id)} onToggleSelect={toggleSelect}
            />
          ))}
        </div>
      )}

      <Pagination page={page} totalPages={invSysTotalPages} total={filtered.length} pageSize={INVOICE_PAGE_SIZE} onPageChange={setPage} />

      {editOrder && (
        <EditInvoiceModal order={editOrder} onClose={() => setEditOrder(null)} onSave={handleSaveEdit} products={products} />
      )}

      <NewInvoiceModal isOpen={showNewInvoice} onClose={() => setShowNewInvoice(false)} onPlace={handlePlaceInvoice} products={products} shops={shops} />

      <div style={{ textAlign: 'center', padding: '24px 0 6px', color: '#94a3b8', fontSize: '12px' }}>
        WholesalePro Management System © 2026
      </div>
      <style>{`
        @media(max-width:480px){
          .inv-grid{grid-template-columns:1fr !important;}
        }
      `}</style>
    </div>
  )
}
