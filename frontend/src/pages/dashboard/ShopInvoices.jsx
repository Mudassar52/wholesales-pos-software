import { useMemo, useState, useEffect } from 'react'
import { useNavigate, useParams, useOutletContext } from 'react-router-dom'
import { useGetShopsQuery } from '../../store/slices/shopsApiSlice'
import { useGetUdharQuery } from '../../store/slices/udharApiSlice'
import { INITIAL_ORDERS } from './OrderManagement'
import { getLedger, getRemainingForEntry } from './UdharManagement'
import { buildInvoiceHTML, fmt, orderTotal, isWithinDayFilter } from './InvoiceSystem'
import Pagination from '../../components/ui/Pagination'

const SHOP_INVOICES_PAGE_SIZE = 12

/* ─── Small stat box ─── */
function StatBox({ icon, label, value, color, bg }) {
  return (
    <div style={{
      background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px',
      padding: '12px 15px', display: 'flex', alignItems: 'center', gap: '11px',
      boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)',
    }}>
      <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', color, flexShrink: 0 }}>
        <i className={`fa-solid fa-${icon}`} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px' }}>{label}</div>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '20px', color: '#1e293b', lineHeight: 1.15, marginTop: '2px' }}>{value}</div>
      </div>
    </div>
  )
}

/* ─── Paid Invoice Card (Grid View) ─── */
function PaidInvoiceCard({ order, shop }) {
  const total = orderTotal(order)

  const openInvoice = (autoPrint) => {
    const html = buildInvoiceHTML(order, order.id, autoPrint, { shopAddress: shop?.address || '' })
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  return (
    <div style={{
      background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px',
      overflow: 'hidden', display: 'flex', flexDirection: 'column',
      boxShadow: '0 1px 3px rgba(0,0,0,.05)', transition: 'all .2s',
    }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = '#c7d2fe'; e.currentTarget.style.boxShadow = '0 8px 22px rgba(0,0,0,.09)'; e.currentTarget.style.transform = 'translateY(-2px)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.05)'; e.currentTarget.style.transform = '' }}
    >
      <div style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: 'linear-gradient(135deg,#dcfce7,#dcfce7)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <i className="fa-solid fa-file-invoice-dollar" style={{ color: '#16a34a', fontSize: '15px' }} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '14px', color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{order.id}</div>
            <div style={{ fontSize: '11px', color: '#94a3b8' }}>{order.date} · {order.time}</div>
          </div>
          <span style={{ padding: '4px 10px', borderRadius: '20px', fontSize: '10.5px', fontWeight: 700, background: '#dcfce7', color: '#16a34a', whiteSpace: 'nowrap', flexShrink: 0 }}>
            <i className="fa-solid fa-circle-check" style={{ marginRight: '4px' }} />Paid
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
          <div>
            <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px' }}>Customer</div>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{order.customer}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px' }}>Order Taker</div>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{order.salesman || '—'}</div>
          </div>
        </div>

        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '19px', color: '#1e293b' }}>{fmt(total)}</div>
      </div>

      <div style={{ display: 'flex', gap: '8px', padding: '10px 16px', borderTop: '1px solid #e2e8f0', background: '#f8fafc' }}>
        <button onClick={() => openInvoice(false)} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '8px', borderRadius: '9px', border: 'none', background: '#dcfce7', color: '#15803d', fontSize: '12px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Plus Jakarta Sans',sans-serif" }}>
          <i className="fa-solid fa-eye" /> View
        </button>
        <button onClick={() => openInvoice(true)} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '8px', borderRadius: '9px', border: 'none', background: '#ede9fe', color: '#6d28d9', fontSize: '12px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Plus Jakarta Sans',sans-serif" }}>
          <i className="fa-solid fa-print" /> Print
        </button>
      </div>
    </div>
  )
}

