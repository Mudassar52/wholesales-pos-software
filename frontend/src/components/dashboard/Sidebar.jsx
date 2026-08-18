import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { LOCKABLE_PAGES, loadLockedPages } from '../../utils/accountPermissions'

export default function Sidebar({ isOpen, activeNav, onNavClick, onLogout, user, settings, isMobile }) {
  const navigate = useNavigate()
  const collapsedRail = !isOpen && !isMobile
  const [expanded, setExpanded] = useState({})
  const accountId = user?._id || user?.id || user?.shopId
  const [lockedKeys, setLockedKeys] = useState(() => loadLockedPages(accountId))

  useEffect(() => {
    setLockedKeys(loadLockedPages(accountId))
    const handler = e => { if (e.detail?.accountId === accountId) setLockedKeys(e.detail.keys || []) }
    window.addEventListener('locked-pages-changed', handler)
    return () => window.removeEventListener('locked-pages-changed', handler)
  }, [accountId])

  const isLocked = path => {
    const page = LOCKABLE_PAGES.find(p => p.path === path)
    return page ? lockedKeys.includes(page.key) : false
  }

  // Whenever the active page changes, drop any manual toggle override so the
  // dropdown re-derives its open/closed state from the new page — this is
  // what makes it auto-collapse instead of staying open on unrelated pages.
  useEffect(() => {
    setExpanded({})
  }, [activeNav])

  // Get plan/fee info from user object
  const plan = user?.plan || 'Basic'              // subscription tier (Basic/Premium/Enterprise)
  const feeStatus = user?.feeStatus || ''         // payment state (Paid/Unpaid/Overdue)
  const expiryDate = user?.expiryDate || ''
  const planLabel = feeStatus ? `${plan} · ${feeStatus}` : plan
  const planBadgeColor = feeStatus === 'Paid'
    ? { bg: '#dcfce7', color: '#16a34a', icon: 'circle-check' }
    : (feeStatus === 'Unpaid' || feeStatus === 'Overdue')
      ? { bg: '#fee2e2', color: '#dc2626', icon: 'triangle-exclamation' }
      : { bg: '#dcfce7', color: '#15803d', icon: 'circle-info' }

  const daysLeft = (() => {
    if (!expiryDate) return null
    const diff = new Date(expiryDate) - new Date()
    return Math.ceil(diff / (1000 * 60 * 60 * 24))
  })()

  const navItems = [
    {
      group: 'Main',
      items: [
        { icon: 'gauge-high',           label: 'Dashboard',           path: '/dashboard' },
        {
          icon: 'box-open', label: 'Product Management', path: '/products',
          children: [
            { icon: 'tags',         label: 'Product Categories', path: '/products/categories' },
            { icon: 'rotate-left',  label: 'Order Returns',      path: '/products/returns' },
            { icon: 'triangle-exclamation', label: 'Loss Management', path: '/products/loss' },
          ],
        },
        { icon: 'cash-register',        label: 'Point of Sale',       path: '/pos' },
        { icon: 'cart-shopping',        label: 'Order Management',    path: '/orders' },
        { icon: 'store',                label: 'Shops Management',    path: '/shops' },
        { icon: 'hand-holding-dollar',  label: 'Udhar Management',    path: '/udhar' },
        { icon: 'user-tie',             label: 'Order Taker Management', path: '/salesman' },
      ],
    },
    {
      group: 'Procurement',
      items: [
        { icon: 'truck-field',       label: 'Supplier / Purchases', path: '/suppliers' },
      ],
    },
    {
      group: 'Finance',
      items: [
        { icon: 'file-invoice',      label: 'Invoice System',  path: '/invoices' },
        { icon: 'receipt',           label: 'Expenses',        path: '/expenses' },
        { icon: 'chart-bar',         label: 'Reports',         path: '/reports' },
      ],
    },
    {
      group: 'System',
      items: [
        { icon: 'gear',              label: 'System Settings',  path: '/settings' },
      ],
    },
  ]

  return (
    <aside style={{
      position: 'fixed', top: 0, left: 0,
      width: collapsedRail ? '64px' : '260px', height: '100vh',
      background: '#ffffff',
      borderRight: '1px solid #e2e8f0',
      display: 'flex', flexDirection: 'column',
      zIndex: 1000,
      transition: 'transform 0.3s ease, width 0.3s ease',
      overflowY: 'auto', overflowX: 'hidden', scrollbarWidth: 'none', msOverflowStyle: 'none',
      boxShadow: collapsedRail ? '2px 0 8px rgba(0,0,0,0.04)' : '2px 0 12px rgba(0,0,0,0.05)',
      transform: (isOpen || collapsedRail) ? 'translateX(0)' : 'translateX(-100%)',
    }}>
      {/* Logo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: collapsedRail ? '22px 0' : '22px 20px', justifyContent: collapsedRail ? 'center' : 'flex-start', borderBottom: '1px solid #e2e8f0', cursor: 'pointer' }}
        onClick={() => onNavClick('Dashboard', '/dashboard')}
        title={collapsedRail ? (settings?.brandName || 'WholesalePro') : undefined}
      >
        <div style={{
          width: '38px', height: '38px',
          background: settings?.logoSrc ? 'transparent' : 'linear-gradient(135deg, #16a34a, #6366f1)',
          borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '17px', color: '#fff', fontWeight: 800,
          fontFamily: "'Plus Jakarta Sans', sans-serif", flexShrink: 0,
          boxShadow: settings?.logoSrc ? 'none' : '0 4px 10px rgba(22,163,74,0.35)',
          overflow: 'hidden',
          border: settings?.logoSrc ? '1px solid #e2e8f0' : 'none',
        }}>
          {settings?.logoSrc ? (
            <img src={settings.logoSrc} alt="logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            (settings?.brandName || 'WholesalePro').charAt(0).toUpperCase()
          )}
        </div>
        {!collapsedRail && (
          <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontWeight: 800, fontSize: '15px', color: '#1e293b', lineHeight: 1.1 }}>
            {settings?.brandName || 'WholesalePro'}
            <span style={{ display: 'block', color: '#16a34a', fontSize: '10px', fontWeight: 600, letterSpacing: '2px', marginTop: '1px' }}>MANAGEMENT</span>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav style={{ padding: collapsedRail ? '14px 8px' : '14px 12px', flex: 1 }}>
        {navItems.map(({ group, items }) => (
          <div key={group}>
            {!collapsedRail && (
              <div style={{ fontSize: '9.5px', letterSpacing: '1.8px', color: '#94a3b8', fontWeight: 700, padding: '10px 8px 4px', textTransform: 'uppercase' }}>
                {group}
              </div>
            )}
            {items.map(({ icon, label, path, children }) => {
              const isActive = activeNav === label
              const isChildActive = children?.some(c => c.label === activeNav)
              const isExpanded = expanded[label] !== undefined ? expanded[label] : (isActive || isChildActive)
              const locked = isLocked(path)
              return (
                <div key={label}>
                  <a href="#"
                    onClick={e => {
                      e.preventDefault()
                      if (locked) return
                      if (children && !collapsedRail) {
                        setExpanded(p => ({ ...p, [label]: !isExpanded }))
                      }
                      onNavClick(label, path)
                    }}
                    title={collapsedRail ? label : (locked ? `${label} — access locked by Super Admin` : undefined)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: collapsedRail ? 0 : '11px',
                      justifyContent: collapsedRail ? 'center' : 'flex-start',
                      padding: collapsedRail ? '11px 0' : '9px 12px', borderRadius: '9px',
                      color: locked ? '#cbd5e1' : ((isActive || isChildActive) ? '#16a34a' : '#64748b'),
                      cursor: locked ? 'not-allowed' : 'pointer', transition: 'all 0.18s', fontSize: '13px',
                      marginBottom: '2px', textDecoration: 'none', fontWeight: (isActive || isChildActive) ? 600 : 500,
                      background: locked ? 'transparent' : ((isActive || isChildActive) ? 'linear-gradient(135deg,#dcfce7,#ede9fe)' : 'transparent'),
                      boxShadow: (!locked && (isActive || isChildActive)) ? 'inset 3px 0 0 #16a34a' : 'none',
                      opacity: locked ? .6 : 1,
                    }}
                    onMouseEnter={e => { if (!locked && !isActive && !isChildActive) { e.currentTarget.style.background = '#f0fdf4'; e.currentTarget.style.color = '#16a34a' } }}
                    onMouseLeave={e => { if (!locked && !isActive && !isChildActive) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#64748b' } }}
                  >
                    <i className={`fa-solid fa-${icon}`} style={{ width: '17px', textAlign: 'center', fontSize: '13px' }} />
                    {!collapsedRail && <span style={{ flex: 1 }}>{label}</span>}
                    {!collapsedRail && locked && (
                      <i className="fa-solid fa-lock" style={{ fontSize: '10px', opacity: .8 }} />
                    )}
                    {!collapsedRail && !locked && children && (
                      <i className={`fa-solid fa-chevron-${isExpanded ? 'up' : 'down'}`} style={{ fontSize: '10px', opacity: .6 }} />
                    )}
                  </a>

                  {/* Dropdown sub-items */}
                  {children && !collapsedRail && isExpanded && (
                    <div style={{ marginLeft: '14px', paddingLeft: '13px', borderLeft: '2px solid #e2e8f0', marginBottom: '4px' }}>
                      {children.map(child => {
                        const isChildActiveItem = activeNav === child.label
                        const childLocked = isLocked(child.path)
                        return (
                          <a key={child.label} href="#"
                            onClick={e => { e.preventDefault(); if (childLocked) return; onNavClick(child.label, child.path) }}
                            title={childLocked ? `${child.label} — access locked by Super Admin` : undefined}
                            style={{
                              display: 'flex', alignItems: 'center', gap: '9px',
                              padding: '8px 10px', borderRadius: '8px',
                              color: childLocked ? '#cbd5e1' : (isChildActiveItem ? '#16a34a' : '#64748b'),
                              cursor: childLocked ? 'not-allowed' : 'pointer', transition: 'all 0.18s', fontSize: '12.5px',
                              marginBottom: '2px', textDecoration: 'none', fontWeight: isChildActiveItem ? 600 : 500,
                              background: childLocked ? 'transparent' : (isChildActiveItem ? '#f0fdf4' : 'transparent'),
                              opacity: childLocked ? .6 : 1,
                            }}
                            onMouseEnter={e => { if (!childLocked && !isChildActiveItem) { e.currentTarget.style.background = '#f0fdf4'; e.currentTarget.style.color = '#16a34a' } }}
                            onMouseLeave={e => { if (!childLocked && !isChildActiveItem) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#64748b' } }}
                          >
                            <i className={`fa-solid fa-${child.icon}`} style={{ width: '14px', textAlign: 'center', fontSize: '11.5px' }} />
                            {child.label}
                            {childLocked && <i className="fa-solid fa-lock" style={{ fontSize: '9px', marginLeft: 'auto', opacity: .8 }} />}
                          </a>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </nav>

      {!collapsedRail && (
      <>
      {/* User Status - Generic for Shop Managers */}
      <div style={{ padding: '12px', borderTop: '1px solid #e2e8f0', background: '#f8fafc' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '12px', fontWeight: 700 }}>
             {user?.name?.charAt(0) || 'U'}
          </div>
          <div style={{ minWidth: 0 }}>
             <div style={{ fontSize: '12px', fontWeight: 700, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.name || 'User'}</div>
             <div style={{ fontSize: '10px', color: '#64748b' }}>Store Account</div>
          </div>
        </div>
      </div>

      {/* Plan Badge */}
      <div style={{ padding: '10px 12px', borderTop: '1px solid #e2e8f0' }}>
        <div style={{ background: planBadgeColor.bg, borderRadius: '10px', padding: '10px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginBottom: '4px' }}>
            <i className={`fa-solid fa-${planBadgeColor.icon}`} style={{ color: planBadgeColor.color, fontSize: '13px' }} />
            <span style={{ fontSize: '12px', fontWeight: 700, color: planBadgeColor.color }}>
              Plan: {planLabel}
            </span>
          </div>
          {expiryDate && (
            <div style={{ fontSize: '11px', color: '#64748b' }}>
              {daysLeft !== null && daysLeft > 0
                ? `Expires in ${daysLeft} day${daysLeft !== 1 ? 's' : ''}`
                : daysLeft !== null && daysLeft <= 0
                ? <span style={{ color: '#dc2626', fontWeight: 700 }}>Expired!</span>
                : `Expiry: ${expiryDate}`
              }
            </div>
          )}
        </div>
      </div>
      </>
      )}

      {/* Footer */}
      <div style={{ padding: collapsedRail ? '12px 8px' : '12px', borderTop: '1px solid #e2e8f0' }}>
        <a href="#" onClick={e => { e.preventDefault(); onLogout() }}
          title={collapsedRail ? 'Logout' : undefined}
          style={{
            display: 'flex', alignItems: 'center', gap: collapsedRail ? 0 : '11px',
            justifyContent: collapsedRail ? 'center' : 'flex-start',
            padding: collapsedRail ? '11px 0' : '9px 12px', borderRadius: '9px',
            color: '#ef4444', cursor: 'pointer', fontSize: '13px',
            textDecoration: 'none', fontWeight: 500,
          }}
        >
          <i className="fa-solid fa-right-from-bracket" style={{ width: '17px', textAlign: 'center' }} />
          {!collapsedRail && 'Logout'}
        </a>
      </div>
    </aside>
  )
}
