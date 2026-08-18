import { useState, useMemo, useEffect } from 'react'
import { useParams, useNavigate, useOutletContext } from 'react-router-dom'
import { useGetSalesmenQuery } from '../../store/slices/salesmanApiSlice'
import Pagination from '../../components/ui/Pagination'

const SP_ORDERS_PAGE_SIZE = 10

const ACCENT = '#6366f1'
const fmt = n => 'Rs ' + Number(n || 0).toLocaleString()
const orderTotal = o => (o.products || []).reduce((s, p) => s + p.qty * p.price, 0)
const PROFIT_MARGIN = 0.22 // used only when backend doesn't send a real per-order profit figure

/* ─── Period filter helper — Today / Week / Month / Year ─── */
function isWithinPeriod(order, period) {
  if (period === 'all') return true
  const raw = order.createdAt || order.date
  const d = new Date(raw)
  if (isNaN(d.getTime())) return true
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (period === 'today') return d >= startOfToday
  if (period === 'week') {
    const from = new Date(startOfToday); from.setDate(from.getDate() - 7)
    return d >= from
  }
  if (period === 'month') {
    const from = new Date(startOfToday); from.setMonth(from.getMonth() - 1)
    return d >= from
  }
  if (period === 'year') {
    const from = new Date(startOfToday); from.setFullYear(from.getFullYear() - 1)
    return d >= from
  }
  return true
}

/* ─── Small stat card ─── */
function StatCard({ icon, iconBg, iconColor, label, value, sub }) {
  return (
    <div style={{
      background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px',
      padding: '13px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)',
    }}>
      <div style={{ width: '34px', height: '34px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', background: iconBg, color: iconColor, marginBottom: '6px' }}>
        <i className={`fa-solid fa-${icon}`} />
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '20px', fontWeight: 900, lineHeight: 1, letterSpacing: '-.5px', color: '#1e293b' }}>{value}</div>
      {sub && <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>{sub}</div>}
    </div>
  )
}

const Row = ({ icon, label, value }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 0', borderBottom: '1px solid #f1f5f9' }}>
    <div style={{ width: '30px', height: '30px', borderRadius: '8px', background: '#f5f7fa', color: '#6366f1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', flexShrink: 0 }}>
      <i className={`fa-solid ${icon}`} />
    </div>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px' }}>{label}</div>
      <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#1e293b', wordBreak: 'break-all' }}>{value}</div>
    </div>
  </div>
)

