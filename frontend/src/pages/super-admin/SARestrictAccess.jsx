import { useState, useEffect } from 'react'
import { toast } from 'react-toastify'
import Pagination from '../../components/ui/Pagination'
import { LOCKABLE_PAGES, loadLockedPages, saveLockedPages } from '../../utils/accountPermissions'
import { useGetAdminsQuery } from '../../store/slices/superAdminApiSlice'

const PAGE_SIZE = 8

const STATUS_STYLE = {
  Active: { bg: '#dcfce7', color: '#16a34a', icon: 'circle-check' },
  Locked: { bg: '#fee2e2', color: '#dc2626', icon: 'lock' },
  Demo:   { bg: '#fef9c3', color: '#b45309', icon: 'hourglass-half' },
}

const inpStyle = {
  width: '100%', padding: '10px 13px',
  border: '1.5px solid #e2e8f0', borderRadius: '9px',
  fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px',
  color: '#1e293b', background: '#f8fafc', outline: 'none',
}

function Modal({ isOpen, onClose, children }) {
  if (!isOpen) return null
  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000, padding: '20px', overflowY: 'auto' }}>
      <div style={{ background: '#fff', borderRadius: '18px', padding: '28px', width: '100%', maxWidth: '520px', boxShadow: '0 24px 60px rgba(0,0,0,.18)', margin: 'auto' }}>
        {children}
      </div>
    </div>
  )
}

