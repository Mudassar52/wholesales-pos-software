import { useState, useEffect } from 'react'
import { Outlet, useNavigate, useLocation, Navigate } from 'react-router-dom'
import GlobalLoader from '../../components/ui/GlobalLoader'
import usePlatformSettings from '../../utils/usePlatformSettings'

export default function SALayout({ user, onLogout }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768)
  const [sidebarOpen, setSidebarOpen] = useState(window.innerWidth > 768)
  const platform = usePlatformSettings()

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

  useEffect(() => {
    if (isMobile) setSidebarOpen(false)
  }, [location.pathname])

  if (!user || user.role !== 'super-admin') {
    return <Navigate to="/dashboard" replace />
  }

  const collapsedRail = !sidebarOpen && !isMobile
  const railWidth = collapsedRail ? '64px' : '255px'

  const navItems = [
    { label: 'Platform Overview', path: '/super-admin',          icon: 'chart-pie' },
    { label: 'User Management',   path: '/super-admin/users',    icon: 'users-gear' },
    { label: 'Restrict Access',   path: '/super-admin/restrict-access', icon: 'lock' },
    { label: 'Payments',          path: '/super-admin/payments', icon: 'credit-card' },
    { label: 'Settings',          path: '/super-admin/settings', icon: 'gear' },
  ]

  const activeLabel = navItems.find(n => n.path === location.pathname)?.label || 'Super Admin'

  const handleNavClick = (path) => {
    navigate(path)
    if (isMobile) setSidebarOpen(false)
  }

  return (
    <div style={{ background: '#f0f6ff', minHeight: '100vh', fontFamily: "'Plus Jakarta Sans',sans-serif", overflowX: 'hidden' }}>
      <GlobalLoader />

      {/* Mobile Backdrop */}
      {isMobile && sidebarOpen && (
        <div onClick={() => setSidebarOpen(false)} style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)',
          zIndex: 999, backdropFilter: 'blur(2px)',
        }} />
      )}

      {/* Sidebar */}
      <aside style={{
        position: 'fixed', top: 0, left: 0,
        width: railWidth, height: '100vh',
        background: '#fff', borderRight: '1px solid #e2e8f0',
        display: 'flex', flexDirection: 'column',
        zIndex: 1000, transition: 'transform 0.3s ease, width 0.3s ease',
        transform: (isMobile && !sidebarOpen) ? 'translateX(-100%)' : 'translateX(0)',
        overflowY: 'auto', overflowX: 'hidden', scrollbarWidth: 'none', msOverflowStyle: 'none',
        boxShadow: collapsedRail ? '2px 0 8px rgba(22,163,74,.05)' : '2px 0 12px rgba(22,163,74,.07)',
      }}>
        {/* Logo */}
        <div
          onClick={() => collapsedRail && handleNavClick('/super-admin')}
          title={collapsedRail ? (platform.brandName || 'WholesalePro') : undefined}
          style={{
            padding: collapsedRail ? '22px 0' : '22px 20px 18px',
            borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '12px',
            justifyContent: collapsedRail ? 'center' : 'flex-start',
            cursor: collapsedRail ? 'pointer' : 'default',
          }}>
          <div style={{
            width: '38px', height: '38px', borderRadius: '11px', flexShrink: 0,
            background: platform.logoSrc ? 'transparent' : 'linear-gradient(135deg,#16a34a,#6366f1)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '16px', fontWeight: 900,
            boxShadow: platform.logoSrc ? 'none' : '0 4px 12px rgba(22,163,74,.3)',
            border: platform.logoSrc ? '1px solid #e2e8f0' : 'none', overflow: 'hidden',
          }}>
            {platform.logoSrc
              ? <img src={platform.logoSrc} alt="logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <i className="fa-solid fa-shield-halved" />}
          </div>
          {!collapsedRail && (
            <div>
              <div style={{ color: '#1e293b', fontWeight: 800, fontSize: '14px', lineHeight: 1.1 }}>{platform.brandName || 'WholesalePro'}</div>
              <div style={{ color: '#16a34a', fontSize: '10px', fontWeight: 700, letterSpacing: '1.5px', marginTop: '2px' }}>SUPER ADMIN</div>
            </div>
          )}
        </div>

        {/* Nav */}
        <nav style={{ flex: 1, padding: collapsedRail ? '14px 8px' : '16px 12px' }}>
          {!collapsedRail && (
            <div style={{ fontSize: '9.5px', color: '#94a3b8', fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase', padding: '0 8px 10px' }}>Navigation</div>
          )}
          {navItems.map(item => {
            const isActive = location.pathname === item.path
            return (
              <div key={item.path} onClick={() => handleNavClick(item.path)}
                title={collapsedRail ? item.label : undefined}
                style={{
                  padding: collapsedRail ? '11px 0' : '11px 14px', borderRadius: '10px',
                  display: 'flex', alignItems: 'center', gap: collapsedRail ? 0 : '11px',
                  justifyContent: collapsedRail ? 'center' : 'flex-start',
                  cursor: 'pointer', transition: 'all 0.18s', marginBottom: '3px',
                  background: isActive ? '#dcfce7' : 'transparent',
                  color: isActive ? '#16a34a' : '#64748b',
                  fontWeight: isActive ? 700 : 500, fontSize: '13.5px',
                  boxShadow: isActive ? 'inset 3px 0 0 #16a34a' : 'none',
                }}
                onMouseEnter={e => { if (!isActive) { e.currentTarget.style.background = '#f0fdf4'; e.currentTarget.style.color = '#16a34a' } }}
                onMouseLeave={e => { if (!isActive) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#64748b' } }}
              >
                <i className={`fa-solid fa-${item.icon}`} style={{ width: '18px', fontSize: '14px', textAlign: 'center' }} />
                {!collapsedRail && <span>{item.label}</span>}
              </div>
            )
          })}
        </nav>

        {/* Footer */}
        <div style={{ padding: collapsedRail ? '12px 8px' : '14px 12px', borderTop: '1px solid #e2e8f0' }}>
          <div onClick={() => navigate('/dashboard')}
            title={collapsedRail ? 'Back to Dashboard' : undefined}
            style={{
              padding: collapsedRail ? '10px 0' : '10px 14px', borderRadius: '9px', color: '#64748b', fontSize: '13px', fontWeight: 600,
              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: collapsedRail ? 0 : '9px',
              justifyContent: collapsedRail ? 'center' : 'flex-start',
              marginBottom: '6px', transition: 'all .18s',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = '#f1f5f9'; e.currentTarget.style.color = '#1e293b' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#64748b' }}
          >
            <i className="fa-solid fa-arrow-left" style={{ fontSize: '12px', width: collapsedRail ? 'auto' : undefined }} />
            {!collapsedRail && 'Back to Dashboard'}
          </div>
          <button onClick={onLogout}
            title={collapsedRail ? 'Sign Out' : undefined}
            style={{
              width: '100%', padding: '10px', borderRadius: '9px', background: '#fee2e2', color: '#dc2626', border: 'none',
              fontWeight: 700, cursor: 'pointer', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: collapsedRail ? 0 : '7px',
            }}>
            <i className="fa-solid fa-right-from-bracket" />
            {!collapsedRail && 'Sign Out'}
          </button>
        </div>
      </aside>

      {/* Topbar — fixed at top */}
      <header style={{
        position: 'fixed', top: 0, right: 0,
        left: isMobile ? 0 : railWidth,
        transition: 'left 0.3s ease',
        padding: '14px 24px', background: '#fff',
        borderBottom: '1px solid #e2e8f0',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        zIndex: 90, boxShadow: '0 1px 4px rgba(0,0,0,.06)',
        height: '60px', boxSizing: 'border-box',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <button onClick={() => setSidebarOpen(!sidebarOpen)}
            style={{ background: '#f1f5f9', border: 'none', color: '#64748b', cursor: 'pointer', width: '34px', height: '34px', borderRadius: '8px', fontSize: '15px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <i className="fa-solid fa-bars" />
          </button>
          <div>
            <h2 style={{ color: '#1e293b', fontSize: '17px', fontWeight: 800, lineHeight: 1 }}>{activeLabel}</h2>
            <div style={{ color: '#94a3b8', fontSize: '11px', marginTop: '2px' }}>{platform.brandName || 'WholesalePro'} Super Admin Panel</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 14px', background: '#f0fdf4', borderRadius: '99px', border: '1px solid #bbf7d0' }}>
          <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'linear-gradient(135deg,#16a34a,#6366f1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '11px', fontWeight: 800 }}>
            <i className="fa-solid fa-user-shield" />
          </div>
          <div style={{ color: '#1e293b', fontSize: '13px', fontWeight: 700 }}>Super Admin</div>
        </div>
      </header>

      {/* Main content */}
      <main style={{
        marginLeft: isMobile ? 0 : railWidth,
        marginTop: '60px',
        transition: 'margin-left 0.3s ease',
        padding: isMobile ? '12px 10px' : '24px',
        minHeight: 'calc(100vh - 60px)',
        background: '#f0f6ff',
      }}>
        <Outlet />
      </main>
    </div>
  )
}
