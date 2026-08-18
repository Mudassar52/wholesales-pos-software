import { useState, useEffect } from 'react'
import { useOutletContext } from 'react-router-dom'
import { toast } from 'react-toastify'
import { useUpdateOrderMutation } from '../../store/slices/ordersApiSlice'
import Pagination from '../../components/ui/Pagination'

const SU_SHOPS_PAGE_SIZE = 12
const SU_INVOICES_PAGE_SIZE = 12

/* ─── Admin-style Stat Card ─── */
function StatCard({ iconBg, iconColor, icon, bgIcon, bgIconColor, label, value, sub }) {
  return (
    <div style={{
      background: '#fff', border: '1px solid #e2e8f0',
      borderRadius: '14px',
      padding: '13px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)',
      transition: 'transform .2s,box-shadow .2s', cursor: 'default',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,.1)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <div style={{ width: '34px', height: '34px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', background: iconBg, color: iconColor }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
        <i className={`fa-solid fa-${bgIcon}`} style={{ color: bgIconColor, fontSize: '14px', opacity: .3 }} />
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '20px', fontWeight: 900, lineHeight: 1, letterSpacing: '-.5px', color: iconColor }}>{value}</div>
      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{sub}</div>
    </div>
  )
}

/* ─── Print a single udhar invoice ─── */
function printUdharInvoiceOrder(order) {
  const w = window.open('', '_blank')
  if (!w) return
  const rowsHTML = (order.products || []).map((p, i) => `
    <tr>
      <td style="text-align:center;padding:8px">${i + 1}</td>
      <td style="padding:8px">${p.name}</td>
      <td style="text-align:center;padding:8px">${p.qty}</td>
      <td style="text-align:right;padding:8px">Rs ${Number(p.price || p.rate || 0).toLocaleString('en-PK')}</td>
      <td style="text-align:right;padding:8px;font-weight:700">Rs ${(Number(p.price || p.rate || 0) * (p.qty || 1)).toLocaleString('en-PK')}</td>
    </tr>`).join('')
  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"/><title>Invoice ${order.id}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',Arial,sans-serif;background:#e8e8e8;padding:24px 10px;display:flex;justify-content:center}
.page{background:#fff;width:100%;max-width:700px;border:1px solid #ccc;padding:28px 32px}
.header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:16px;margin-bottom:16px}
.title{font-size:22px;font-weight:900}
.inv-no{font-size:13px;color:#333;margin-top:4px}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:14px}
thead tr{background:#111;color:#fff}
thead th{padding:8px;text-align:left;font-size:11px;text-transform:uppercase}
tbody tr:nth-child(even){background:#fafafa}
.totals{margin-top:16px;display:flex;justify-content:flex-end}
.totals-box{width:260px}
.trow{display:flex;justify-content:space-between;padding:6px 0;font-size:13px}
.trow.grand{border-top:2px solid #111;font-weight:900;font-size:15px;padding-top:10px;margin-top:6px}
.footer{text-align:center;font-size:9.5px;color:#000;margin-top:16px;line-height:1.5}
</style>
<script>window.addEventListener('load',function(){if(window.screen.width>768){window.print();}});</script>
</head><body>
<div class="page">
  <div class="header">
    <div>
      <div class="title">Udhar Invoice</div>
      <div class="inv-no">Shop: ${order.shopName || ''}</div>
    </div>
    <div style="text-align:right">
      <div class="inv-no">Invoice: ${order.id}</div>
      <div class="inv-no">${order.date || ''} ${order.time || ''}</div>
    </div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Item</th><th style="text-align:center">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>${rowsHTML}</tbody>
  </table>
  <div class="totals">
    <div class="totals-box">
      <div class="trow"><span>Total</span><span>Rs ${Number(order.total || 0).toLocaleString('en-PK')}</span></div>
      <div class="trow"><span>Advance Paid</span><span>Rs ${Number(order.advance || 0).toLocaleString('en-PK')}</span></div>
      <div class="trow grand"><span>Balance Due</span><span>Rs ${Number(order.baki || 0).toLocaleString('en-PK')}</span></div>
    </div>
  </div>
  <div class="footer">Software Developed by Tech Riwaayat<br/>techriwaayat.com&nbsp;&nbsp;|&nbsp;&nbsp;03263555252</div>
</div>
</body></html>`
  w.document.write(html)
  w.document.close()
}

const fmt = n => 'Rs ' + Number(n).toLocaleString('en-PK')

// Format order ID
function fmtOrderId(id) {
  if (!id) return '—'
  return id
}

/* ─── Wasuli Modal ─── */
function WasuliModal({ order, onClose, onSave }) {
  const [amount, setAmount] = useState('')
  const remaining = order.baki || 0

  function handleSave() {
    const amt = Math.min(Number(amount) || 0, remaining)
    if (amt <= 0) return
    const newBaki = Math.max(0, remaining - amt)
    const newAdvance = (order.advance || 0) + amt
    const updated = { ...order, advance: newAdvance, baki: newBaki, payment: newBaki === 0 ? 'Paid' : 'Udaar' }
    onSave(updated)
  }

  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)',
      backdropFilter: 'blur(4px)', zIndex: 2000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
    }}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '28px', width: '100%', maxWidth: '420px', boxShadow: '0 24px 64px rgba(0,0,0,.18)' }}>
        <h3 style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '18px', color: '#1e293b', marginBottom: '6px' }}>
          <i className="fa-solid fa-hand-holding-dollar" style={{ color: '#10b981', marginRight: '8px' }} />
          Collect Payment
        </h3>
        <p style={{ color: '#64748b', fontSize: '13px', marginBottom: '4px' }}>{order.shopName}</p>
        <p style={{ color: '#94a3b8', fontSize: '12px', marginBottom: '20px' }}>Invoice: {fmtOrderId(order.id)}</p>

        <div style={{ background: '#f8fafc', borderRadius: '10px', padding: '14px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
            <span style={{ color: '#64748b', fontSize: '13px' }}>Total Amount</span>
            <span style={{ fontWeight: 700, fontSize: '13px' }}>{fmt(order.total)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
            <span style={{ color: '#64748b', fontSize: '13px' }}>Paid So Far</span>
            <span style={{ fontWeight: 700, fontSize: '13px', color: '#10b981' }}>{fmt(order.advance || 0)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: '8px', marginTop: '4px' }}>
            <span style={{ color: '#ef4444', fontWeight: 700, fontSize: '13px' }}>Balance Due</span>
            <span style={{ fontWeight: 800, fontSize: '15px', color: '#ef4444' }}>{fmt(remaining)}</span>
          </div>
        </div>

        <label style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', marginBottom: '6px', display: 'block' }}>Amount to collect (Rs)</label>
        <input
          type="number" min={1} max={remaining}
          value={amount} onChange={e => setAmount(e.target.value)}
          placeholder={`Max: Rs ${remaining.toLocaleString()}`}
          style={{ width: '100%', padding: '11px 14px', border: '1.5px solid #e2e8f0', borderRadius: '9px', fontSize: '14px', fontWeight: 600, outline: 'none', marginBottom: '6px', boxSizing: 'border-box' }}
          autoFocus
        />
        {Number(amount) > 0 && Number(amount) <= remaining && (
          <div style={{ fontSize: '12px', color: '#6366f1', marginBottom: '14px', fontWeight: 600 }}>
            Remaining after payment: {fmt(Math.max(0, remaining - Number(amount)))}
            {Number(amount) >= remaining && ' (Fully cleared!)'}
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
          <button onClick={onClose} style={{ flex: 1, padding: '11px', borderRadius: '9px', background: '#f1f5f9', color: '#1e293b', border: 'none', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
          <button onClick={handleSave} disabled={!amount || Number(amount) <= 0}
            style={{ flex: 2, padding: '11px', borderRadius: '9px', background: Number(amount) > 0 ? '#10b981' : '#e2e8f0', color: Number(amount) > 0 ? '#fff' : '#94a3b8', border: 'none', fontWeight: 700, cursor: 'pointer' }}>
            <i className="fa-solid fa-check" style={{ marginRight: '7px' }} /> Confirm Collection
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─── Invoice Detail Card (used in detail page) ─── */
function InvoiceDetailCard({ order, index, onWasuli }) {
  const fullyPaid = order.baki === 0 || order.payment === 'Paid'
  const paidPct = order.total > 0 ? Math.round(((order.advance || 0) / order.total) * 100) : 0

  return (
    <div style={{
      background: '#fff',
      border: `1.5px solid ${fullyPaid ? '#86efac' : '#fca5a5'}`,
      borderRadius: '14px', overflow: 'hidden',
      boxShadow: '0 2px 8px rgba(0,0,0,.07)',
    }}>
      <div style={{ height: '3px', background: fullyPaid ? '#10b981' : 'linear-gradient(90deg,#ef4444,#f97316)' }} />

      <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '10px', borderBottom: '1px solid #f1f5f9' }}>
        <div style={{ minWidth: '32px', height: '32px', borderRadius: '8px', background: fullyPaid ? '#dcfce7' : '#fee2e2', color: fullyPaid ? '#16a34a' : '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '13px' }}>
          {index + 1}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: '14px', color: '#1e293b' }}>{fmtOrderId(order.id)}</div>
          <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
            <i className="fa-regular fa-calendar" style={{ marginRight: '4px' }} />{order.date || ''}
            {order.time && <><i className="fa-regular fa-clock" style={{ margin: '0 4px 0 8px' }} />{order.time}</>}
          </div>
        </div>
        <button onClick={() => printUdharInvoiceOrder(order)} title="Print Invoice" style={{
          width: '30px', height: '30px', borderRadius: '8px', border: '1px solid #e2e8f0',
          background: '#f5f7fa', color: '#475569', cursor: 'pointer', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
          onMouseEnter={e => { e.currentTarget.style.background = '#dcfce7'; e.currentTarget.style.color = '#16a34a'; e.currentTarget.style.borderColor = '#16a34a' }}
          onMouseLeave={e => { e.currentTarget.style.background = '#f5f7fa'; e.currentTarget.style.color = '#475569'; e.currentTarget.style.borderColor = '#e2e8f0' }}
        >
          <i className="fa-solid fa-print" style={{ fontSize: '12px' }} />
        </button>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '14px', fontWeight: 800, color: fullyPaid ? '#10b981' : '#ef4444' }}>{fullyPaid ? 'Saaf ✓' : fmt(order.baki || 0)}</div>
          <div style={{ fontSize: '11px', color: '#94a3b8' }}>Total: {fmt(order.total)}</div>
        </div>
      </div>

      {order.products && order.products.length > 0 && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 40px 70px 80px', padding: '6px 16px', background: '#f8fafc', fontSize: '10px', fontWeight: 700, color: '#94a3b8', gap: '8px' }}>
            <span>Product</span><span style={{ textAlign: 'center' }}>Qty</span><span style={{ textAlign: 'right' }}>Rate</span><span style={{ textAlign: 'right' }}>Amount</span>
          </div>
          {order.products.map((p, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 40px 70px 80px', padding: '8px 16px', gap: '8px', alignItems: 'center', borderTop: '1px solid #f1f5f9', background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>{p.name}</span>
              <span style={{ fontSize: '12px', color: '#64748b', textAlign: 'center', fontWeight: 600 }}>×{p.qty}</span>
              <span style={{ fontSize: '11px', color: '#94a3b8', textAlign: 'right' }}>{fmt(p.price || p.rate || 0)}</span>
              <span style={{ fontSize: '13px', fontWeight: 700, color: '#16a34a', textAlign: 'right' }}>{fmt((p.price || p.rate || 0) * (p.qty || 1))}</span>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', margin: '12px 16px' }}>
        {[
          { label: 'Total',        val: fmt(order.total),        color: '#1e293b', bg: '#f1f5f9' },
          { label: 'Advance Diya', val: fmt(order.advance || 0), color: '#10b981', bg: '#dcfce7' },
          { label: 'Baki',         val: fmt(order.baki || 0),    color: '#ef4444', bg: '#fee2e2' },
        ].map(({ label, val, color, bg }) => (
          <div key={label} style={{ background: bg, borderRadius: '8px', padding: '8px', textAlign: 'center' }}>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 600, marginBottom: '2px' }}>{label}</div>
            <div style={{ fontWeight: 800, fontSize: '13px', color }}>{val}</div>
          </div>
        ))}
      </div>

      <div style={{ margin: '0 16px 12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#94a3b8', marginBottom: '4px' }}>
          <span>Payment Progress</span>
          <span style={{ fontWeight: 700, color: paidPct === 100 ? '#10b981' : '#16a34a' }}>{paidPct}%</span>
        </div>
        <div style={{ height: '5px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${paidPct}%`, background: paidPct === 100 ? '#10b981' : 'linear-gradient(90deg,#16a34a,#6366f1)', borderRadius: '999px', transition: 'width .4s' }} />
        </div>
      </div>

      <div style={{ padding: '0 16px 14px' }}>
        {!fullyPaid ? (
          <button onClick={() => onWasuli(order)} style={{ width: '100%', padding: '10px', borderRadius: '9px', background: 'linear-gradient(135deg,#10b981,#059669)', color: '#fff', border: 'none', fontWeight: 700, fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px' }}>
            <i className="fa-solid fa-hand-holding-dollar" /> Collect Payment
          </button>
        ) : (
          <div style={{ textAlign: 'center', padding: '8px', borderRadius: '9px', background: '#dcfce7', color: '#16a34a', fontWeight: 700, fontSize: '13px' }}>
            <i className="fa-solid fa-circle-check" style={{ marginRight: '6px' }} /> Fully Paid
          </div>
        )}
      </div>
    </div>
  )
}

/* ─── Shop Detail Page ─── */
function ShopDetailPage({ shopName, invoices, onBack, onWasuli }) {
  const totalBaki    = invoices.reduce((s, o) => s + (o.baki || 0), 0)
  const totalAdvance = invoices.reduce((s, o) => s + (o.advance || 0), 0)
  const totalAmount  = invoices.reduce((s, o) => s + (o.total || 0), 0)
  const pendingCount = invoices.filter(o => (o.baki || 0) > 0).length
  const fullyPaid    = totalBaki === 0

  const [invPage, setInvPage] = useState(1)
  const reversedInvoices = [...invoices].reverse()
  useEffect(() => { setInvPage(1) }, [shopName])
  const invTotalPages = Math.max(1, Math.ceil(reversedInvoices.length / SU_INVOICES_PAGE_SIZE))
  const pagedInvoices = reversedInvoices.slice((invPage - 1) * SU_INVOICES_PAGE_SIZE, invPage * SU_INVOICES_PAGE_SIZE)

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <button onClick={onBack} style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', background: '#f5f7fa', border: '1.5px solid #e2e8f0', color: '#475569', padding: '9px 16px', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = '#16a34a'; e.currentTarget.style.color = '#16a34a' }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.color = '#475569' }}
        >
          <i className="fa-solid fa-arrow-left" /> Back to List
        </button>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '20px', color: '#1e293b' }}>
            <i className="fa-solid fa-store" style={{ color: '#16a34a', marginRight: '8px' }} />{shopName}
          </div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
            {invoices.length} invoice{invoices.length !== 1 ? 's' : ''}
            {pendingCount > 0 && <span style={{ color: '#ef4444', fontWeight: 600 }}> · {pendingCount} pending</span>}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: '12px', marginBottom: '20px' }}>
        <StatCard label="Kul Raqam" value={fmt(totalAmount)} iconBg="#f1f5f9" iconColor="#1e293b" icon="receipt" bgIcon="file-invoice-dollar" bgIconColor="#1e293b" sub="Total billed" />
        <StatCard label="Total Advance" value={fmt(totalAdvance)} iconBg="#dcfce7" iconColor="#10b981" icon="circle-check" bgIcon="hand-holding-dollar" bgIconColor="#10b981" sub="Received so far" />
        <StatCard label="Total Baki" value={fullyPaid ? 'Saaf ✓' : fmt(totalBaki)} iconBg={fullyPaid ? '#dcfce7' : '#fee2e2'} iconColor={fullyPaid ? '#10b981' : '#ef4444'} icon={fullyPaid ? 'circle-check' : 'circle-exclamation'} bgIcon="triangle-exclamation" bgIconColor={fullyPaid ? '#10b981' : '#ef4444'} sub="Balance due" />
        <StatCard label="Invoices" value={invoices.length} iconBg="#ede9fe" iconColor="#6366f1" icon="file-invoice" bgIcon="layer-group" bgIconColor="#6366f1" sub={`${pendingCount} pending`} />
      </div>

      <div style={{ background: fullyPaid ? 'linear-gradient(135deg,#f0fdf4,#dcfce7)' : 'linear-gradient(135deg,#fff5f5,#ffe4e6)', border: `1.5px solid ${fullyPaid ? '#bbf7d0' : '#fecaca'}`, borderRadius: '14px', padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <div>
          <div style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600, marginBottom: '4px' }}>Total Balance Due</div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '26px', fontWeight: 900, color: fullyPaid ? '#10b981' : '#ef4444' }}>
            {fullyPaid ? 'All Cleared ✓' : fmt(totalBaki)}
          </div>
        </div>
        <i className={`fa-solid fa-${fullyPaid ? 'circle-check' : 'triangle-exclamation'}`} style={{ fontSize: '28px', color: fullyPaid ? '#10b981' : '#ef4444', opacity: .7 }} />
      </div>

      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', color: '#1e293b', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <i className="fa-solid fa-file-invoice" style={{ color: '#16a34a' }} />
        Invoice History ({invoices.length})
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(340px,1fr))', gap: '14px' }}>
        {pagedInvoices.map((order, i) => (
          <InvoiceDetailCard key={order.id} order={order} index={reversedInvoices.length - ((invPage - 1) * SU_INVOICES_PAGE_SIZE) - 1 - i} onWasuli={onWasuli} />
        ))}
      </div>

      <Pagination page={invPage} totalPages={invTotalPages} total={reversedInvoices.length} pageSize={SU_INVOICES_PAGE_SIZE} onPageChange={setInvPage} />
    </div>
  )
}