export default function SARestrictAccess() {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(1)

  const [selected, setSelected] = useState(null)   // account object currently being edited
  const [lockedPages, setLockedPages] = useState([])
  const [saving, setSaving] = useState(false)
  // Bumped after every save so each account card's "N pages locked" badge re-reads localStorage.
  const [refreshTick, setRefreshTick] = useState(0)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 350)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => { setPage(1) }, [debouncedSearch])

  const { data: adminsResp, isLoading, isError, refetch } = useGetAdminsQuery({
    page, limit: PAGE_SIZE, search: debouncedSearch,
  })
  const accounts = Array.isArray(adminsResp?.data) ? adminsResp.data : []
  const total = adminsResp?.total ?? 0
  const totalPages = adminsResp?.totalPages ?? 1

  function openAccount(acc) {
    setSelected(acc)
    setLockedPages(loadLockedPages(acc._id || acc.id))
  }
  function closePanel() {
    setSelected(null)
    setLockedPages([])
  }
  function toggle(key) {
    setLockedPages(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])
  }
  function handleSave() {
    if (!selected) return
    setSaving(true)
    try {
      saveLockedPages(selected._id || selected.id, lockedPages)
      toast.success(`${selected.name} ke liye access update ho gaya.`)
      setRefreshTick(t => t + 1)
      closePanel()
    } finally {
      setSaving(false)
    }
  }

  if (isLoading) return (
    <div style={{ textAlign: 'center', padding: '80px 20px', color: '#64748b' }}>
      <i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: '36px', color: '#16a34a', marginBottom: '14px', display: 'block' }} />
      <div style={{ fontWeight: 600 }}>Loading accounts...</div>
    </div>
  )

  if (isError) return (
    <div style={{ textAlign: 'center', padding: '80px 20px', color: '#dc2626' }}>
      <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '36px', marginBottom: '14px', display: 'block' }} />
      <div style={{ fontWeight: 600, marginBottom: '12px' }}>Could not load accounts from server.</div>
      <button onClick={refetch} style={{ padding: '8px 20px', borderRadius: '8px', background: '#16a34a', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 700 }}>Retry</button>
    </div>
  )

  return (
    <div>
      {/* Header */}
      <div style={{ marginBottom: '22px' }}>
        <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '9px' }}>
          <i className="fa-solid fa-lock" style={{ color: '#dc2626' }} /> Restrict Access
        </h2>
        <p style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>
          Koi bhi shop account select karein aur decide karein ke unke admin panel mein kaunse pages accessible nahi honge
        </p>
      </div>

      {/* Search */}
      <div style={{ position: 'relative', marginBottom: '18px' }}>
        <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '13px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
        <input type="text" placeholder="Search by shop name or email..." value={search} onChange={e => setSearch(e.target.value)}
          style={{ ...inpStyle, paddingLeft: '38px', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.07)' }}
          onFocus={e => { e.target.style.borderColor = '#16a34a'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)' }}
          onBlur={e => { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = '0 1px 3px rgba(0,0,0,.07)' }}
        />
      </div>

      <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '12px' }}>
        <strong style={{ color: '#1e293b' }}>{total}</strong> account{total !== 1 ? 's' : ''} mil{total !== 1 ? 'e' : 'a'}
      </div>

      {/* Accounts grid */}
      {accounts.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px solid #e2e8f0' }}>
          <i className="fa-solid fa-users-slash" style={{ fontSize: '40px', marginBottom: '14px', display: 'block', opacity: .3 }} />
          <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '4px', color: '#64748b' }}>No accounts found</div>
          <div style={{ fontSize: '13px' }}>Try changing the search</div>
        </div>
      ) : (
        <div className="sa-restrict-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: '14px' }}>
          {accounts.map(acc => {
            const id = acc._id || acc.id
            const ss = STATUS_STYLE[acc.status] || STATUS_STYLE.Active
            const lockedCount = loadLockedPages(id).length // eslint-disable-line react-hooks/exhaustive-deps
            return (
              <div key={id} style={{
                background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', overflow: 'hidden',
                boxShadow: '0 1px 3px rgba(0,0,0,.05)', transition: 'all .2s',
              }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = '#fca5a5'; e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,.08)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.05)' }}
              >
                <div style={{ padding: '16px' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '12px' }}>
                    <div style={{ width: '40px', height: '40px', borderRadius: '11px', background: 'linear-gradient(135deg,#16a34a,#6366f1)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '15px', flexShrink: 0, fontWeight: 800 }}>
                      <i className="fa-solid fa-store" />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '14.5px', color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{acc.name}</div>
                      <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{acc.email}</div>
                    </div>
                    <span style={{ padding: '3px 9px', borderRadius: '20px', fontSize: '10.5px', fontWeight: 700, background: ss.bg, color: ss.color, whiteSpace: 'nowrap', flexShrink: 0 }}>
                      <i className={`fa-solid fa-${ss.icon}`} style={{ marginRight: '4px' }} />{acc.status}
                    </span>
                  </div>

                  <div style={{ marginBottom: '14px' }}>
                    {lockedCount > 0 ? (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, background: '#fee2e2', color: '#dc2626' }}>
                        <i className="fa-solid fa-lock" /> {lockedCount} page{lockedCount !== 1 ? 's' : ''} locked
                      </div>
                    ) : (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, background: '#dcfce7', color: '#16a34a' }}>
                        <i className="fa-solid fa-lock-open" /> Full access
                      </div>
                    )}
                  </div>

                  <button onClick={() => openAccount(acc)} style={{
                    width: '100%', padding: '9px', borderRadius: '9px', border: 'none',
                    background: '#fee2e2', color: '#dc2626', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer',
                  }}>
                    <i className="fa-solid fa-sliders" style={{ marginRight: '6px' }} />Manage Access
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Pagination page={page} totalPages={totalPages} total={total} pageSize={PAGE_SIZE} onPageChange={setPage} />

      {/* Manage Access modal */}
      <Modal isOpen={!!selected} onClose={closePanel}>
        {selected && <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <div style={{ fontWeight: 800, fontSize: '18px', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <i className="fa-solid fa-lock" style={{ color: '#dc2626' }} /> Manage Access
            </div>
            <button onClick={closePanel} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px' }}>
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
          <div style={{ fontSize: '13px', color: '#64748b', marginBottom: '18px' }}>
            <strong style={{ color: '#1e293b' }}>{selected.name}</strong> · {selected.email}
          </div>

          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '6px' }}>Restrict Access</div>
          <div style={{ fontSize: '11.5px', color: '#94a3b8', marginBottom: '8px', marginTop: '-2px' }}>
            Tick any admin panel page you want to lock for this account. Locked pages won't be accessible to this shop.
          </div>
          <div style={{
            border: '1.5px solid #e2e8f0', borderRadius: '10px', padding: '10px',
            display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px',
            maxHeight: '260px', overflowY: 'auto', background: '#f8fafc', marginBottom: '10px',
          }}>
            {LOCKABLE_PAGES.map(p => {
              const checked = lockedPages.includes(p.key)
              return (
                <label key={p.key} onClick={() => toggle(p.key)} style={{
                  display: 'flex', alignItems: 'center', gap: '7px', padding: '6px 8px',
                  borderRadius: '7px', cursor: 'pointer', fontSize: '12.5px',
                  color: checked ? '#dc2626' : '#475569', fontWeight: checked ? 700 : 500,
                  background: checked ? '#fee2e2' : 'transparent', transition: 'all .15s',
                }}>
                  <input type="checkbox" checked={checked} readOnly style={{ accentColor: '#dc2626', cursor: 'pointer' }} />
                  <i className={`fa-solid fa-${p.icon}`} style={{ fontSize: '10px', width: '12px' }} />
                  {p.label}
                </label>
              )
            })}
          </div>
          {lockedPages.length > 0 && (
            <div style={{ fontSize: '11.5px', color: '#dc2626', fontWeight: 600, marginBottom: '18px' }}>
              <i className="fa-solid fa-lock" style={{ marginRight: '5px' }} />{lockedPages.length} page{lockedPages.length !== 1 ? 's' : ''} will be locked
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', marginTop: lockedPages.length > 0 ? 0 : '4px' }}>
            <button onClick={closePanel}
              style={{ flex: 1, padding: '11px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontSize: '13px' }}>
              Cancel
            </button>
            <button onClick={handleSave} disabled={saving}
              style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: saving ? '#94a3b8' : '#dc2626', color: '#fff', fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', fontSize: '13px' }}
              onMouseEnter={e => { if (!saving) e.currentTarget.style.background = '#b91c1c' }}
              onMouseLeave={e => { if (!saving) e.currentTarget.style.background = '#dc2626' }}
            >
              <i className="fa-solid fa-check" style={{ marginRight: '6px' }} />{saving ? 'Saving...' : 'Save Access'}
            </button>
          </div>
        </>}
      </Modal>

      <style>{`@media(max-width:600px){.sa-restrict-grid{grid-template-columns:1fr !important;}}`}</style>
    </div>
  )
}
