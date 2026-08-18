import { useState, useEffect } from 'react'
import { useOutletContext, useNavigate } from 'react-router-dom'
import { useGetShopsQuery } from '../../store/slices/shopsApiSlice'
import { useGetProductsQuery } from '../../store/slices/productsApiSlice'
import Pagination from '../../components/ui/Pagination'

const SD_ORDERS_PAGE_SIZE = 10

const fmt = n => 'Rs ' + Number(n).toLocaleString('en-PK')

function StatCard({ icon, label, value, color, bg, sub, onClick }) {
  return (
    <div onClick={onClick} style={{
      background: '#fff', border: '1.5px solid #e2e8f0',
      borderRadius: '14px', padding: '13px 16px', cursor: onClick ? 'pointer' : 'default',
      boxShadow: '0 1px 3px rgba(0,0,0,.07)', transition: 'all .2s',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,.1)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.07)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', color }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '22px', fontWeight: 900, color, lineHeight: 1 }}>{value}</div>
      {sub && <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{sub}</div>}
    </div>
  )
}

export default function SalesmanDashboard() {
  const { user } = useOutletContext() || {}
  const navigate = useNavigate()
  const [ordersPage, setOrdersPage] = useState(1)

  // Read orders from localStorage
  const orders = (() => {
    try { return JSON.parse(localStorage.getItem('salesman_orders') || '[]') } catch { return [] }
  })()

  const { data: dbShops = [], isLoading: isLoadingShops } = useGetShopsQuery()
  const { data: dbProducts = [], isLoading: isLoadingProds } = useGetProductsQuery()

  if (isLoadingShops || isLoadingProds) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 20px', gap: '12px' }}>
        <div style={{ width: '40px', height: '40px', borderRadius: '50%', border: '4px solid #e2e8f0', borderTopColor: '#16a34a', animation: 'spin 1s linear infinite' }} />
        <div style={{ fontSize: '13px', color: '#94a3b8', fontWeight: 600 }}>Loading dashboard statistics...</div>
        <style>{`@keyframes spin{to{transform:rotate(360deg);}}`}</style>
      </div>
    )
  }

  const myOrders = orders.filter(o => o.salesmanEmail === user?.email)
  const totalSales = myOrders.filter(o => o.status !== 'cancelled').reduce((s, o) => s + (o.total || 0), 0)
  const udaarOrders = myOrders.filter(o => o.payment === 'Udaar')
  const totalUdaar = udaarOrders.reduce((s, o) => s + Math.max(0, (o.total || 0) - (o.advance || 0)), 0)
  const lowStock = dbProducts.filter(p => p.stock === 0 || p.stock <= p.threshold)
  const activeShops = dbShops.filter(s => s.status === 'active')

  const recentOrders = [...myOrders].reverse()
  const sdOrdersTotalPages = Math.max(1, Math.ceil(recentOrders.length / SD_ORDERS_PAGE_SIZE))
  const clampedOrdersPage = Math.min(ordersPage, sdOrdersTotalPages)
  const pagedRecentOrders = recentOrders.slice((clampedOrdersPage - 1) * SD_ORDERS_PAGE_SIZE, clampedOrdersPage * SD_ORDERS_PAGE_SIZE)

  const stats = [
    { icon: 'chart-line',          label: 'My Total Sales',    value: fmt(totalSales),            color: '#16a34a', bg: '#dcfce7',   sub: `${myOrders.length} orders placed` },
    { icon: 'cart-shopping',       label: 'Total Orders',      value: myOrders.length,            color: '#6366f1', bg: '#ede9fe',   sub: 'By me' },
    { icon: 'store',               label: 'Active Shops',      value: activeShops.length,         color: '#10b981', bg: '#dcfce7',   sub: 'Available shops' },
    { icon: 'box-open',            label: 'Total Products',    value: dbProducts.length,          color: '#f59e0b', bg: '#fef9c3',   sub: `${lowStock.length} low stock` },
    { icon: 'hand-holding-dollar', label: 'Total Udaar Due',   value: fmt(totalUdaar),            color: '#ef4444', bg: '#fee2e2',   sub: `${udaarOrders.length} udaar orders` },
  ]

  return (
    <div>
      <div style={{ marginBottom: '20px' }}>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '22px', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <i className="fa-solid fa-gauge-high" style={{ color: '#16a34a' }} />
          Mera Dashboard
        </div>
        <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>
          Welcome back, {user?.name}! Yahan apna kaam dekhein.
        </div>
      </div>

      {/* Stats Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '16px', marginBottom: '28px' }}>
        {stats.map(s => <StatCard key={s.label} {...s} />)}
      </div>

      {/* Recent Orders */}
      <div style={{ background: '#fff', borderRadius: '14px', border: '1.5px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.07)' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 700, fontSize: '15px', color: '#1e293b' }}>
            <i className="fa-solid fa-clock-rotate-left" style={{ color: '#16a34a', marginRight: '8px' }} />
            Mere Recent Orders
          </span>
          <button onClick={() => navigate('/salesman/history')} style={{ background: '#dcfce7', color: '#16a34a', border: 'none', padding: '6px 14px', borderRadius: '8px', fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}>
            All Dekho
          </button>
        </div>
        {myOrders.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}>
            <i className="fa-solid fa-cart-shopping" style={{ fontSize: '32px', marginBottom: '12px', display: 'block' }} />
            Abhi koi order nahi. Naya order dale!
          </div>
        ) : (
          <div>
            {pagedRecentOrders.map(o => (
              <div key={o.id} style={{ padding: '14px 20px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>{o.shopName}</div>
                  <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{o.date} · {o.products?.length} items</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#16a34a' }}>Rs {Number(o.total).toLocaleString()}</span>
                  <span style={{ padding: '3px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: o.payment === 'Paid' ? '#dcfce7' : '#fef9c3', color: o.payment === 'Paid' ? '#16a34a' : '#b45309' }}>
                    {o.payment}
                  </span>
                </div>
              </div>
            ))}
            <div style={{ padding: '4px 20px 16px' }}>
              <Pagination page={clampedOrdersPage} totalPages={sdOrdersTotalPages} total={recentOrders.length} pageSize={SD_ORDERS_PAGE_SIZE} onPageChange={setOrdersPage} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
