// Lets Super Admin restrict which Admin-panel pages a given shop account can
// access. Stored in localStorage keyed by account id since there's no
// dedicated backend field for this yet.

import { useEffect, useState } from 'react'

const KEY_PREFIX = 'locked_pages_for_'

export const LOCKABLE_PAGES = [
  { key: 'dashboard', label: 'Dashboard',           path: '/dashboard',         icon: 'gauge-high' },
  { key: 'products',  label: 'Product Management',  path: '/products',         icon: 'box-open' },
  { key: 'pos',        label: 'Point of Sale',       path: '/pos',              icon: 'cash-register' },
  { key: 'orders',     label: 'Order Management',    path: '/orders',           icon: 'cart-shopping' },
  { key: 'returns',    label: 'Order Returns',       path: '/products/returns', icon: 'rotate-left' },
  { key: 'loss',       label: 'Loss Management',     path: '/products/loss',    icon: 'triangle-exclamation' },
  { key: 'shops',      label: 'Shops Management',    path: '/shops',            icon: 'store' },
  { key: 'suppliers',  label: 'Supplier / Purchases', path: '/suppliers',       icon: 'truck-field' },
  { key: 'udhar',      label: 'Udhar Management',    path: '/udhar',            icon: 'hand-holding-dollar' },
  { key: 'salesman',   label: 'Salesman Management', path: '/salesman',         icon: 'user-tie' },
  { key: 'invoices',   label: 'Invoice System',      path: '/invoices',         icon: 'file-invoice' },
  { key: 'expenses',   label: 'Expenses',            path: '/expenses',         icon: 'receipt' },
  { key: 'reports',    label: 'Reports',             path: '/reports',         icon: 'chart-bar' },
  { key: 'settings',   label: 'System Settings',     path: '/settings',        icon: 'gear' },
]

export function loadLockedPages(accountId) {
  if (!accountId) return []
  try {
    const raw = localStorage.getItem(KEY_PREFIX + accountId)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function saveLockedPages(accountId, keys) {
  if (!accountId) return
  localStorage.setItem(KEY_PREFIX + accountId, JSON.stringify(keys || []))
  window.dispatchEvent(new CustomEvent('locked-pages-changed', { detail: { accountId, keys } }))
}

export function isPathLocked(accountId, pathname) {
  const locked = loadLockedPages(accountId)
  if (!locked.length) return false
  const page = LOCKABLE_PAGES.find(p => pathname === p.path || pathname.startsWith(p.path + '/'))
  return page ? locked.includes(page.key) : false
}

// React hook version that stays in sync when the Super Admin changes
// restrictions live (same tab or another tab/window).
export function useLockedPages(accountId) {
  const [lockedKeys, setLockedKeys] = useState(() => loadLockedPages(accountId))

  useEffect(() => {
    setLockedKeys(loadLockedPages(accountId))
    const handler = e => { if (e.detail?.accountId === accountId) setLockedKeys(e.detail.keys || []) }
    const storageHandler = () => setLockedKeys(loadLockedPages(accountId))
    window.addEventListener('locked-pages-changed', handler)
    window.addEventListener('storage', storageHandler)
    return () => {
      window.removeEventListener('locked-pages-changed', handler)
      window.removeEventListener('storage', storageHandler)
    }
  }, [accountId])

  return lockedKeys
}
