import { useMemo, useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'react-toastify'
import { confirmToast } from '../../utils/confirmToast'
import { getAllCategories } from '../../utils/categories'
import { useGetProductsQuery, useUpdateProductMutation } from '../../store/slices/productsApiSlice'
import Pagination from '../../components/ui/Pagination'

const SUPPLIER_PAGE_SIZE = 12
const LEDGER_PAGE_SIZE = 8

const ACCENT  = '#16a34a'
const ACCENT2 = '#6366f1'
const STORE_KEY    = 'wholesale_suppliers'
const PURCHASES_KEY = 'wholesale_purchases'
const PAYMENTS_KEY  = 'wholesale_supplier_payments'

/* ─── Storage helpers ─── */
export function loadSuppliers() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]') } catch { return [] }
}
function saveSuppliers(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list)) } catch {}
  window.dispatchEvent(new Event('storage'))
}
export function loadPurchases() {
  try { return JSON.parse(localStorage.getItem(PURCHASES_KEY) || '[]') } catch { return [] }
}
function savePurchases(list) {
  try { localStorage.setItem(PURCHASES_KEY, JSON.stringify(list)) } catch {}
  window.dispatchEvent(new Event('storage'))
}
export function loadSupplierPayments() {
  try { return JSON.parse(localStorage.getItem(PAYMENTS_KEY) || '[]') } catch { return [] }
}
function saveSupplierPayments(list) {
  try { localStorage.setItem(PAYMENTS_KEY, JSON.stringify(list)) } catch {}
  window.dispatchEvent(new Event('storage'))
}

export const fmt = n => '₨' + (Number(n) || 0).toLocaleString('en-PK')
const todayISO = () => new Date().toISOString().slice(0, 10)

function paymentStatusOf(totalAmount, paidAmount) {
  if (paidAmount <= 0) return 'Unpaid'
  if (paidAmount >= totalAmount) return 'Paid'
  return 'Partial'
}
const statusStyle = {
  Paid:    { bg: '#dcfce7', color: '#15803d', icon: 'circle-check' },
  Partial: { bg: '#fef9c3', color: '#b45309', icon: 'hourglass-half' },
  Unpaid:  { bg: '#fee2e2', color: '#dc2626', icon: 'circle-exclamation' },
}

const inputStyle = {
  width: '100%', padding: '10px 13px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
  fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
  background: '#f5f7fa', outline: 'none', boxSizing: 'border-box',
}
const labelStyle = { fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'block' }

/* ─── Balance helpers (exported so Dashboard/Reports can reuse if needed) ─── */
export function supplierPurchasedTotal(supplierId, suppliers, purchases) {
  const supplier = suppliers.find(s => String(s.id) === String(supplierId))
  const opening = Number(supplier?.openingBalance) || 0
  const purchased = purchases.filter(p => String(p.supplierId) === String(supplierId)).reduce((s, p) => s + (p.totalAmount || 0), 0)
  return opening + purchased
}
export function supplierPaidTotal(supplierId, purchases, payments) {
  const paidAtPurchase = purchases.filter(p => String(p.supplierId) === String(supplierId)).reduce((s, p) => s + (p.paidAmount || 0), 0)
  const paidLater = payments.filter(p => String(p.supplierId) === String(supplierId)).reduce((s, p) => s + (p.amount || 0), 0)
  return paidAtPurchase + paidLater
}
export function supplierBalanceDue(supplierId, suppliers, purchases, payments) {
  return Math.max(0, supplierPurchasedTotal(supplierId, suppliers, purchases) - supplierPaidTotal(supplierId, purchases, payments))
}