/* ─── Main: Shop Invoices Page ─── */
export default function ShopInvoices() {
  const { id } = useParams()
  const navigate = useNavigate()
  const ctx = useOutletContext() || {}
  const orders = ctx.sharedOrders ?? INITIAL_ORDERS

  const { data: shops = [] } = useGetShopsQuery({})
  const shop = shops.find(s => String(s.id) === String(id))

  const { data: dbLedger = [] } = useGetUdharQuery()
  // Group the flat udhar ledger by shopId, same shape UdharManagement uses internally
  const udharLedger = useMemo(() => {
    const grouped = {}
    dbLedger.forEach(entry => {
      const cId = entry.customerId
      if (!grouped[cId]) grouped[cId] = { shopId: cId, entries: [] }
      grouped[cId].entries.push({
        id: entry.id, _id: entry._id, date: entry.date, type: entry.type,
        desc: entry.desc, products: entry.products || [], total: entry.total || 0,
        advance: entry.advance || 0, udharAmt: entry.udharAmt,
        relatedEntryId: entry.relatedEntryId || null,
      })
    })
    return Object.values(grouped)
  }, [dbLedger])

  // Udhar invoices for this shop whose balance has been fully cleared —
  // these "graduate" into the paid-invoices list, same as a normal Paid order
  const clearedUdharInvoices = useMemo(() => {
    if (!shop) return []
    return getLedger(udharLedger, shop.id)
      .filter(e => e.type === 'udhar' && (e.total || 0) > 0 && getRemainingForEntry(udharLedger, shop.id, e) <= 0)
      .map(e => ({
        id: `UDH-${String(e._id || e.id).slice(-6).toUpperCase()}`,
        date: e.date, time: '',
        customer: shop.ownerName || shop.name,
        salesman: '',
        shop: shop.name,
        products: e.products || [],
        payment: 'Paid',
        status: 'completed',
        fromUdhar: true,
      }))
  }, [udharLedger, shop])

  const [search, setSearch] = useState('')
  const [dayFilter, setDayFilter] = useState('all')
  const [page, setPage] = useState(1)

  // Only PAID + completed invoices belonging to this shop (regular orders + cleared udhar invoices)
  const shopOrders = useMemo(() => {
    if (!shop) return []
    const paidOrders = orders.filter(o =>
      o.status === 'completed' &&
      o.payment === 'Paid' &&
      (o.shop || '').trim().toLowerCase() === (shop.name || '').trim().toLowerCase()
    )
    return [...paidOrders, ...clearedUdharInvoices]
  }, [orders, shop, clearedUdharInvoices])

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return shopOrders
      .filter(o => isWithinDayFilter(o, dayFilter))
      .filter(o => !q || o.id.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q))
      .slice()
      .reverse()
  }, [shopOrders, search, dayFilter])

  useEffect(() => { setPage(1) }, [search, dayFilter])
  const invTotalPages = Math.max(1, Math.ceil(filtered.length / SHOP_INVOICES_PAGE_SIZE))
  const pagedInvoices = filtered.slice((page - 1) * SHOP_INVOICES_PAGE_SIZE, page * SHOP_INVOICES_PAGE_SIZE)

  const totalPaid = shopOrders.length
  const totalRevenue = shopOrders.reduce((s, o) => s + orderTotal(o), 0)

  const selStyle = {
    padding: '9px 13px', border: '1.5px solid #e2e8f0', borderRadius: '10px',
    fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
    background: '#fff', outline: 'none', cursor: 'pointer',
  }

  if (!shop) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8' }}>
        <i className="fa-solid fa-store-slash" style={{ fontSize: '48px', marginBottom: '14px', display: 'block', opacity: .3 }} />
        <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '10px', color: '#64748b' }}>Shop not found</div>
        <button onClick={() => navigate('/shops')} style={{ padding: '9px 18px', borderRadius: '9px', background: '#16a34a', color: '#fff', border: 'none', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>
          <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }} />Back to Shops
        </button>
      </div>
    )
  }

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <button onClick={() => navigate('/shops')} style={{
          width: '38px', height: '38px', borderRadius: '10px', border: '1px solid #e2e8f0',
          background: '#fff', color: '#64748b', cursor: 'pointer', flexShrink: 0,
        }}>
          <i className="fa-solid fa-arrow-left" />
        </button>
        <div style={{ width: '46px', height: '46px', borderRadius: '12px', background: 'linear-gradient(135deg,#dcfce7,#ede9fe)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '19px', color: '#6366f1', flexShrink: 0 }}>
          <i className="fa-solid fa-store" />
        </div>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '20px', color: '#1e293b' }}>{shop.name}</div>
          <div style={{ fontSize: '12.5px', color: '#94a3b8' }}>Paid invoices for this shop</div>
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '14px', marginBottom: '20px' }}>
        <StatBox icon="file-invoice-dollar" label="Paid Invoices" value={totalPaid} color="#16a34a" bg="#dcfce7" />
        <StatBox icon="circle-dollar-to-slot" label="Total Paid Amount" value={fmt(totalRevenue)} color="#16a34a" bg="#dcfce7" />
      </div>

      {/* Toolbar: search + date filter */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '13px 16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '18px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
          <input
            type="text"
            placeholder="Search by invoice ID or customer..."
            value={search}
            onChange={e => setSearch(e.target.value)}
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
      </div>

      <div style={{ fontSize: '12.5px', color: '#94a3b8', marginBottom: '14px' }}>
        Showing <strong style={{ color: '#1e293b' }}>{filtered.length}</strong> paid invoice{filtered.length !== 1 ? 's' : ''}
      </div>

      {filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px dashed #e2e8f0' }}>
          <i className="fa-solid fa-file-circle-xmark" style={{ fontSize: '48px', marginBottom: '14px', display: 'block', opacity: .3 }} />
          <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '6px', color: '#64748b' }}>No paid invoices found</div>
          <div style={{ fontSize: '13px' }}>Try a different filter or search term</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: '14px' }}>
          {pagedInvoices.map(o => <PaidInvoiceCard key={o.id} order={o} shop={shop} />)}
        </div>
      )}

      <Pagination page={page} totalPages={invTotalPages} total={filtered.length} pageSize={SHOP_INVOICES_PAGE_SIZE} onPageChange={setPage} />
    </div>
  )
}