/* ─── Shop List Card (compact, navigates to detail) ─── */
function ShopListCard({ shopName, invoices, onClick }) {
  const totalBaki    = invoices.reduce((s, o) => s + (o.baki || 0), 0)
  const totalAdvance = invoices.reduce((s, o) => s + (o.advance || 0), 0)
  const totalAmount  = invoices.reduce((s, o) => s + (o.total || 0), 0)
  const pendingCount = invoices.filter(o => (o.baki || 0) > 0).length
  const fullyPaid    = totalBaki === 0

  return (
    <div onClick={onClick} style={{ background: '#fff', border: `2px solid ${fullyPaid ? '#86efac' : '#fca5a5'}`, borderRadius: '16px', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,.07)', cursor: 'pointer', transition: 'all .2s' }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,.12)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,.07)' }}
    >
      <div style={{ height: '4px', background: fullyPaid ? '#10b981' : 'linear-gradient(90deg,#ef4444,#f97316)' }} />
      <div style={{ padding: '16px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: '12px', background: fullyPaid ? '#dcfce7' : '#fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px', color: fullyPaid ? '#16a34a' : '#dc2626', flexShrink: 0 }}>
            <i className="fa-solid fa-store" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', color: '#1e293b' }}>{shopName}</div>
            <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
              {invoices.length} invoice{invoices.length !== 1 ? 's' : ''}
              {pendingCount > 0 && <span style={{ color: '#ef4444', fontWeight: 600 }}> · {pendingCount} pending</span>}
            </div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '17px', color: fullyPaid ? '#10b981' : '#ef4444' }}>
              {fullyPaid ? 'Saaf ✓' : fmt(totalBaki)}
            </div>
            {!fullyPaid && <div style={{ fontSize: '11px', color: '#94a3b8' }}>baki</div>}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '14px' }}>
          {[
            { label: 'Kul Raqam', val: fmt(totalAmount),  color: '#1e293b', bg: '#f1f5f9' },
            { label: 'Received',  val: fmt(totalAdvance), color: '#10b981', bg: '#dcfce7' },
            { label: 'Balance',   val: fullyPaid ? 'Saaf' : fmt(totalBaki), color: fullyPaid ? '#10b981' : '#ef4444', bg: fullyPaid ? '#dcfce7' : '#fee2e2' },
          ].map(({ label, val, color, bg }) => (
            <div key={label} style={{ background: bg, borderRadius: '8px', padding: '8px', textAlign: 'center' }}>
              <div style={{ fontSize: '9px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.4px', marginBottom: '2px' }}>{label}</div>
              <div style={{ fontWeight: 800, fontSize: '13px', color }}>{val}</div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '10px', borderTop: '1px solid #f1f5f9' }}>
          <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600 }}>
            <i className="fa-solid fa-clock" style={{ marginRight: '4px' }} />
            {pendingCount > 0 ? `${pendingCount} payment(s) pending` : 'All cleared'}
          </span>
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#16a34a', display: 'flex', alignItems: 'center', gap: '4px' }}>
            Invoices dekhein <i className="fa-solid fa-arrow-right" style={{ fontSize: '10px' }} />
          </span>
        </div>
      </div>
    </div>
  )
}