/* ─── Printable Purchase Invoice (product name + qty for inventory reference) ─── */
export function buildSupplierPurchaseInvoiceHTML(purchase, supplier, autoPrint = true) {
  const biz = (() => { try { return JSON.parse(localStorage.getItem('wholesale_biz') || '{}') } catch { return {} } })()
  const bizName    = biz.name    || 'WholesalePro'
  const bizAddress = biz.address || 'Wholesale Distribution Center'
  const fmtR = n => 'Rs ' + Number(n || 0).toLocaleString('en-PK')
  const due = Math.max(0, (purchase.totalAmount || 0) - (purchase.paidAmount || 0))

  const rowsHTML = (purchase.items || []).map(it => `
    <tr>
      <td class="it">${it.productName}</td>
      <td class="c">${it.qty}</td>
      <td class="r">${fmtR(it.costPrice)}</td>
      <td class="r">${fmtR(it.qty * it.costPrice)}</td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Purchase Invoice ${purchase.billNo || purchase.id}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  @page{size:80mm auto;margin:0}
  body{font-family:'Arial','Helvetica Neue',Helvetica,sans-serif;background:#d4d4d4;color:#000;display:flex;justify-content:center;padding:16px 0}
  .receipt{width:80mm;background:#fff;color:#000;padding:3mm 3.5mm 5mm}
  .center{text-align:center}
  .biz-name{font-size:16.5px;font-weight:900;color:#000;line-height:1.2;text-transform:uppercase;letter-spacing:.3px}
  .biz-address{font-size:10px;color:#000;margin-top:2px;line-height:1.35;font-weight:700}
  .tag{font-size:10px;color:#000;margin-top:3px;font-weight:800;letter-spacing:.5px}
  .divider{border-top:1.2px solid #000;margin:6px 0}
  .info-block{margin:3px 0 2px}
  .row-line{display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:#000;margin:2.5px 0;font-weight:700}
  .info-line{font-size:10.5px;color:#000;margin:2.5px 0;font-weight:700}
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
  .tot-box{width:65%;margin-top:6px}
  .tot-table td{padding:3px 6px;font-size:8.5px;font-weight:700}
  .tot-table td:first-child{text-align:left}
  .tot-table tr.bold td{font-weight:800;font-size:9.5px}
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
    <div class="biz-name">${bizName}</div>
    ${bizAddress ? `<div class="biz-address">${bizAddress}</div>` : ''}
    <div class="tag">SUPPLIER PURCHASE INVOICE</div>
  </div>

  <div class="divider"></div>

  <div class="info-block">
    <div class="row-line"><span>Invoice # : ${purchase.billNo || purchase.id}</span><span>Date : ${purchase.date || ''}</span></div>
    <div class="info-line">Supplier : ${supplier?.name || purchase.supplierName || '—'}</div>
    ${supplier?.contactPerson ? `<div class="info-line">Contact : ${supplier.contactPerson}</div>` : ''}
    ${supplier?.phone ? `<div class="info-line">Phone : ${supplier.phone}</div>` : ''}
  </div>

  <div class="box">
    <table>
      <thead><tr><th>Product</th><th class="c">Qty</th><th class="r">Cost</th><th class="r">Total</th></tr></thead>
      <tbody>${rowsHTML}</tbody>
    </table>
  </div>

  <div class="tot-box-wrap">
    <div class="box tot-box">
      <table class="tot-table">
        <tbody>
          <tr class="bold"><td>Total Amount</td><td class="r">${fmtR(purchase.totalAmount)}</td></tr>
          <tr><td>Paid Now</td><td class="r">${fmtR(purchase.paidAmount)}</td></tr>
          <tr class="bold"><td>Balance Due</td><td class="r">${fmtR(due)}</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  ${purchase.notes ? `<div class="info-line" style="margin-top:8px">Notes: ${purchase.notes}</div>` : ''}
  <div class="footer">Software Developed by Tech Riwaayat<br/>techriwaayat.com&nbsp;&nbsp;|&nbsp;&nbsp;0326-3555252</div>
</div>
<div class="no-print" style="text-align:center;margin-top:16px;padding-bottom:24px">
  <button onclick="window.print()" style="background:#111;color:#fff;border:none;padding:10px 28px;font-size:13px;font-weight:700;cursor:pointer;letter-spacing:.5px;border-radius:6px">
    Print Invoice
  </button>
</div>
</body></html>`
}

/* ─── Printable Payment Receipt ─── */
function buildSupplierPaymentReceiptHTML(payment, supplier, autoPrint = true) {
  const biz = (() => { try { return JSON.parse(localStorage.getItem('wholesale_biz') || '{}') } catch { return {} } })()
  const bizName    = biz.name    || 'WholesalePro'
  const bizAddress = biz.address || 'Wholesale Distribution Center'
  const fmtR = n => 'Rs ' + Number(n || 0).toLocaleString('en-PK')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Payment Receipt ${payment.id}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  @page{size:80mm auto;margin:0}
  body{font-family:'Arial','Helvetica Neue',Helvetica,sans-serif;background:#d4d4d4;color:#000;display:flex;justify-content:center;padding:16px 0}
  .receipt{width:80mm;background:#fff;color:#000;padding:3mm 3.5mm 5mm}
  .center{text-align:center}
  .biz-name{font-size:16.5px;font-weight:900;color:#000;line-height:1.2;text-transform:uppercase;letter-spacing:.3px}
  .biz-address{font-size:10px;color:#000;margin-top:2px;line-height:1.35;font-weight:700}
  .tag{font-size:10px;color:#000;margin-top:3px;font-weight:800;letter-spacing:.5px}
  .divider{border-top:1.2px solid #000;margin:6px 0}
  .info-line{font-size:11px;color:#000;margin:4px 0;font-weight:700}
  .amt-box{border:1.5px solid #000;border-radius:4px;padding:10px;text-align:center;margin:10px 0}
  .amt-label{font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:.5px}
  .amt-val{font-size:19px;font-weight:900;margin-top:3px}
  .footer{text-align:center;font-size:9.5px;color:#000;margin-top:8px;line-height:1.5}
  @media print{ body{background:#fff;padding:0} .receipt{width:100%} .no-print{display:none!important} }
</style>
${autoPrint ? `<script>window.addEventListener('load',function(){window.print();});</script>` : ''}
</head>
<body>
<div class="receipt">
  <div class="center">
    <div class="biz-name">${bizName}</div>
    ${bizAddress ? `<div class="biz-address">${bizAddress}</div>` : ''}
    <div class="tag">SUPPLIER PAYMENT RECEIPT</div>
  </div>
  <div class="divider"></div>
  <div class="info-line">Receipt # : ${payment.id}</div>
  <div class="info-line">Date : ${payment.date || ''}</div>
  <div class="info-line">Supplier : ${supplier?.name || payment.supplierName || '—'}</div>
  <div class="info-line">Method : ${payment.method || 'Cash'}</div>
  <div class="amt-box">
    <div class="amt-label">Amount Paid</div>
    <div class="amt-val">${fmtR(payment.amount)}</div>
  </div>
  ${payment.note ? `<div class="info-line">Note: ${payment.note}</div>` : ''}
  <div class="footer">Software Developed by Tech Riwaayat<br/>techriwaayat.com&nbsp;&nbsp;|&nbsp;&nbsp;0326-3555252</div>
</div>
<div class="no-print" style="text-align:center;margin-top:16px;padding-bottom:24px">
  <button onclick="window.print()" style="background:#111;color:#fff;border:none;padding:10px 28px;font-size:13px;font-weight:700;cursor:pointer;letter-spacing:.5px;border-radius:6px">
    Print Receipt
  </button>
</div>
</body></html>`
}

function openHtmlWindow(html) {
  const w = window.open('', '_blank')
  if (!w) { toast.error('Popup blocked — please allow popups to view/print.'); return }
  w.document.write(html)
  w.document.close()
}

/* ─── Stat Box ─── */
function StatBox({ icon, label, value, color, bg }) {
  return (
    <div style={{
      background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px',
      padding: '13px 16px',
      boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)', transition: 'all .2s',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,.1)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}
    >
      <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', color, marginBottom: '8px' }}>
        <i className={`fa-solid fa-${icon}`} />
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '20px', color: '#1e293b', lineHeight: 1 }}>{value}</div>
    </div>
  )
}

/* ─── Add / Edit Supplier Modal ─── */
function SupplierFormModal({ initial, categories, onClose, onSave }) {
  const [name, setName] = useState(initial?.name || '')
  const [contactPerson, setContactPerson] = useState(initial?.contactPerson || '')
  const [phone, setPhone] = useState(initial?.phone || '')
  const [email, setEmail] = useState(initial?.email || '')
  const [address, setAddress] = useState(initial?.address || '')
  const [category, setCategory] = useState(initial?.category || categories[0] || 'Other')
  const [status, setStatus] = useState(initial?.status || 'Active')
  const [openingBalance, setOpeningBalance] = useState(initial?.openingBalance ?? 0)
  const [notes, setNotes] = useState(initial?.notes || '')
  const [err, setErr] = useState('')

  function handleSubmit() {
    if (!name.trim()) { setErr('Supplier ka naam likhein.'); return }
    if (!phone.trim()) { setErr('Phone number darj karein.'); return }
    onSave({
      id: initial?.id || Date.now(),
      name: name.trim(),
      contactPerson: contactPerson.trim(),
      phone: phone.trim(),
      email: email.trim(),
      address: address.trim(),
      category,
      status,
      openingBalance: parseFloat(openingBalance) || 0,
      notes: notes.trim(),
      createdAt: initial?.createdAt || new Date().toISOString(),
    })
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.25)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 22px', borderBottom: '1px solid #e2e8f0' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', color: '#1e293b' }}>
            <i className="fa-solid fa-truck-field" style={{ marginRight: '8px', color: ACCENT }} />
            {initial ? 'Edit Supplier' : 'Add Supplier'}
          </div>
          <button onClick={onClose} style={{ width: '32px', height: '32px', borderRadius: '8px', border: 'none', background: '#f1f5f9', color: '#64748b', cursor: 'pointer' }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        <div style={{ padding: '20px 22px' }}>
          {err && (
            <div style={{ background: '#fee2e2', color: '#dc2626', padding: '9px 13px', borderRadius: '8px', fontSize: '12.5px', marginBottom: '14px', fontWeight: 600 }}>
              <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }} />{err}
            </div>
          )}

          <div style={{ marginBottom: '14px' }}>
            <label style={labelStyle}>Supplier / Company Name</label>
            <input style={inputStyle} type="text" placeholder="e.g. Al-Habib Traders" value={name} onChange={e => setName(e.target.value)} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>Contact Person</label>
              <input style={inputStyle} type="text" placeholder="e.g. Ahmed Khan" value={contactPerson} onChange={e => setContactPerson(e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Phone</label>
              <input style={inputStyle} type="text" placeholder="03XX-XXXXXXX" value={phone} onChange={e => setPhone(e.target.value)} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>Email (optional)</label>
              <input style={inputStyle} type="email" placeholder="supplier@example.com" value={email} onChange={e => setEmail(e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Category / Goods Supplied</label>
              <select style={{ ...inputStyle, cursor: 'pointer' }} value={category} onChange={e => setCategory(e.target.value)}>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div style={{ marginBottom: '14px' }}>
            <label style={labelStyle}>Address</label>
            <input style={inputStyle} type="text" placeholder="Shop / warehouse address" value={address} onChange={e => setAddress(e.target.value)} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>Opening Balance / Payable (₨)</label>
              <input style={inputStyle} type="number" min="0" placeholder="0" value={openingBalance} onChange={e => setOpeningBalance(e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Status</label>
              <select style={{ ...inputStyle, cursor: 'pointer' }} value={status} onChange={e => setStatus(e.target.value)}>
                <option>Active</option>
                <option>Blocked</option>
              </select>
            </div>
          </div>

          <div style={{ marginBottom: '18px' }}>
            <label style={labelStyle}>Notes (optional)</label>
            <textarea style={{ ...inputStyle, resize: 'vertical', minHeight: '60px', fontFamily: "'Plus Jakarta Sans',sans-serif" }} placeholder="Payment terms, delivery notes, etc." value={notes} onChange={e => setNotes(e.target.value)} />
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={onClose} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
              Cancel
            </button>
            <button onClick={handleSubmit} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: ACCENT, color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
              <i className="fa-solid fa-check" style={{ marginRight: '6px' }} />{initial ? 'Save Changes' : 'Add Supplier'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ─── Add / Edit Purchase (Udhar liya) Modal — locked to one supplier ─── */
function PurchaseFormModal({ initial, supplier, products, onClose, onSave }) {
  const [billNo, setBillNo] = useState(initial?.billNo || '')
  const [date, setDate] = useState(initial?.date || todayISO())
  const [items, setItems] = useState(initial?.items?.length ? initial.items : [{ key: Date.now(), productId: '', productName: '', qty: '', costPrice: '' }])
  const [paidAmount, setPaidAmount] = useState(initial?.paidAmount ?? 0)
  const [notes, setNotes] = useState(initial?.notes || '')
  const [err, setErr] = useState('')
  const [activeSuggestRow, setActiveSuggestRow] = useState(null)

  const totalAmount = items.reduce((s, it) => s + (parseFloat(it.qty) || 0) * (parseFloat(it.costPrice) || 0), 0)

  function updateItem(key, patch) {
    setItems(prev => prev.map(it => it.key === key ? { ...it, ...patch } : it))
  }
  function addRow() {
    setItems(prev => [...prev, { key: Date.now() + Math.random(), productId: '', productName: '', qty: '', costPrice: '' }])
  }
  function removeRow(key) {
    setItems(prev => prev.length > 1 ? prev.filter(it => it.key !== key) : prev)
  }
  function suggestionsFor(query) {
    const q = (query || '').trim().toLowerCase()
    if (!q) return []
    return products.filter(p => (p.name || '').toLowerCase().includes(q)).slice(0, 8)
  }

  function handleSubmit() {
    const validItems = items.filter(it => it.productId && (parseFloat(it.qty) || 0) > 0 && (parseFloat(it.costPrice) || 0) >= 0)
    if (validItems.length === 0) { setErr('Kam az kam ek product, quantity, aur cost price darj karein.'); return }
    if (!date) { setErr('Date select karein.'); return }
    const paid = parseFloat(paidAmount) || 0
    if (paid < 0) { setErr('Paid amount negative nahi ho sakta.'); return }

    onSave({
      id: initial?.id || Date.now(),
      supplierId: supplier.id,
      supplierName: supplier.name,
      billNo: billNo.trim(),
      date,
      items: validItems.map(it => ({
        productId: it.productId, productName: it.productName,
        qty: parseFloat(it.qty), costPrice: parseFloat(it.costPrice),
      })),
      totalAmount,
      paidAmount: paid,
      notes: notes.trim(),
      createdAt: initial?.createdAt || new Date().toISOString(),
    }, initial)
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '640px', maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.25)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 22px', borderBottom: '1px solid #e2e8f0', position: 'sticky', top: 0, background: '#fff', zIndex: 2 }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', color: '#1e293b' }}>
            <i className="fa-solid fa-cart-arrow-down" style={{ marginRight: '8px', color: ACCENT }} />
            {initial ? 'Edit Purchase' : 'Add Purchase (Udhar)'} — {supplier.name}
          </div>
          <button onClick={onClose} style={{ width: '32px', height: '32px', borderRadius: '8px', border: 'none', background: '#f1f5f9', color: '#64748b', cursor: 'pointer' }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        <div style={{ padding: '20px 22px' }}>
          {err && (
            <div style={{ background: '#fee2e2', color: '#dc2626', padding: '9px 13px', borderRadius: '8px', fontSize: '12.5px', marginBottom: '14px', fontWeight: 600 }}>
              <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }} />{err}
            </div>
          )}

          <div style={{ marginBottom: '14px' }}>
            <label style={labelStyle}>Bill / Reference No. (optional)</label>
            <input style={inputStyle} type="text" placeholder="e.g. BILL-2045" value={billNo} onChange={e => setBillNo(e.target.value)} />
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label style={labelStyle}>Purchase Date</label>
            <input style={{ ...inputStyle, maxWidth: '200px' }} type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>

          <label style={labelStyle}>Items Purchased (Product + Quantity)</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '10px' }}>
            {items.map((it) => (
              <div key={it.key} style={{ display: 'grid', gridTemplateColumns: '2fr 0.8fr 0.9fr auto', gap: '8px', alignItems: 'start' }} className="purchase-item-row">
                <div style={{ position: 'relative' }}>
                  <input
                    style={inputStyle} type="text" placeholder="Search product..."
                    value={it.productName}
                    onChange={e => { updateItem(it.key, { productName: e.target.value, productId: '' }); setActiveSuggestRow(it.key) }}
                    onFocus={() => setActiveSuggestRow(it.key)}
                    onBlur={() => setTimeout(() => setActiveSuggestRow(prev => prev === it.key ? null : prev), 180)}
                  />
                  {activeSuggestRow === it.key && suggestionsFor(it.productName).length > 0 && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '10px', boxShadow: '0 8px 24px rgba(0,0,0,.12)', marginTop: '4px', maxHeight: '200px', overflowY: 'auto' }}>
                      {suggestionsFor(it.productName).map(p => (
                        <div key={p.id} onMouseDown={() => updateItem(it.key, { productId: p.id, productName: p.name, costPrice: it.costPrice || p.purchase || '' })}
                          style={{ padding: '8px 12px', cursor: 'pointer', fontSize: '12.5px', borderBottom: '1px solid #f1f5f9' }}
                          onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                          onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                        >
                          <div style={{ fontWeight: 600, color: '#1e293b' }}>{p.name}</div>
                          <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>Stock: {p.stock} · Last cost: {fmt(p.purchase || 0)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <input style={inputStyle} type="number" min="0" placeholder="Qty" value={it.qty} onChange={e => updateItem(it.key, { qty: e.target.value })} />
                <input style={inputStyle} type="number" min="0" placeholder="Cost/unit" value={it.costPrice} onChange={e => updateItem(it.key, { costPrice: e.target.value })} />
                <button onClick={() => removeRow(it.key)} title="Remove row" style={{ width: '38px', height: '38px', borderRadius: '9px', border: 'none', background: '#fee2e2', color: '#dc2626', cursor: 'pointer', flexShrink: 0 }}>
                  <i className="fa-solid fa-trash" style={{ fontSize: '12px' }} />
                </button>
              </div>
            ))}
          </div>
          <button onClick={addRow} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: '1.5px dashed #cbd5e1', background: '#f8fafc', color: '#64748b', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', marginBottom: '18px' }}>
            <i className="fa-solid fa-plus" /> Add Another Item
          </button>

          <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '12px 15px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: '#15803d' }}>Total Udhar Amount</span>
            <span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '18px', color: '#15803d' }}>{fmt(totalAmount)}</span>
          </div>

          <div style={{ marginBottom: '14px' }}>
            <label style={labelStyle}>Amount Paid Now (₨)</label>
            <input style={inputStyle} type="number" min="0" placeholder="0" value={paidAmount} onChange={e => setPaidAmount(e.target.value)} />
            <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '5px' }}>
              Baki reh jayega: <strong style={{ color: '#dc2626' }}>{fmt(Math.max(0, totalAmount - (parseFloat(paidAmount) || 0)))}</strong>
            </div>
          </div>

          <div style={{ marginBottom: '18px' }}>
            <label style={labelStyle}>Notes (optional)</label>
            <textarea style={{ ...inputStyle, resize: 'vertical', minHeight: '55px', fontFamily: "'Plus Jakarta Sans',sans-serif" }} placeholder="Delivery details, discount notes, etc." value={notes} onChange={e => setNotes(e.target.value)} />
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={onClose} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
              Cancel
            </button>
            <button onClick={handleSubmit} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: ACCENT, color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
              <i className="fa-solid fa-check" style={{ marginRight: '6px' }} />{initial ? 'Save Changes' : 'Add Purchase & Update Stock'}
            </button>
          </div>
        </div>
      </div>
      <style>{`@media(max-width:560px){.purchase-item-row{grid-template-columns:1fr !important;}}`}</style>
    </div>
  )
}

/* ─── Add Payment Modal — record money paid back to supplier later ─── */
function PaymentFormModal({ supplier, maxDue, onClose, onSave }) {
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [method, setMethod] = useState('Cash')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')

  function handleSubmit() {
    const amt = parseFloat(amount) || 0
    if (amt <= 0) { setErr('Payment amount 0 se zyada honi chahiye.'); return }
    onSave({
      id: Date.now(),
      supplierId: supplier.id,
      supplierName: supplier.name,
      amount: amt,
      date,
      method,
      note: note.trim(),
      createdAt: new Date().toISOString(),
    })
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '440px', boxShadow: '0 20px 60px rgba(0,0,0,.25)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 22px', borderBottom: '1px solid #e2e8f0' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', color: '#1e293b' }}>
            <i className="fa-solid fa-hand-holding-dollar" style={{ marginRight: '8px', color: ACCENT2 }} />
            Pay Supplier — {supplier.name}
          </div>
          <button onClick={onClose} style={{ width: '32px', height: '32px', borderRadius: '8px', border: 'none', background: '#f1f5f9', color: '#64748b', cursor: 'pointer' }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <div style={{ padding: '20px 22px' }}>
          {err && (
            <div style={{ background: '#fee2e2', color: '#dc2626', padding: '9px 13px', borderRadius: '8px', fontSize: '12.5px', marginBottom: '14px', fontWeight: 600 }}>
              <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }} />{err}
            </div>
          )}
          <div style={{ background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: '10px', padding: '10px 14px', marginBottom: '16px', fontSize: '12.5px', color: '#4338ca' }}>
            Mojooda bakaya (payable): <strong>{fmt(maxDue)}</strong>
          </div>
          <div style={{ marginBottom: '14px' }}>
            <label style={labelStyle}>Amount (₨)</label>
            <input style={inputStyle} type="number" min="0" placeholder="0" value={amount} onChange={e => setAmount(e.target.value)} autoFocus />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>Date</label>
              <input style={inputStyle} type="date" value={date} onChange={e => setDate(e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Method</label>
              <select style={{ ...inputStyle, cursor: 'pointer' }} value={method} onChange={e => setMethod(e.target.value)}>
                <option>Cash</option>
                <option>Bank Transfer</option>
                <option>Cheque</option>
                <option>Online / Mobile Wallet</option>
              </select>
            </div>
          </div>
          <div style={{ marginBottom: '18px' }}>
            <label style={labelStyle}>Note (optional)</label>
            <input style={inputStyle} type="text" placeholder="e.g. Advance against next order" value={note} onChange={e => setNote(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={onClose} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
              Cancel
            </button>
            <button onClick={handleSubmit} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: ACCENT2, color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
              <i className="fa-solid fa-check" style={{ marginRight: '6px' }} />Save Payment
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ─── Supplier Card (List view) ─── */
function SupplierCard({ supplier, payable, purchaseCount, onEdit, onDelete, onView }) {
  const isActive = supplier.status === 'Active'
  return (
    <div style={{
      background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', overflow: 'hidden',
      boxShadow: '0 1px 3px rgba(0,0,0,.05)', transition: 'all .2s', cursor: 'pointer',
    }}
      onClick={() => onView(supplier)}
      onMouseEnter={e => { e.currentTarget.style.borderColor = '#bbf7d0'; e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,.08)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.05)' }}
    >
      <div style={{ height: '3px', background: isActive ? ACCENT : '#ef4444' }} />
      <div style={{ padding: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '12px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '11px', background: '#dcfce7', color: ACCENT, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '17px', flexShrink: 0 }}>
            <i className="fa-solid fa-truck-field" />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{supplier.name}</div>
            <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>{supplier.category}</div>
          </div>
          <span style={{ padding: '3px 9px', borderRadius: '20px', fontSize: '10.5px', fontWeight: 700, background: isActive ? '#dcfce7' : '#fee2e2', color: isActive ? '#15803d' : '#dc2626', whiteSpace: 'nowrap' }}>
            {supplier.status}
          </span>
        </div>

        <div style={{ fontSize: '12.5px', color: '#475569', display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
          {supplier.contactPerson && (
            <div><i className="fa-solid fa-user" style={{ width: '14px', color: '#94a3b8', marginRight: '6px' }} />{supplier.contactPerson}</div>
          )}
          <div><i className="fa-solid fa-phone" style={{ width: '14px', color: '#94a3b8', marginRight: '6px' }} />{supplier.phone}</div>
          {supplier.address && (
            <div><i className="fa-solid fa-location-dot" style={{ width: '14px', color: '#94a3b8', marginRight: '6px' }} />{supplier.address}</div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '10px', paddingTop: '12px', borderTop: '1px solid #f1f5f9', marginBottom: '12px' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px' }}>Purchases</div>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '13.5px', color: '#1e293b' }}>{purchaseCount}</div>
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px' }}>Payable</div>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '13.5px', color: payable > 0 ? '#dc2626' : '#16a34a' }}>{fmt(payable)}</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px' }} onClick={e => e.stopPropagation()}>
          <button onClick={() => onView(supplier)} style={{ flex: 1, padding: '8px', borderRadius: '8px', border: 'none', background: '#eef2ff', color: '#6366f1', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
            <i className="fa-solid fa-address-card" style={{ marginRight: '5px' }} />Profile
          </button>
          <button onClick={() => onEdit(supplier)} title="Edit" style={{ width: '34px', height: '34px', borderRadius: '8px', border: 'none', background: '#dcfce7', color: '#15803d', cursor: 'pointer', flexShrink: 0 }}>
            <i className="fa-solid fa-pen-to-square" style={{ fontSize: '12px' }} />
          </button>
          <button onClick={() => onDelete(supplier)} title="Delete" style={{ width: '34px', height: '34px', borderRadius: '8px', border: 'none', background: '#fee2e2', color: '#dc2626', cursor: 'pointer', flexShrink: 0 }}>
            <i className="fa-solid fa-trash" style={{ fontSize: '12px' }} />
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─── Supplier Profile — purchases (udhar), payments, and invoices for one supplier ─── */
function SupplierProfile({ supplier, suppliers, purchases, payments, products, onBack, onEdit, onSavePurchase, onDeletePurchase, onSavePayment, onDeletePayment }) {
  const [tab, setTab] = useState('purchases') // 'purchases' | 'payments'
  const [purchaseModal, setPurchaseModal] = useState(null) // null | 'new' | purchase obj
  const [paymentModal, setPaymentModal] = useState(false)
  const [ledgerPage, setLedgerPage] = useState(1)

  const myPurchases = useMemo(
    () => purchases.filter(p => String(p.supplierId) === String(supplier.id)).sort((a, b) => new Date(b.date) - new Date(a.date)),
    [purchases, supplier.id]
  )
  const myPayments = useMemo(
    () => payments.filter(p => String(p.supplierId) === String(supplier.id)).sort((a, b) => new Date(b.date) - new Date(a.date)),
    [payments, supplier.id]
  )

  useEffect(() => { setLedgerPage(1) }, [tab])

  const totalPurchased = supplierPurchasedTotal(supplier.id, suppliers, purchases)
  const totalPaid = supplierPaidTotal(supplier.id, purchases, payments)
  const balanceDue = Math.max(0, totalPurchased - totalPaid)

  const list = tab === 'purchases' ? myPurchases : myPayments
  const totalPages = Math.max(1, Math.ceil(list.length / LEDGER_PAGE_SIZE))
  const pagedList = list.slice((ledgerPage - 1) * LEDGER_PAGE_SIZE, ledgerPage * LEDGER_PAGE_SIZE)

  async function handleDeletePurchase(p) {
    const ok = await confirmToast('Is purchase record ko delete karna chahte hain? (Stock wapas nahi ghatega, sirf record hatega)')
    if (!ok) return
    onDeletePurchase(p)
  }
  async function handleDeletePayment(p) {
    const ok = await confirmToast('Is payment record ko delete karna chahte hain?')
    if (!ok) return
    onDeletePayment(p)
  }

  return (
    <div>
      <button onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: '7px', background: 'none', border: 'none', color: '#64748b', fontSize: '13px', fontWeight: 700, cursor: 'pointer', marginBottom: '16px', padding: '4px 0' }}>
        <i className="fa-solid fa-arrow-left" /> Back to Suppliers
      </button>

      {/* Supplier header */}
      <div style={{ background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '16px', padding: '20px', marginBottom: '18px', display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center', boxShadow: '0 1px 3px rgba(0,0,0,.05)' }}>
        <div style={{ width: '58px', height: '58px', borderRadius: '14px', background: '#dcfce7', color: ACCENT, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', flexShrink: 0 }}>
          <i className="fa-solid fa-truck-field" />
        </div>
        <div style={{ flex: 1, minWidth: '200px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '20px', color: '#1e293b' }}>{supplier.name}</div>
            <span style={{ padding: '3px 9px', borderRadius: '20px', fontSize: '10.5px', fontWeight: 700, background: supplier.status === 'Active' ? '#dcfce7' : '#fee2e2', color: supplier.status === 'Active' ? '#15803d' : '#dc2626' }}>
              {supplier.status}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '12.5px', color: '#64748b', marginTop: '6px' }}>
            {supplier.contactPerson && <span><i className="fa-solid fa-user" style={{ marginRight: '5px', color: '#94a3b8' }} />{supplier.contactPerson}</span>}
            <span><i className="fa-solid fa-phone" style={{ marginRight: '5px', color: '#94a3b8' }} />{supplier.phone}</span>
            {supplier.address && <span><i className="fa-solid fa-location-dot" style={{ marginRight: '5px', color: '#94a3b8' }} />{supplier.address}</span>}
            <span><i className="fa-solid fa-tag" style={{ marginRight: '5px', color: '#94a3b8' }} />{supplier.category}</span>
          </div>
        </div>
        <button onClick={() => onEdit(supplier)} style={{ padding: '9px 16px', borderRadius: '9px', border: '1.5px solid #e2e8f0', background: '#fff', color: '#475569', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}>
          <i className="fa-solid fa-pen-to-square" style={{ marginRight: '6px' }} />Edit Supplier
        </button>
      </div>

      {/* Financial stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '14px', marginBottom: '20px' }}>
        <StatBox icon="cart-arrow-down" label="Total Udhar Liya" value={fmt(totalPurchased)} color={ACCENT2} bg="#ede9fe" />
        <StatBox icon="circle-check"    label="Total Paid"      value={fmt(totalPaid)}      color="#15803d" bg="#dcfce7" />
        <StatBox icon="sack-dollar"     label="Baki (Payable)"  value={fmt(balanceDue)}     color={balanceDue > 0 ? '#dc2626' : '#15803d'} bg={balanceDue > 0 ? '#fee2e2' : '#dcfce7'} />
      </div>

      {/* Action buttons */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '18px' }}>
        <button onClick={() => setPurchaseModal('new')} style={{
          display: 'flex', alignItems: 'center', gap: '8px', background: ACCENT, color: '#fff', border: 'none',
          padding: '11px 18px', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700,
          cursor: 'pointer', boxShadow: '0 4px 12px rgba(22,163,74,.3)',
        }}>
          <i className="fa-solid fa-plus" /> Add Purchase (Udhar)
        </button>
        <button onClick={() => setPaymentModal(true)} disabled={balanceDue <= 0} style={{
          display: 'flex', alignItems: 'center', gap: '8px', background: balanceDue > 0 ? ACCENT2 : '#e2e8f0', color: balanceDue > 0 ? '#fff' : '#94a3b8', border: 'none',
          padding: '11px 18px', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700,
          cursor: balanceDue > 0 ? 'pointer' : 'not-allowed', boxShadow: balanceDue > 0 ? '0 4px 12px rgba(99,102,241,.3)' : 'none',
        }}>
          <i className="fa-solid fa-hand-holding-dollar" /> Pay Supplier
        </button>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '4px', background: '#f5f7fa', padding: '4px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '16px', width: 'fit-content' }}>
        {[{ key: 'purchases', label: `Purchases / Udhar (${myPurchases.length})` }, { key: 'payments', label: `Payments (${myPayments.length})` }].map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} style={{
            padding: '8px 16px', borderRadius: '8px', border: 'none', cursor: 'pointer',
            fontSize: '12.5px', fontWeight: 700,
            background: tab === t.key ? '#fff' : 'transparent',
            color: tab === t.key ? ACCENT : '#94a3b8',
            boxShadow: tab === t.key ? '0 1px 4px rgba(0,0,0,.1)' : 'none',
            fontFamily: "'Plus Jakarta Sans',sans-serif",
          }}>{t.label}</button>
        ))}
      </div>

      {/* Purchases tab */}
      {tab === 'purchases' && (
        list.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px dashed #e2e8f0' }}>
            <i className="fa-solid fa-cart-arrow-down" style={{ fontSize: '40px', marginBottom: '12px', display: 'block', opacity: .3 }} />
            <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '4px', color: '#64748b' }}>Abhi tak koi purchase nahi</div>
            <div style={{ fontSize: '12.5px' }}>"Add Purchase (Udhar)" par click kar ke pehli entry karein</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {pagedList.map(p => {
              const status = paymentStatusOf(p.totalAmount, p.paidAmount)
              const st = statusStyle[status]
              const due = Math.max(0, p.totalAmount - p.paidAmount)
              return (
                <div key={p.id} style={{ background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '15px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap', marginBottom: '8px' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '14px', color: '#1e293b' }}>
                        {p.billNo ? `#${p.billNo}` : `Purchase #${p.id}`}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>{new Date(p.date).toLocaleDateString('en-GB')} · {p.items.length} item{p.items.length !== 1 ? 's' : ''}</div>
                    </div>
                    <span style={{ padding: '3px 10px', borderRadius: '20px', fontSize: '10.5px', fontWeight: 700, background: st.bg, color: st.color, whiteSpace: 'nowrap' }}>
                      <i className={`fa-solid fa-${st.icon}`} style={{ marginRight: '4px' }} />{status}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '10px' }}>
                    {p.items.map(it => `${it.productName} × ${it.qty}`).join(', ')}
                  </div>
                  <div style={{ display: 'flex', gap: '10px', paddingTop: '10px', borderTop: '1px solid #f1f5f9', marginBottom: '10px', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: '80px' }}>
                      <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Total</div>
                      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '13.5px', color: '#1e293b' }}>{fmt(p.totalAmount)}</div>
                    </div>
                    <div style={{ flex: 1, minWidth: '80px' }}>
                      <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Paid</div>
                      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '13.5px', color: '#16a34a' }}>{fmt(p.paidAmount)}</div>
                    </div>
                    <div style={{ flex: 1, minWidth: '80px' }}>
                      <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Due</div>
                      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '13.5px', color: '#dc2626' }}>{fmt(due)}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button onClick={() => openHtmlWindow(buildSupplierPurchaseInvoiceHTML(p, supplier, false))} style={{ flex: 1, padding: '8px', borderRadius: '8px', border: 'none', background: '#ede9fe', color: '#6d28d9', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                      <i className="fa-solid fa-file-invoice" style={{ marginRight: '5px' }} />Invoice
                    </button>
                    <button onClick={() => setPurchaseModal(p)} title="Edit" style={{ width: '34px', height: '34px', borderRadius: '8px', border: 'none', background: '#dcfce7', color: '#15803d', cursor: 'pointer', flexShrink: 0 }}>
                      <i className="fa-solid fa-pen-to-square" style={{ fontSize: '12px' }} />
                    </button>
                    <button onClick={() => handleDeletePurchase(p)} title="Delete" style={{ width: '34px', height: '34px', borderRadius: '8px', border: 'none', background: '#fee2e2', color: '#dc2626', cursor: 'pointer', flexShrink: 0 }}>
                      <i className="fa-solid fa-trash" style={{ fontSize: '12px' }} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )
      )}

      {/* Payments tab */}
      {tab === 'payments' && (
        list.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px dashed #e2e8f0' }}>
            <i className="fa-solid fa-hand-holding-dollar" style={{ fontSize: '40px', marginBottom: '12px', display: 'block', opacity: .3 }} />
            <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '4px', color: '#64748b' }}>Abhi tak koi payment nahi</div>
            <div style={{ fontSize: '12.5px' }}>"Pay Supplier" par click kar ke payment record karein</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {pagedList.map(p => (
              <div key={p.id} style={{ background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '15px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.05)', display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: '#ede9fe', color: '#6d28d9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '15px', flexShrink: 0 }}>
                  <i className="fa-solid fa-hand-holding-dollar" />
                </div>
                <div style={{ flex: 1, minWidth: '140px' }}>
                  <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '14.5px', color: '#16a34a' }}>{fmt(p.amount)}</div>
                  <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>{new Date(p.date).toLocaleDateString('en-GB')} · {p.method}{p.note ? ` · ${p.note}` : ''}</div>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button onClick={() => openHtmlWindow(buildSupplierPaymentReceiptHTML(p, supplier, false))} style={{ padding: '8px 12px', borderRadius: '8px', border: 'none', background: '#ede9fe', color: '#6d28d9', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                    <i className="fa-solid fa-receipt" style={{ marginRight: '5px' }} />Receipt
                  </button>
                  <button onClick={() => handleDeletePayment(p)} title="Delete" style={{ width: '34px', height: '34px', borderRadius: '8px', border: 'none', background: '#fee2e2', color: '#dc2626', cursor: 'pointer', flexShrink: 0 }}>
                    <i className="fa-solid fa-trash" style={{ fontSize: '12px' }} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      <Pagination page={ledgerPage} totalPages={totalPages} total={list.length} pageSize={LEDGER_PAGE_SIZE} onPageChange={setLedgerPage} />

      {purchaseModal && (
        <PurchaseFormModal
          initial={purchaseModal === 'new' ? null : purchaseModal}
          supplier={supplier}
          products={products}
          onClose={() => setPurchaseModal(null)}
          onSave={(purchase, initial) => { onSavePurchase(purchase, initial); setPurchaseModal(null) }}
        />
      )}
      {paymentModal && (
        <PaymentFormModal
          supplier={supplier}
          maxDue={balanceDue}
          onClose={() => setPaymentModal(false)}
          onSave={(payment) => { onSavePayment(payment); setPaymentModal(false) }}
        />
      )}
    </div>
  )
}

/* ─── Main: Supplier / Purchase Management ─── */
export default function SupplierManagement() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const categories = useMemo(() => getAllCategories(), [])
  const { data: products = [] } = useGetProductsQuery({})
  const [updateProduct] = useUpdateProductMutation()

  const [suppliers, setSuppliers] = useState(loadSuppliers())
  const [purchases, setPurchases] = useState(loadPurchases())
  const [payments, setPayments] = useState(loadSupplierPayments())
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [modal, setModal] = useState(null) // null | 'new' | supplier object (edit)
  const [page, setPage] = useState(1)
  const [saving, setSaving] = useState(false)

  const supplierIdFromUrl = searchParams.get('supplier')
  const [activeSupplierId, setActiveSupplierId] = useState(supplierIdFromUrl || null)

  // Keep data fresh across tabs / after mutations
  useEffect(() => {
    function sync() {
      setSuppliers(loadSuppliers())
      setPurchases(loadPurchases())
      setPayments(loadSupplierPayments())
    }
    window.addEventListener('storage', sync)
    sync()
    return () => window.removeEventListener('storage', sync)
  }, [])

  function payableFor(supplierId) {
    return supplierBalanceDue(supplierId, suppliers, purchases, payments)
  }
  function purchaseCountFor(supplierId) {
    return purchases.filter(p => String(p.supplierId) === String(supplierId)).length
  }

  /* ─ Supplier CRUD ─ */
  function handleSaveSupplier(supplier) {
    const exists = suppliers.some(s => s.id === supplier.id)
    const next = exists ? suppliers.map(s => s.id === supplier.id ? supplier : s) : [supplier, ...suppliers]
    setSuppliers(next)
    saveSuppliers(next)
    setModal(null)
    toast.success(exists ? 'Supplier updated.' : 'Supplier added.')
  }

  async function handleDeleteSupplier(supplier) {
    const linkedPurchases = purchaseCountFor(supplier.id)
    const msg = linkedPurchases > 0
      ? `Is supplier ke ${linkedPurchases} purchase record(s) hain. Supplier delete karna chahte hain? (Purchase records mehfooz rahenge)`
      : 'Is supplier ko delete karna chahte hain?'
    const ok = await confirmToast(msg)
    if (!ok) return
    const next = suppliers.filter(s => s.id !== supplier.id)
    setSuppliers(next)
    saveSuppliers(next)
    if (activeSupplierId && String(activeSupplierId) === String(supplier.id)) setActiveSupplierId(null)
    toast.success('Supplier deleted.')
  }

  /* ─ Purchase (Udhar) CRUD — also updates product stock on create ─ */
  async function handleSavePurchase(purchase, initial) {
    setSaving(true)
    try {
      if (!initial) {
        for (const it of purchase.items) {
          const product = products.find(p => String(p.id) === String(it.productId))
          if (product) {
            const newStock = (Number(product.stock) || 0) + it.qty
            await updateProduct({ id: product.id, stock: newStock, purchase: it.costPrice }).unwrap()
          }
        }
      }
      const exists = purchases.some(p => p.id === purchase.id)
      const next = exists ? purchases.map(p => p.id === purchase.id ? purchase : p) : [purchase, ...purchases]
      setPurchases(next)
      savePurchases(next)
      toast.success(exists ? 'Purchase updated.' : `Purchase saved — stock updated for ${purchase.items.length} item(s).`)
    } catch (err) {
      console.error(err)
      toast.error('Purchase save karte waqt error aaya.')
    } finally {
      setSaving(false)
    }
  }

  function handleDeletePurchase(purchase) {
    const next = purchases.filter(p => p.id !== purchase.id)
    setPurchases(next)
    savePurchases(next)
    toast.success('Purchase record deleted.')
  }

  /* ─ Payment CRUD ─ */
  function handleSavePayment(payment) {
    const next = [payment, ...payments]
    setPayments(next)
    saveSupplierPayments(next)
    toast.success('Payment recorded.')
  }
  function handleDeletePayment(payment) {
    const next = payments.filter(p => p.id !== payment.id)
    setPayments(next)
    saveSupplierPayments(next)
    toast.success('Payment record deleted.')
  }

  const filtered = useMemo(() => {
    return suppliers
      .filter(s => statusFilter === 'all' || s.status === statusFilter)
      .filter(s => {
        const q = search.trim().toLowerCase()
        if (!q) return true
        return s.name.toLowerCase().includes(q) || (s.contactPerson || '').toLowerCase().includes(q) || (s.phone || '').includes(q)
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  }, [suppliers, search, statusFilter])

  useEffect(() => { setPage(1) }, [search, statusFilter])
  const supTotalPages = Math.max(1, Math.ceil(filtered.length / SUPPLIER_PAGE_SIZE))
  const pagedSuppliers = filtered.slice((page - 1) * SUPPLIER_PAGE_SIZE, page * SUPPLIER_PAGE_SIZE)

  const totalSuppliers = suppliers.length
  const activeSuppliers = suppliers.filter(s => s.status === 'Active').length
  const totalPayable = suppliers.reduce((s, sup) => s + payableFor(sup.id), 0)
  const totalPurchaseValue = purchases.reduce((s, p) => s + (p.totalAmount || 0), 0)

  const selStyle = {
    padding: '9px 13px', border: '1.5px solid #e2e8f0', borderRadius: '10px',
    fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
    background: '#fff', outline: 'none', cursor: 'pointer',
  }

  const activeSupplier = activeSupplierId ? suppliers.find(s => String(s.id) === String(activeSupplierId)) : null

  function openProfile(s) {
    setActiveSupplierId(s.id)
    navigate(`/suppliers?supplier=${s.id}`, { replace: true })
  }
  function backToList() {
    setActiveSupplierId(null)
    navigate('/suppliers', { replace: true })
  }

  // ── Profile view ──
  if (activeSupplier) {
    return (
      <div>
        <SupplierProfile
          supplier={activeSupplier}
          suppliers={suppliers}
          purchases={purchases}
          payments={payments}
          products={products}
          onBack={backToList}
          onEdit={setModal}
          onSavePurchase={handleSavePurchase}
          onDeletePurchase={handleDeletePurchase}
          onSavePayment={handleSavePayment}
          onDeletePayment={handleDeletePayment}
        />
        {modal && (
          <SupplierFormModal
            initial={modal === 'new' ? null : modal}
            categories={categories}
            onClose={() => setModal(null)}
            onSave={handleSaveSupplier}
          />
        )}
      </div>
    )
  }

  // ── List view ──
  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '22px', display: 'flex', alignItems: 'center', gap: '10px', color: '#1e293b' }}>
            <i className="fa-solid fa-truck-field" style={{ color: ACCENT }} />
            Supplier / Purchases
          </div>
          <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Supplier banayein, phir profile mein jaa kar unki udhar purchases aur payments manage karein</div>
        </div>
        <button onClick={() => setModal('new')} style={{
          display: 'flex', alignItems: 'center', gap: '8px',
          background: ACCENT, color: '#fff', border: 'none',
          padding: '11px 20px', borderRadius: '10px',
          fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700,
          cursor: 'pointer', boxShadow: '0 4px 12px rgba(22,163,74,.3)',
        }}>
          <i className="fa-solid fa-plus" /> Add Supplier
        </button>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '14px', marginBottom: '20px' }}>
        <StatBox icon="truck-field"    label="Total Suppliers"  value={totalSuppliers}         color={ACCENT}  bg="#dcfce7" />
        <StatBox icon="circle-check"   label="Active Suppliers" value={activeSuppliers}         color="#15803d" bg="#dcfce7" />
        <StatBox icon="sack-dollar"    label="Total Payable"    value={fmt(totalPayable)}       color="#dc2626" bg="#fee2e2" />
        <StatBox icon="file-invoice-dollar" label="Total Purchases" value={fmt(totalPurchaseValue)} color={ACCENT2} bg="#ede9fe" />
      </div>

      {/* Toolbar */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '13px 16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '18px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
          <input
            type="text" placeholder="Search by name, contact person, or phone..."
            value={search} onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', padding: '9px 12px 9px 36px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', background: '#f8fafc', color: '#1e293b', outline: 'none' }}
          />
        </div>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={selStyle}>
          <option value="all">All Status</option>
          <option value="Active">Active</option>
          <option value="Blocked">Blocked</option>
        </select>
      </div>

      <div style={{ fontSize: '12.5px', color: '#94a3b8', marginBottom: '14px' }}>
        Showing <strong style={{ color: '#1e293b' }}>{filtered.length}</strong> supplier{filtered.length !== 1 ? 's' : ''}
      </div>

      {filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px dashed #e2e8f0' }}>
          <i className="fa-solid fa-truck-field" style={{ fontSize: '48px', marginBottom: '14px', display: 'block', opacity: .3 }} />
          <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '6px', color: '#64748b' }}>No suppliers found</div>
          <div style={{ fontSize: '13px' }}>"Add Supplier" par click kar ke apna pehla supplier darj karein</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: '16px' }}>
          {pagedSuppliers.map(supplier => (
            <SupplierCard
              key={supplier.id}
              supplier={supplier}
              payable={payableFor(supplier.id)}
              purchaseCount={purchaseCountFor(supplier.id)}
              onEdit={setModal}
              onDelete={handleDeleteSupplier}
              onView={openProfile}
            />
          ))}
        </div>
      )}

      <Pagination page={page} totalPages={supTotalPages} total={filtered.length} pageSize={SUPPLIER_PAGE_SIZE} onPageChange={setPage} />

      {modal && (
        <SupplierFormModal
          initial={modal === 'new' ? null : modal}
          categories={categories}
          onClose={() => setModal(null)}
          onSave={handleSaveSupplier}
        />
      )}
    </div>
  )
}