export default function SalesmanProfile() {
  const { id } = useParams()
  const navigate = useNavigate()
  const ctx = useOutletContext() || {}
  const orders = ctx.sharedOrders ?? []
  const [showPwd, setShowPwd] = useState(false)
  const [period, setPeriod] = useState('month')
  const [ordersPage, setOrdersPage] = useState(1)

  const { data: salesmen = [], isLoading } = useGetSalesmenQuery()
  const sm = salesmen.find(s => (s._id || s.id) === id)

  const periodBtns = [
    { key: 'today', label: 'Today', icon: 'sun' },
    { key: 'week',  label: 'Week',  icon: 'calendar-week' },
    { key: 'month', label: 'Month', icon: 'calendar-days' },
    { key: 'year',  label: 'Year',  icon: 'calendar' },
    { key: 'all',   label: 'All Time', icon: 'infinity' },
  ]

  // Orders attributed to this salesman (matched by name — orders don't
  // carry a salesman id, only the name that was set at order time)
  const smOrders = useMemo(() => {
    if (!sm) return []
    const name = (sm.name || '').trim().toLowerCase()
    if (!name) return []
    return orders.filter(o => (o.salesman || '').trim().toLowerCase() === name)
  }, [orders, sm])

  const periodOrders = useMemo(
    () => smOrders.filter(o => o.status !== 'cancelled' && isWithinPeriod(o, period)),
    [smOrders, period]
  )

  const periodSales   = periodOrders.reduce((s, o) => s + orderTotal(o), 0)
  const periodProfit  = Math.round(periodSales * PROFIT_MARGIN)
  const periodCount   = periodOrders.length

  useEffect(() => { setOrdersPage(1) }, [period, id])
  const spOrdersTotalPages = Math.max(1, Math.ceil(periodOrders.length / SP_ORDERS_PAGE_SIZE))
  const pagedPeriodOrders = periodOrders.slice((ordersPage - 1) * SP_ORDERS_PAGE_SIZE, ordersPage * SP_ORDERS_PAGE_SIZE)

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
        <i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: '28px', color: ACCENT }} />
      </div>
    )
  }

  if (!sm) {
    return (
      <div style={{ textAlign: 'center', padding: '80px 20px', color: '#94a3b8' }}>
        <i className="fa-solid fa-user-slash" style={{ fontSize: '48px', marginBottom: '14px', display: 'block', opacity: .3 }} />
        <div style={{ fontSize: '16px', fontWeight: 700, color: '#64748b', marginBottom: '10px' }}>Order Taker not found</div>
        <button onClick={() => navigate('/salesman')} style={{
          padding: '9px 18px', borderRadius: '9px', border: 'none', background: ACCENT, color: '#fff',
          fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700, cursor: 'pointer',
        }}>
          <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }} />Back to Order Taker Management
        </button>
      </div>
    )
  }

  const isActive = sm.status === 'Active' || sm.status === 'active'
  const statusLabel = isActive ? 'Active' : (sm.status === 'Locked' || sm.status === 'blocked' ? 'Blocked' : sm.status)

  return (
    <div>
      {/* Back link */}
      <button onClick={() => navigate('/salesman')} style={{
        display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'none', border: 'none',
        color: '#64748b', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 600,
        cursor: 'pointer', marginBottom: '16px', padding: '6px 0',
      }}>
        <i className="fa-solid fa-arrow-left" /> Back to Order Taker Management
      </button>

      {/* Header */}
      <div style={{
        background: 'linear-gradient(135deg,#6366f1,#16a34a)', borderRadius: '18px',
        padding: '24px 28px', marginBottom: '24px', display: 'flex', alignItems: 'center',
        gap: '16px', flexWrap: 'wrap', boxShadow: '0 4px 20px rgba(99,102,241,.25)',
      }}>
        <div style={{ width: '60px', height: '60px', borderRadius: '16px', background: 'rgba(255,255,255,.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '26px', color: '#fff', flexShrink: 0 }}>
          <i className="fa-solid fa-user-tie" />
        </div>
        <div style={{ flex: 1, minWidth: '200px' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '22px', color: '#fff' }}>{sm.name}</div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginTop: '6px', padding: '3px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: 'rgba(255,255,255,.22)', color: '#fff' }}>
            <i className={`fa-solid ${isActive ? 'fa-circle-check' : 'fa-ban'}`} style={{ fontSize: '9px' }} />{statusLabel}
          </span>
        </div>
      </div>

      {/* Period Filters */}
      <div style={{
        background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px',
        padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '8px',
        flexWrap: 'wrap', marginBottom: '20px', boxShadow: '0 1px 4px rgba(0,0,0,.05)',
      }}>
        <span style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.4px', marginRight: '4px' }}>
          <i className="fa-regular fa-calendar-days" style={{ marginRight: '5px' }} />Period
        </span>
        {periodBtns.map(({ key, label, icon }) => (
          <button key={key} onClick={() => setPeriod(key)} style={{
            padding: '7px 14px', borderRadius: '8px', cursor: 'pointer',
            border: `1px solid ${period === key ? ACCENT : '#e2e8f0'}`,
            background: period === key ? ACCENT : '#f5f7fa',
            color: period === key ? '#fff' : '#64748b',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12.5px', fontWeight: period === key ? 700 : 500,
            transition: 'all .18s', whiteSpace: 'nowrap',
          }}>
            <i className={`fa-solid fa-${icon}`} style={{ fontSize: '11px', marginRight: '5px' }} />{label}
          </button>
        ))}
      </div>

      {/* Performance Stats for selected period */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '14px', marginBottom: '22px' }}>
        <StatCard icon="bag-shopping"          iconBg="#dcfce7" iconColor="#15803d" label="Orders"  value={periodCount} sub={`In selected period`} />
        <StatCard icon="chart-line"            iconBg="#ede9fe" iconColor="#6d28d9" label="Sales"   value={fmt(periodSales)} sub="Total order value" />
        <StatCard icon="sack-dollar"           iconBg="#d1fae5" iconColor="#047857" label="Profit"  value={fmt(periodProfit)} sub={`Estimated (${(PROFIT_MARGIN * 100).toFixed(0)}% margin)`} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '18px' }} className="smp-grid">
        {/* Recent orders in period */}
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,.07)' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', marginBottom: '14px' }}>
            <i className="fa-solid fa-receipt" style={{ color: ACCENT, marginRight: '7px' }} />Orders in this period
          </div>
          {periodOrders.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#94a3b8', padding: '30px 0', fontSize: '13px' }}>
              <i className="fa-solid fa-inbox" style={{ fontSize: '30px', marginBottom: '8px', display: 'block', opacity: .3 }} />
              Is period mein koi order nahi hai
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['Order ID', 'Shop', 'Date', 'Amount'].map(h => (
                      <th key={h} style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', padding: '8px 10px', textAlign: 'left', borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedPeriodOrders.map(o => (
                    <tr key={o.id}>
                      <td style={{ padding: '9px 10px', borderBottom: '1px solid #f1f5f9', fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, color: ACCENT, fontSize: '12.5px' }}>{o.id}</td>
                      <td style={{ padding: '9px 10px', borderBottom: '1px solid #f1f5f9', fontWeight: 600, color: '#1e293b', fontSize: '13px' }}>{o.shop}</td>
                      <td style={{ padding: '9px 10px', borderBottom: '1px solid #f1f5f9', color: '#64748b', fontSize: '12.5px' }}>{o.date}</td>
                      <td style={{ padding: '9px 10px', borderBottom: '1px solid #f1f5f9', fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, color: '#10b981', fontSize: '13px' }}>{fmt(orderTotal(o))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={ordersPage} totalPages={spOrdersTotalPages} total={periodOrders.length} pageSize={SP_ORDERS_PAGE_SIZE} onPageChange={setOrdersPage} />
            </div>
          )}
        </div>

        {/* Details */}
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,.07)' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', marginBottom: '10px' }}>
            <i className="fa-solid fa-id-card-clip" style={{ color: ACCENT, marginRight: '7px' }} />Details
          </div>
          <Row icon="fa-envelope" label="Email" value={sm.email || '—'} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 0', borderBottom: '1px solid #f1f5f9' }}>
            <div style={{ width: '30px', height: '30px', borderRadius: '8px', background: '#f5f7fa', color: '#6366f1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', flexShrink: 0 }}>
              <i className="fa-solid fa-key" />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px' }}>Password</div>
              <div onClick={() => setShowPwd(p => !p)} style={{ cursor: 'pointer', userSelect: 'none', fontSize: '13.5px', fontWeight: 600, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>{showPwd ? (sm.plainPassword || '••••••••') : '••••••••'}</span>
                <i className={`fa-solid ${showPwd ? 'fa-eye-slash' : 'fa-eye'}`} style={{ fontSize: '11px', color: '#94a3b8' }} />
              </div>
            </div>
          </div>
          <Row icon="fa-phone" label="Number" value={sm.phone || '—'} />
          {sm.cnic && <Row icon="fa-id-card" label="CNIC" value={sm.cnic} />}
          <Row icon="fa-regular fa-calendar" label="Joining Date" value={sm.joined || '—'} />
        </div>
      </div>

      <div style={{ textAlign: 'center', padding: '24px 0 6px', color: '#94a3b8', fontSize: '12px' }}>
        WholesalePro Management System © 2026
      </div>

      <style>{`@media(max-width:900px){.smp-grid{grid-template-columns:1fr !important;}}`}</style>
    </div>
  )
}
