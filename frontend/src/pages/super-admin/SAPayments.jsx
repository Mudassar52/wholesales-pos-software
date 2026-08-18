import { useState, useEffect } from 'react'
import { toast } from 'react-toastify'
import { confirmToast } from '../../utils/confirmToast'
import Pagination from '../../components/ui/Pagination'
import usePlatformSettings from '../../utils/usePlatformSettings'
import {
  useGetPaymentsQuery,
  useCreatePaymentMutation,
  useMarkPaymentPaidMutation,
  useDeletePaymentMutation,
  useGetAdminsQuery,
} from '../../store/slices/superAdminApiSlice'

const PAGE_SIZE = 8

const STATUS_STYLE = {
  Paid:    { bg: '#dcfce7', color: '#16a34a', icon: 'circle-check' },
  Pending: { bg: '#fef9c3', color: '#b45309', icon: 'clock' },
}

const METHOD_ICON = {
  'Cash':          'money-bill-wave',
  'EasyPaisa':     'mobile-screen-button',
  'JazzCash':      'mobile-screen-button',
  'Bank Transfer': 'building-columns',
  '':              'question-circle',
}

/* ─── Print an A4 payment invoice ─── */
function printPaymentInvoice(p, brand) {
  const w = window.open('', '_blank')
  if (!w) return
  const brandName = brand?.brandName || 'WholesalePro'
  const statusColor = p.status === 'Paid' ? '#16a34a' : '#b45309'
  const statusBg = p.status === 'Paid' ? '#dcfce7' : '#fef9c3'
  const logoBlock = brand?.logoSrc
    ? `<img src="${brand.logoSrc}" style="width:46px;height:46px;border-radius:10px;object-fit:cover"/>`
    : `<div style="width:46px;height:46px;border-radius:10px;background:linear-gradient(135deg,#16a34a,#6366f1);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:900;font-size:18px">${brandName.charAt(0).toUpperCase()}</div>`

  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"/><title>Invoice ${p.id}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0;font-family:'Segoe UI',Arial,sans-serif}
@page{size:A4;margin:0}
body{background:#e8e8e8;padding:24px;display:flex;justify-content:center}
.page{background:#fff;width:210mm;min-height:297mm;padding:20mm;position:relative}
.header{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:20px;border-bottom:3px solid #16a34a;margin-bottom:26px}
.brand{display:flex;align-items:center;gap:14px}
.brand-name{font-size:20px;font-weight:900;color:#1e293b}
.brand-sub{font-size:11px;color:#94a3b8;margin-top:2px}
.inv-meta{text-align:right}
.inv-title{font-size:24px;font-weight:900;color:#16a34a;letter-spacing:1px}
.inv-id{font-size:12px;color:#64748b;margin-top:4px}
.status{display:inline-block;margin-top:8px;padding:4px 14px;border-radius:999px;font-size:11px;font-weight:800;background:${statusBg};color:${statusColor}}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:30px}
.box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px 18px}
.box-label{font-size:10px;color:#94a3b8;text-transform:uppercase;letter-spacing:.5px;font-weight:700;margin-bottom:6px}
.box-value{font-size:14px;font-weight:700;color:#1e293b}
table{width:100%;border-collapse:collapse;margin-top:10px}
thead tr{background:#1e293b;color:#fff}
thead th{padding:12px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.4px}
tbody td{padding:14px 12px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#1e293b}
.totals{margin-top:24px;display:flex;justify-content:flex-end}
.totals-box{width:280px}
.trow{display:flex;justify-content:space-between;padding:10px 0;font-size:14px}
.trow.grand{border-top:2px solid #1e293b;font-weight:900;font-size:20px;padding-top:14px;margin-top:6px;color:#16a34a}
.footer{position:absolute;bottom:20mm;left:20mm;right:20mm;text-align:center;color:#94a3b8;font-size:11px;border-top:1px solid #f1f5f9;padding-top:14px}
</style>
<script>window.addEventListener('load',function(){if(window.screen.width>768){window.print();}});</script>
</head><body>
<div class="page">
  <div class="header">
    <div class="brand">
      ${logoBlock}
      <div>
        <div class="brand-name">${brandName}</div>
        <div class="brand-sub">Subscription Payment Invoice</div>
      </div>
    </div>
    <div class="inv-meta">
      <div class="inv-title">INVOICE</div>
      <div class="inv-id">${p.id}</div>
      <div class="status">${p.status}</div>
    </div>
  </div>

  <div class="grid">
    <div class="box">
      <div class="box-label">Billed To</div>
      <div class="box-value">${p.shop || ''}</div>
      ${p.email ? `<div style="font-size:12px;color:#64748b;margin-top:4px">${p.email}</div>` : ''}
    </div>
    <div class="box">
      <div class="box-label">Invoice Details</div>
      <div style="font-size:12.5px;color:#1e293b;line-height:1.7">
        Month: <strong>${p.month || '-'}</strong><br/>
        Date: <strong>${p.date || '-'}</strong><br/>
        ${p.method ? `Method: <strong>${p.method}</strong>` : ''}
      </div>
    </div>
  </div>

  <table>
    <thead><tr><th>Description</th><th>Plan</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>
      <tr>
        <td>${brandName} Subscription — ${p.month || ''}</td>
        <td>${p.plan || 'Basic'}</td>
        <td style="text-align:right;font-weight:700">₨ ${Number(p.amount || 0).toLocaleString()}</td>
      </tr>
    </tbody>
  </table>

  <div class="totals">
    <div class="totals-box">
      <div class="trow grand"><span>Total</span><span>₨ ${Number(p.amount || 0).toLocaleString()}</span></div>
    </div>
  </div>

  <div class="footer">Thank you for using ${brandName}. This is a computer-generated invoice.</div>
</div>
</body></html>`
  w.document.write(html)
  w.document.close()
}

const inpStyle = {
  width: '100%', padding: '10px 13px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
  fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px',
  color: '#1e293b', background: '#fff', outline: 'none', boxSizing: 'border-box',
}

function Modal({ isOpen, onClose, children }) {
  if (!isOpen) return null
  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000, padding: '20px' }}>
      <div style={{ background: '#fff', borderRadius: '18px', padding: '28px', width: '100%', maxWidth: '460px', boxShadow: '0 24px 60px rgba(0,0,0,.18)', margin: 'auto' }}>
        {children}
      </div>
    </div>
  )
}

export default function SAPayments() {
  const platform = usePlatformSettings()
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('all')
  const [page, setPage] = useState(1)

  // Debounce search so every keystroke doesn't hit the backend.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 350)
    return () => clearTimeout(t)
  }, [search])

  // Filter/search changes invalidate the current page.
  useEffect(() => { setPage(1) }, [filterStatus, debouncedSearch])

  // ── Pagination + filtering handled server-side ──
  const { data: paymentsResp, isLoading, isError, refetch } = useGetPaymentsQuery({
    page, limit: PAGE_SIZE, status: filterStatus, search: debouncedSearch,
  })
  const [createPayment] = useCreatePaymentMutation()
  const [markPaymentPaid] = useMarkPaymentPaidMutation()
  const [deletePaymentMutation] = useDeletePaymentMutation()

  // Full (unpaginated) admin list — used to populate the shop selector in Add Payment
  const { data: adminsResp } = useGetAdminsQuery({ limit: 1000 })
  const allAdmins = Array.isArray(adminsResp?.data) ? adminsResp.data : []

  const [markModal, setMarkModal] = useState(null)
  const [markMethod, setMarkMethod] = useState('EasyPaisa')
  const [addModal, setAddModal] = useState(false)
  const [newPay, setNewPay] = useState({ userId: '', shop: '', email: '', amount: '', plan: 'Basic', method: 'EasyPaisa', month: '' })

  function selectUserForPayment(userId) {
    const u = allAdmins.find(a => String(a._id || a.id) === String(userId))
    if (!u) {
      setNewPay(p => ({ ...p, userId: '', shop: '', email: '' }))
      return
    }
    setNewPay(p => ({
      ...p,
      userId,
      shop: u.name || u.shop || '',
      email: u.email || '',
      plan: u.plan || 'Basic',
      amount: String(u.monthlyFee || p.amount || ''),
    }))
  }

  const filtered = Array.isArray(paymentsResp?.data) ? paymentsResp.data : []
  const total = paymentsResp?.total ?? 0
  const totalPages = paymentsResp?.totalPages ?? 1
  const stats = paymentsResp?.stats ?? { totalPaid: 0, totalPending: 0, paidCount: 0, pendingCount: 0, totalCount: 0 }
  const { totalPaid, totalPending, paidCount, pendingCount: pendCount, totalCount } = stats

  const markPaid = async () => {
    try {
      await markPaymentPaid({ id: markModal.id, method: markMethod }).unwrap()
      setMarkModal(null)
      toast.success('Payment marked as paid.')
    } catch (err) {
      const msg = Array.isArray(err.data?.message) ? err.data.message.join(', ') : (err.data?.message || err.error || 'Unknown error')
      toast.error('Failed to mark payment: ' + msg)
    }
  }

  const handleAdd = async () => {
    if (!newPay.shop.trim() || !newPay.amount) return
    try {
      const payload = {
        shop: newPay.shop,
        amount: parseInt(newPay.amount) || 0,
        plan: newPay.plan,
        method: newPay.method,
        month: newPay.month,
      }
      if (newPay.email.trim()) payload.email = newPay.email.trim()
      await createPayment(payload).unwrap()
      setAddModal(false)
      setNewPay({ userId: '', shop: '', email: '', amount: '', plan: 'Basic', method: 'EasyPaisa', month: '' })
      toast.success('Payment record added.')
    } catch (err) {
      const msg = Array.isArray(err.data?.message) ? err.data.message.join(', ') : (err.data?.message || err.error || 'Unknown error')
      toast.error('Failed to add payment: ' + msg)
    }
  }

  const deletePayment = async (id) => {
    const ok = await confirmToast('Are you sure you want to delete this payment record?')
    if (!ok) return
    try {
      await deletePaymentMutation(id).unwrap()
      toast.success('Payment deleted.')
    } catch (err) {
      toast.error('Failed to delete payment: ' + (err.data?.message || err.error))
    }
  }

  const Label = ({ children }) => (
    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '6px' }}>{children}</div>
  )

  if (isLoading) return (
    <div style={{ textAlign: 'center', padding: '80px 20px', color: '#64748b' }}>
      <i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: '36px', color: '#16a34a', marginBottom: '14px', display: 'block' }} />
      <div style={{ fontWeight: 600 }}>Loading payments...</div>
    </div>
  )

  if (isError) return (
    <div style={{ textAlign: 'center', padding: '80px 20px' }}>
      <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '40px', color: '#ef4444', marginBottom: '14px', display: 'block' }} />
      <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '16px', marginBottom: '6px' }}>Failed to load payments</div>
      <div style={{ color: '#64748b', fontSize: '13px', marginBottom: '20px' }}>There was a problem connecting to the server. Please check the backend.</div>
      <button onClick={refetch} style={{ padding: '10px 24px', borderRadius: '9px', background: '#16a34a', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
        <i className="fa-solid fa-arrows-rotate" style={{ marginRight: '7px' }} />Try Again
      </button>
    </div>
  )

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '22px' }}>
        <div>
          <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '9px' }}>
            <i className="fa-solid fa-credit-card" style={{ color: '#16a34a' }} /> Payments
          </h2>
          <p style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Manage payment records for all shops</p>
        </div>
        <button onClick={() => setAddModal(true)}
          style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '10px 20px', borderRadius: '10px', background: '#16a34a', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer', fontSize: '13.5px', boxShadow: '0 2px 10px rgba(22,163,74,.3)' }}
          onMouseEnter={e => e.currentTarget.style.background = '#15803d'}
          onMouseLeave={e => e.currentTarget.style.background = '#16a34a'}
        >
          <i className="fa-solid fa-plus" /> Add Payment
        </button>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: '14px', marginBottom: '22px' }}>
        {[
          { icon: 'circle-check', label: 'Total Collected', val: `₨ ${totalPaid.toLocaleString()}`, color: '#16a34a', bg: '#dcfce7' },
          { icon: 'clock',        label: 'Pending Amount',  val: `₨ ${totalPending.toLocaleString()}`, color: '#b45309', bg: '#fef9c3' },
          { icon: 'check-double', label: 'Paid Invoices',   val: paidCount,    color: '#15803d', bg: '#dcfce7' },
          { icon: 'hourglass',    label: 'Pending',          val: pendCount,    color: '#dc2626', bg: '#fee2e2' },
        ].map(({ icon, label, val, color, bg }) => (
          <div key={label} style={{ background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '13px', padding: '16px 18px', display: 'flex', alignItems: 'center', gap: '13px', boxShadow: '0 1px 4px rgba(0,0,0,.06)' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '11px', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '17px', color, flexShrink: 0 }}>
              <i className={`fa-solid fa-${icon}`} />
            </div>
            <div>
              <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px' }}>{label}</div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '19px', color: '#1e293b', marginTop: '2px' }}>{val}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '16px' }}>
        {/* Search */}
        <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
          <input type="text" placeholder="Search by shop name, email, or ID..." value={search} onChange={e => setSearch(e.target.value)}
            style={{ ...inpStyle, width: '100%', paddingLeft: '36px', boxShadow: '0 1px 3px rgba(0,0,0,.07)' }}
            onFocus={e => { e.target.style.borderColor = '#16a34a'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)' }}
            onBlur={e => { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = '0 1px 3px rgba(0,0,0,.07)' }}
          />
        </div>
        {['all', 'Paid', 'Pending'].map(s => {
          const active = filterStatus === s
          const icon = s === 'all' ? 'border-all' : s === 'Paid' ? 'circle-check' : 'clock'
          return (
            <div key={s} onClick={() => setFilterStatus(s)}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 16px', borderRadius: '9px', border: `1.5px solid ${active ? '#16a34a' : '#e2e8f0'}`, background: active ? '#16a34a' : '#fff', color: active ? '#fff' : '#64748b', fontSize: '13px', fontWeight: 600, cursor: 'pointer', transition: 'all .18s', boxShadow: active ? '0 2px 8px rgba(22,163,74,.25)' : 'none' }}>
              <i className={`fa-solid fa-${icon}`} />
              {s === 'all' ? 'All' : s}
              <span style={{ padding: '1px 6px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: active ? 'rgba(255,255,255,.25)' : '#f1f5f9', color: active ? '#fff' : '#64748b' }}>
                {s === 'all' ? totalCount : (s === 'Paid' ? paidCount : pendCount)}
              </span>
            </div>
          )
        })}
      </div>

      <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '12px' }}>
        <strong style={{ color: '#1e293b' }}>{total}</strong> record{total !== 1 ? 's' : ''} found
      </div>

      {/* Payment Cards */}
      {filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px solid #e2e8f0' }}>
          <i className="fa-solid fa-receipt" style={{ fontSize: '40px', marginBottom: '14px', display: 'block', opacity: .3 }} />
          <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '4px', color: '#64748b' }}>No payments found</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(320px,1fr))', gap: '14px' }}>
          {filtered.map(p => {
            const ss = STATUS_STYLE[p.status]
            return (
              <div key={p.id} style={{ background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '16px 20px', boxShadow: '0 1px 4px rgba(0,0,0,.05)', transition: 'all .2s', display: 'flex', flexDirection: 'column' }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = '#bbf7d0'; e.currentTarget.style.boxShadow = '0 4px 16px rgba(22,163,74,.08)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.boxShadow = '0 1px 4px rgba(0,0,0,.05)' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                  {/* Left */}
                  <div style={{ display: 'flex', gap: '13px', alignItems: 'flex-start', minWidth: 0 }}>
                    <div style={{ width: '42px', height: '42px', borderRadius: '11px', background: ss.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', color: ss.color, flexShrink: 0 }}>
                      <i className={`fa-solid fa-${ss.icon}`} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '14px', color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.shop}</div>
                      {p.email && <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.email}</div>}
                      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                        <span style={{ background: '#f1f5f9', borderRadius: '5px', padding: '1px 6px', fontWeight: 600 }}>{p.id}</span>
                        &nbsp;·&nbsp;{p.month}
                      </div>
                    </div>
                  </div>

                  {/* Print icon */}
                  <button onClick={() => printPaymentInvoice(p, platform)} title="Print Invoice (A4)" style={{
                    width: '32px', height: '32px', borderRadius: '8px', border: '1px solid #e2e8f0',
                    background: '#f5f7fa', color: '#475569', cursor: 'pointer', flexShrink: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                    onMouseEnter={e => { e.currentTarget.style.background = '#dcfce7'; e.currentTarget.style.color = '#16a34a'; e.currentTarget.style.borderColor = '#16a34a' }}
                    onMouseLeave={e => { e.currentTarget.style.background = '#f5f7fa'; e.currentTarget.style.color = '#475569'; e.currentTarget.style.borderColor = '#e2e8f0' }}
                  >
                    <i className="fa-solid fa-print" style={{ fontSize: '13px' }} />
                  </button>
                </div>

                <div style={{ marginTop: '10px' }}>
                  <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '20px', color: '#1e293b' }}>
                    ₨ {p.amount.toLocaleString()}
                  </div>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 10px', borderRadius: '7px', fontSize: '11px', fontWeight: 700, background: ss.bg, color: ss.color, marginTop: '4px' }}>
                    <i className={`fa-solid fa-${ss.icon}`} style={{ fontSize: '9px' }} /> {p.status}
                  </span>
                </div>

                {/* Details bar */}
                <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #f1f5f9', fontSize: '12px', color: '#64748b' }}>
                  <span><i className="fa-solid fa-tag" style={{ marginRight: '4px', color: '#6d28d9' }} />{p.plan}</span>
                  <span><i className="fa-solid fa-calendar" style={{ marginRight: '4px', color: '#16a34a' }} />{p.date}</span>
                  {p.method && (
                    <span><i className={`fa-solid fa-${METHOD_ICON[p.method] || 'credit-card'}`} style={{ marginRight: '4px', color: '#10b981' }} />{p.method}</span>
                  )}
                </div>

                {/* Action btns */}
                <div style={{ marginTop: '12px', display: 'flex', gap: '7px' }}>
                  {p.status === 'Pending' && (
                    <button onClick={() => { setMarkModal(p); setMarkMethod('EasyPaisa') }}
                      style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', padding: '7px 12px', borderRadius: '7px', border: 'none', background: '#dcfce7', color: '#16a34a', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                      onMouseEnter={e => e.currentTarget.style.background = '#bbf7d0'}
                      onMouseLeave={e => e.currentTarget.style.background = '#dcfce7'}
                    >
                      <i className="fa-solid fa-circle-check" /> Mark Paid
                    </button>
                  )}
                  <button onClick={() => deletePayment(p.id)}
                    style={{ flex: p.status === 'Pending' ? 'none' : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', padding: '7px 12px', borderRadius: '7px', border: 'none', background: '#fee2e2', color: '#dc2626', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                    onMouseEnter={e => e.currentTarget.style.background = '#fecaca'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fee2e2'}
                  >
                    <i className="fa-solid fa-trash" /> Delete
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Pagination page={page} totalPages={totalPages} total={total} pageSize={PAGE_SIZE} onPageChange={setPage} />

      {/* ── MARK PAID MODAL ── */}
      <Modal isOpen={!!markModal} onClose={() => setMarkModal(null)}>
        {markModal && <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
            <div style={{ fontWeight: 800, fontSize: '18px', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <i className="fa-solid fa-circle-check" style={{ color: '#16a34a' }} /> Mark Payment
            </div>
            <button onClick={() => setMarkModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px' }}>
              <i className="fa-solid fa-xmark" />
            </button>
          </div>

          <div style={{ background: '#f0fdf4', borderRadius: '10px', padding: '13px', marginBottom: '18px', border: '1px solid #bbf7d0' }}>
            <div style={{ fontWeight: 700, color: '#1e293b' }}>{markModal.shop}</div>
            <div style={{ fontSize: '13px', color: '#15803d', fontWeight: 700, marginTop: '4px' }}>₨ {markModal.amount.toLocaleString()}</div>
          </div>

          <Label>Payment Method</Label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '18px' }}>
            {['Cash', 'EasyPaisa', 'JazzCash', 'Bank Transfer'].map(m => (
              <button key={m} onClick={() => setMarkMethod(m)}
                style={{ padding: '10px 8px', borderRadius: '9px', border: `2px solid ${markMethod === m ? '#16a34a' : '#e2e8f0'}`, background: markMethod === m ? '#dcfce7' : '#fff', color: markMethod === m ? '#15803d' : '#64748b', fontWeight: 700, fontSize: '12px', cursor: 'pointer', textAlign: 'center' }}>
                <i className={`fa-solid fa-${METHOD_ICON[m]}`} style={{ display: 'block', fontSize: '18px', marginBottom: '4px' }} />
                {m}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={() => setMarkModal(null)}
              style={{ flex: 1, padding: '11px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
              Cancel
            </button>
            <button onClick={markPaid}
              style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: '#16a34a', color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}
              onMouseEnter={e => e.currentTarget.style.background = '#15803d'}
              onMouseLeave={e => e.currentTarget.style.background = '#16a34a'}
            >
              <i className="fa-solid fa-check" style={{ marginRight: '6px' }} />Confirm Paid
            </button>
          </div>
        </>}
      </Modal>

      {/* ── ADD PAYMENT MODAL ── */}
      <Modal isOpen={addModal} onClose={() => setAddModal(false)}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
          <div style={{ fontWeight: 800, fontSize: '18px', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fa-solid fa-plus" style={{ color: '#16a34a' }} /> Add Payment Record
          </div>
          <button onClick={() => setAddModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px' }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
          <div style={{ gridColumn: '1/-1' }}>
            <Label>Shop Name (select a user)</Label>
            <select style={inpStyle} value={newPay.userId} onChange={e => selectUserForPayment(e.target.value)}>
              <option value="">-- Select from User Management --</option>
              {allAdmins.map(u => (
                <option key={u._id || u.id} value={u._id || u.id}>{u.name} ({u.plan || 'Basic'})</option>
              ))}
            </select>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '5px' }}>Picking a user auto-fills email, plan and amount below</div>
          </div>
          <div style={{ gridColumn: '1/-1' }}>
            <Label>Email</Label>
            <input style={inpStyle} placeholder="shop@email.com" value={newPay.email} onChange={e => setNewPay({ ...newPay, email: e.target.value })} />
          </div>
          <div>
            <Label>Amount (₨)</Label>
            <input style={inpStyle} type="number" placeholder="1500" value={newPay.amount} onChange={e => setNewPay({ ...newPay, amount: e.target.value })} />
          </div>
          <div>
            <Label>Plan</Label>
            <select style={inpStyle} value={newPay.plan} onChange={e => setNewPay({ ...newPay, plan: e.target.value })}>
              <option>Basic</option><option>Premium</option><option>Enterprise</option>
            </select>
          </div>
          <div>
            <Label>Payment Method</Label>
            <select style={inpStyle} value={newPay.method} onChange={e => setNewPay({ ...newPay, method: e.target.value })}>
              <option>Cash</option><option>EasyPaisa</option><option>JazzCash</option><option>Bank Transfer</option>
            </select>
          </div>
          <div>
            <Label>Month</Label>
            <input style={inpStyle} placeholder="e.g. April 2026" value={newPay.month} onChange={e => setNewPay({ ...newPay, month: e.target.value })} />
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={() => setAddModal(false)}
            style={{ flex: 1, padding: '11px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
            Cancel
          </button>
          <button onClick={handleAdd}
            style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: '#16a34a', color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}
            onMouseEnter={e => e.currentTarget.style.background = '#15803d'}
            onMouseLeave={e => e.currentTarget.style.background = '#16a34a'}
          >
            <i className="fa-solid fa-check" style={{ marginRight: '6px' }} />Add Record
          </button>
        </div>
      </Modal>
    </div>
  )
}
