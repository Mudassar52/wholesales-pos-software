import { useState, useEffect } from 'react'
import { Outlet, useNavigate, useLocation, Navigate } from 'react-router-dom'
import Sidebar from '../components/dashboard/Sidebar'
import Topbar from '../components/dashboard/Topbar'
import GlobalLoader from '../components/ui/GlobalLoader'
import { useGetBusinessSettingsQuery } from '../store/slices/authApiSlice'
import usePlatformSettings from '../utils/usePlatformSettings'
import { isPathLocked } from '../utils/accountPermissions'
import { INITIAL_PRODUCTS } from './dashboard/ProductManagement'
import { INITIAL_ORDERS } from './dashboard/OrderManagement'
import { useGetOrdersQuery } from '../store/slices/ordersApiSlice'
import { io } from 'socket.io-client'
import { useGetProductsQuery } from '../store/slices/productsApiSlice'

// Stable empty arrays used as RTK Query defaults — prevents new [] reference each render
// which would cause useEffect([dbOrders]) / useEffect([dbProducts]) to fire every render
const EMPTY_ORDERS = []
const EMPTY_PRODUCTS = []

const routeToNav = {
  '/dashboard': 'Dashboard',
  '/products': 'Product Management',
  '/products/categories': 'Product Categories',
  '/products/returns': 'Order Returns',
  '/pos': 'Point of Sale',
  '/orders': 'Order Management',
  '/shops': 'Shops Management',
  '/suppliers': 'Supplier / Purchases',
  '/udhar': 'Udhar Management',
  '/salesman': 'Order Taker Management',
  '/invoices': 'Invoice System',
  '/expenses': 'Expenses',
  '/reports': 'Reports',
  '/settings': 'System Settings',
  '/super-admin': 'Super Admin Panel',
}