/* ─── Main Page ─── */
export default function SalesmanUdhar() {
  const { user } = useOutletContext() || {}
  const [orders, setOrders] = useState(() => {
    try { return JSON.parse(localStorage.getItem('salesman_orders') || '[]') } catch { return [] }
  })
  const [wasuliOrder, setWasuliOrder]   = useState(null)
  const [filter, setFilter]             = useState('baki')
  const [search, setSearch]             = useState('')
  const [selectedShop, setSelectedShop] = useState(null)
  const [page, setPage]                 = useState(1)

  const [updateOrder] = useUpdateOrderMutation()

  const myOrders = orders.filter(o => o.salesmanEmail === user?.email && o.payment === 'Udaar')

  const totalBaki    = myOrders.reduce((s, o) => s + (o.baki || 0), 0)
  const totalPaid    = myOrders.reduce((s, o) => s + (o.advance || 0), 0)
  const pendingCount = myOrders.filter(o => (o.baki || 0) > 0).length

  const shopMap = {}
  myOrders.forEach(o => {
    if (!shopMap[o.shopName]) shopMap[o.shopName] = []
    shopMap[o.shopName].push(o)
  })

  const filteredShops = Object.entries(shopMap).filter(([shopName, invoices]) => {
    const q = search.trim().toLowerCase()
    if (q && !shopName.toLowerCase().includes(q) && !invoices.some(o => o.id.toLowerCase().includes(q))) return false
    if (filter === 'baki') return invoices.some(o => (o.baki || 0) > 0)
    if (filter === 'saaf') return invoices.every(o => (o.baki || 0) === 0)
    return true
  })

  useEffect(() => { setPage(1) }, [search, filter])
  const suShopsTotalPages = Math.max(1, Math.ceil(filteredShops.length / SU_SHOPS_PAGE_SIZE))
  const pagedShops = filteredShops.slice((page - 1) * SU_SHOPS_PAGE_SIZE, page * SU_SHOPS_PAGE_SIZE)

  async function handleWasuliSave(updated) {
    // Update the local (offline) mirror first
    const newOrders = orders.map(o => o.id === updated.id ? updated : o)
    setOrders(newOrders)
    localStorage.setItem('salesman_orders', JSON.stringify(newOrders))
    setWasuliOrder(null)

    // Keep the canonical backend order's payment/advance in sync (best-effort)
    if (updated.backendId) {
      try {
        await updateOrder({
          id: updated.backendId,
          payment: updated.payment,
          advance: updated.advance || 0,
        }).unwrap()
        toast.success('Payment recorded.')
      } catch (err) {
        toast.warn('Saved on this device, but server sync failed — please retry when online.')
      }
    } else {
      toast.success('Payment recorded.')
    }
  }

  /* ── Detail Page ── */
  if (selectedShop) {
    const liveInvoices = orders.filter(o => o.salesmanEmail === user?.email && o.payment === 'Udaar' && o.shopName === selectedShop)
    return (
      <>
        <ShopDetailPage shopName={selectedShop} invoices={liveInvoices} onBack={() => setSelectedShop(null)} onWasuli={setWasuliOrder} />
        {wasuliOrder && <WasuliModal order={wasuliOrder} onClose={() => setWasuliOrder(null)} onSave={handleWasuliSave} />}
      </>
    )
  }

  /* ── List Page ── */
  return (
    <div>
      <div style={{ marginBottom: '20px' }}>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '22px', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <i className="fa-solid fa-hand-holding-dollar" style={{ color: '#16a34a' }} /> Udhar Management
        </div>
        <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Har shop ki alag alag invoices ke saath credit track karo</div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: '14px', marginBottom: '24px' }}>
        <StatCard label="Total Baki" value={fmt(totalBaki)} iconBg="#fee2e2" iconColor="#ef4444" icon="circle-exclamation" bgIcon="triangle-exclamation" bgIconColor="#ef4444" sub="Outstanding balance" />
        <StatCard label="Total Collected" value={fmt(totalPaid)} iconBg="#dcfce7" iconColor="#10b981" icon="circle-check" bgIcon="hand-holding-dollar" bgIconColor="#10b981" sub="Payments received" />
        <StatCard label="Pending Orders" value={pendingCount} iconBg="#fef9c3" iconColor="#f59e0b" icon="clock" bgIcon="hourglass-half" bgIconColor="#f59e0b" sub="Awaiting payment" />
        <StatCard label="Total Shops" value={Object.keys(shopMap).length} iconBg="#ede9fe" iconColor="#6366f1" icon="store" bgIcon="layer-group" bgIconColor="#6366f1" sub="With udhar history" />
      </div>

      <div style={{
        background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '13px 16px',
        display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '20px',
        boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)',
      }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
          <input
            value={search} onChange={e => setSearch(e.target.value)} placeholder="Shop name ya invoice ID se search..."
            style={{ width: '100%', padding: '10px 12px 10px 36px', border: '1px solid #e2e8f0', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', background: '#f5f7fa', color: '#1e293b', outline: 'none', boxSizing: 'border-box', transition: 'all .18s' }}
            onFocus={e => { e.target.style.borderColor = '#16a34a'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)'; e.target.style.background = '#fff' }}
            onBlur={e => { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = 'none'; e.target.style.background = '#f5f7fa' }}
          />
        </div>
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
          {[
            { key: 'baki', label: 'Pending',   icon: 'clock' },
            { key: 'saaf', label: 'Cleared',   icon: 'circle-check' },
            { key: 'all',  label: 'All Shops', icon: 'store' },
          ].map(t => {
            const isAct = filter === t.key
            return (
              <button key={t.key} onClick={() => setFilter(t.key)} style={{
                padding: '9px 14px', borderRadius: '9px',
                border: `1px solid ${isAct ? '#16a34a' : '#e2e8f0'}`,
                background: isAct ? '#16a34a' : '#f5f7fa',
                color: isAct ? '#fff' : '#64748b',
                fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12.5px',
                fontWeight: isAct ? 700 : 500, cursor: 'pointer', transition: 'all .18s', whiteSpace: 'nowrap',
              }}
                onMouseEnter={e => { if (!isAct) { e.currentTarget.style.borderColor = '#16a34a'; e.currentTarget.style.color = '#16a34a'; e.currentTarget.style.background = '#f0fdf4' } }}
                onMouseLeave={e => { if (!isAct) { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.color = '#64748b'; e.currentTarget.style.background = '#f5f7fa' } }}
              >
                <i className={`fa-solid fa-${t.icon}`} style={{ fontSize: '11px', marginRight: '5px' }} />{t.label}
              </button>
            )
          })}
        </div>
      </div>

      {filteredShops.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8' }}>
          <i className="fa-solid fa-store" style={{ fontSize: '40px', marginBottom: '14px', display: 'block' }} />
          {myOrders.length === 0 ? 'Koi udhar order nahi hai abhi tak.' : 'Is filter mein koi shop nahi mili.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
          {pagedShops.map(([shopName, invoices]) => (
            <ShopListCard key={shopName} shopName={shopName} invoices={invoices} onClick={() => setSelectedShop(shopName)} />
          ))}
        </div>
      )}

      <Pagination page={page} totalPages={suShopsTotalPages} total={filteredShops.length} pageSize={SU_SHOPS_PAGE_SIZE} onPageChange={setPage} />

      {wasuliOrder && <WasuliModal order={wasuliOrder} onClose={() => setWasuliOrder(null)} onSave={handleWasuliSave} />}
    </div>
  )
}