export default function DashboardLayout({ user, onLogout }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(window.innerWidth > 768)
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768)
  const [period, setPeriod] = useState('weekly')
  
  const { data: settings } = useGetBusinessSettingsQuery()
  const platform = usePlatformSettings()
  // Branding is now controlled platform-wide from the Super Admin panel.
  const brandedSettings = { ...settings, brandName: platform.brandName, logoSrc: platform.logoSrc }
  // Helper: normalize salesman orders and assign proper prefixed IDs
  function normalizeSalesmanOrders(salesmanOrders, existingOrders = []) {
    const invSettings = (() => { try { return JSON.parse(localStorage.getItem('wholesale_inv') || '{}') } catch { return {} } })()
    const prefix = invSettings.prefix || 'INV-'
    // Find max numeric ID already used
    const allIds = [...existingOrders, ...salesmanOrders]
    const usedNums = allIds.map(o => { const n = parseInt((o.adminId || o.id || '').replace(/[^0-9]/g, '')); return isNaN(n) ? 0 : n }).filter(n => n > 0)
    let counter = usedNums.length ? Math.max(...usedNums) : 0
    return salesmanOrders.map(o => {
      // If already has an adminId keep it, else assign new one
      const adminId = o.adminId || (() => { counter++; return prefix + String(counter).padStart(3, '0') })()
      return {
        ...o,
        id: adminId,
        adminId,
        shop: o.shopName || o.shop || '',
        customer: o.shopOwner || o.customer || '',
        salesman: o.salesmanName || '',
        _fromSalesman: true,
      }
    })
  }

  const { data: dbOrders = EMPTY_ORDERS } = useGetOrdersQuery()
  const { data: dbProducts = EMPTY_PRODUCTS } = useGetProductsQuery({})
  const [sharedOrders, setSharedOrders] = useState([])

  useEffect(() => {
    try {
      const salesmanOrders = JSON.parse(localStorage.getItem('salesman_orders') || '[]')
      const normalized = normalizeSalesmanOrders(salesmanOrders, dbOrders)
      setSharedOrders([...dbOrders, ...normalized])
    } catch {
      setSharedOrders(dbOrders)
    }
  }, [dbOrders])

  // Sync salesman orders when localStorage changes (cross-tab support)
  useEffect(() => {
    function syncSalesmanOrders() {
      try {
        const salesmanOrders = JSON.parse(localStorage.getItem('salesman_orders') || '[]')
        setSharedOrders(prev => {
          const nonSalesman = prev.filter(o => !o._fromSalesman)
          const normalized = normalizeSalesmanOrders(salesmanOrders, nonSalesman)
          return [...nonSalesman, ...normalized]
        })
      } catch {}
    }
    window.addEventListener('storage', syncSalesmanOrders)
    // Also poll every 5 seconds for same-tab updates
    const interval = setInterval(syncSalesmanOrders, 5000)
    return () => {
      window.removeEventListener('storage', syncSalesmanOrders)
      clearInterval(interval)
    }
  }, [])

  const [lowStockItems, setLowStockItems] = useState([])

  const shopId = user ? (user.role === 'admin' ? user._id || user.id : user.shopId) : null

  useEffect(() => {
    if (!shopId) return

    // Connect to backend Socket.io server
    const socket = io(import.meta.env.VITE_API_URL)

    socket.on('connect', () => {
      console.log('Connected to WebSocket server')
      // Join the shop's tenant room
      socket.emit('join-shop', { shopId })
    });

    // Listen for low stock status
    socket.on('stock-status', (data) => {
      if (data && data.lowStockItems) {
        setLowStockItems(data.lowStockItems)
      }
    });

    // Listen for real-time stock alert push notifications
    socket.on('low-stock-alert', (data) => {
      console.log('Low stock alert received:', data)
      if (data && data.product) {
        setLowStockItems(prev => {
          const exists = prev.some(p => p.id === data.product.id)
          if (exists) {
            return prev.map(p => p.id === data.product.id ? data.product : p)
          } else {
            return [...prev, data.product]
          }
        })
      }
    });

    return () => {
      socket.disconnect()
    }
  }, [shopId])

  // Sync lowStockItems dynamically with the live database products list
  useEffect(() => {
    if (dbProducts.length > 0) {
      const items = dbProducts
        .filter(p => p.stock === 0 || p.stock <= (p.threshold !== undefined && p.threshold !== null ? Number(p.threshold) : 10))
        .map(p => ({
          id: p.id,
          name: p.name,
          stock: p.stock,
          threshold: p.threshold !== undefined && p.threshold !== null ? Number(p.threshold) : 10,
        }))
      setLowStockItems(items)
    } else {
      setLowStockItems([])
    }
  }, [dbProducts])

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 768
      setIsMobile(mobile)
      if (!mobile) setSidebarOpen(true)
      else setSidebarOpen(false)
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  if (!user) return <Navigate to="/auth" replace />

  const accountId = user.role === 'admin' ? (user._id || user.id) : user.shopId
  if (isPathLocked(accountId, location.pathname)) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0f4f8', padding: '20px' }}>
        <div style={{ background: '#fff', border: '1px solid #fecaca', borderRadius: '16px', padding: '40px', maxWidth: '420px', textAlign: 'center', boxShadow: '0 10px 40px rgba(0,0,0,.08)' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '14px', background: '#fee2e2', color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', margin: '0 auto 16px' }}>
            <i className="fa-solid fa-lock" />
          </div>
          <div style={{ fontWeight: 800, fontSize: '17px', color: '#1e293b', marginBottom: '8px' }}>Access Restricted</div>
          <div style={{ fontSize: '13.5px', color: '#64748b', marginBottom: '20px' }}>This page has been locked for your account by the Super Admin. Please contact support if you believe this is a mistake.</div>
          <button onClick={() => navigate('/dashboard')} style={{ padding: '10px 22px', borderRadius: '9px', border: 'none', background: '#16a34a', color: '#fff', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>
            <i className="fa-solid fa-house" style={{ marginRight: '6px' }} />Back to Dashboard
          </button>
        </div>
      </div>
    )
  }

  const activeNav = routeToNav[location.pathname]
    || (location.pathname.startsWith('/salesman/') ? 'Order Taker Management' : (location.pathname.startsWith('/shops/') ? 'Shops Management' : 'Dashboard'))

  const handleNavClick = (label, path) => {
    navigate(path)
    if (isMobile) setSidebarOpen(false)
  }

  return (
    <div style={{ background: '#f0f4f8', minHeight: '100vh', overflowX: 'hidden' }}>
      <GlobalLoader />
      {isMobile && sidebarOpen && (
        <div onClick={() => setSidebarOpen(false)} style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)',
          zIndex: 999, backdropFilter: 'blur(2px)'
        }} />
      )}

      <Sidebar
        isOpen={sidebarOpen}
        activeNav={activeNav}
        onNavClick={handleNavClick}
        onLogout={onLogout}
        isMobile={isMobile}
        user={user}
        settings={brandedSettings}
      />

      <Topbar
        sidebarOpen={sidebarOpen}
        onToggle={() => setSidebarOpen(p => !p)}
        pageTitle={activeNav}
        period={period}
        onPeriodChange={setPeriod}
        isMobile={isMobile}
        showPeriodTabs={location.pathname === '/dashboard' || location.pathname === '/'}
        lowStockItems={lowStockItems}
      />

      <main style={{
        marginLeft: isMobile ? 0 : (sidebarOpen ? '260px' : '64px'),
        marginTop: '60px',
        padding: isMobile ? '10px 8px' : '24px 28px',
        transition: 'margin-left 0.3s ease',
        minHeight: 'calc(100vh - 60px)',
        background: '#f0f4f8',
        overflowX: 'hidden',
      }}>
        <Outlet context={{ period, setPeriod, isMobile, sharedOrders, setSharedOrders, sidebarOpen, accountId }} />
      </main>
    </div>
  )
}
