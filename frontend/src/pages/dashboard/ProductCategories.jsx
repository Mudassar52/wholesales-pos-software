import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast as toastify } from 'react-toastify'
import { confirmToast } from '../../utils/confirmToast'
import { getCustomCategories, addCustomCategory, deleteCustomCategory } from '../../utils/categories'

const ACCENT2 = '#6366f1'
const CARD_SHADOW = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)'

function FLabel({ icon, children }) {
  return (
    <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'flex', alignItems: 'center', gap: '5px' }}>
      <i className={`fa-solid fa-${icon}`} style={{ fontSize: '10px' }} />{children}
    </div>
  )
}

function SCard({ iconBg, iconColor, icon, title, sub, children }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px 24px', boxShadow: CARD_SHADOW }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px', paddingBottom: '14px', borderBottom: '1px solid #e2e8f0' }}>
        <div style={{ width: '38px', height: '38px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', flexShrink: 0, background: iconBg, color: iconColor }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px' }}>{title}</div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>{sub}</div>
        </div>
      </div>
      {children}
    </div>
  )
}

/* ══════════════════════════════════════
   PRODUCT CATEGORIES — create your own product categories
   (moved here from System Settings → now lives under Product Management)
══════════════════════════════════════ */
export default function ProductCategories() {
  const navigate = useNavigate()
  const [customCats, setCustomCats] = useState(getCustomCategories())
  const [newCat,     setNewCat]     = useState('')
  const [focused,    setFocused]    = useState(false)
  const [err,        setErr]        = useState('')

  function refresh() { setCustomCats(getCustomCategories()) }

  function handleAdd() {
    const res = addCustomCategory(newCat)
    if (!res.ok) { setErr(res.error); return }
    setErr('')
    setNewCat('')
    refresh()
    toastify.success('Category add ho gayi.')
  }

  async function handleDelete(cat) {
    const ok = await confirmToast(`"${cat}" category delete karna chahte hain?`)
    if (!ok) return
    deleteCustomCategory(cat)
    refresh()
    toastify.success('Category delete ho gayi.')
  }

  return (
    <div>
      {/* Page Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <button onClick={() => navigate('/products')} style={{
          width: '38px', height: '38px', borderRadius: '10px', border: '1px solid #e2e8f0',
          background: '#fff', color: '#64748b', cursor: 'pointer', flexShrink: 0,
        }}>
          <i className="fa-solid fa-arrow-left" />
        </button>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '22px', display: 'flex', alignItems: 'center', gap: '10px', color: '#1e293b' }}>
            <i className="fa-solid fa-tags" style={{ color: ACCENT2 }} />
            Product Categories
          </div>
          <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Manage your own custom product categories</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <SCard iconBg="#ede9fe" iconColor="#6366f1" icon="tags" title="Product Categories" sub="Apni khud ki product categories banayein — yeh Product Management mein dropdown ke saath saath sab jagah nazar aayengi">
          <div style={{ display: 'flex', gap: '10px', marginBottom: err ? '6px' : '18px', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '220px' }}>
              <input
                type="text"
                value={newCat}
                placeholder="e.g. Imported Items"
                onChange={e => { setNewCat(e.target.value); setErr('') }}
                onKeyDown={e => { if (e.key === 'Enter') handleAdd() }}
                style={{
                  width: '100%', padding: '10px 13px',
                  border: `1.5px solid ${focused ? ACCENT2 : '#e2e8f0'}`,
                  borderRadius: '9px',
                  fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px',
                  color: '#1e293b', background: focused ? '#fff' : '#f5f7fa',
                  outline: 'none', transition: 'all .2s',
                  boxShadow: focused ? '0 0 0 3px rgba(99,102,241,.1)' : 'none',
                }}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
              />
            </div>
            <button onClick={handleAdd} style={{
              display: 'inline-flex', alignItems: 'center', gap: '7px',
              background: ACCENT2, color: '#fff', border: 'none',
              padding: '10px 20px', borderRadius: '9px',
              fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700,
              cursor: 'pointer', transition: 'all .2s', whiteSpace: 'nowrap',
            }}
              onMouseEnter={e => e.currentTarget.style.background = '#4f46e5'}
              onMouseLeave={e => e.currentTarget.style.background = ACCENT2}
            >
              <i className="fa-solid fa-plus" /> Add Category
            </button>
          </div>
          {err && <div style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 600, marginBottom: '18px' }}><i className="fa-solid fa-circle-exclamation" style={{ marginRight: '5px' }} />{err}</div>}

          <FLabel icon="star">Your Custom Categories ({customCats.length})</FLabel>
          {customCats.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '26px 10px', color: '#94a3b8', background: '#f8fafc', borderRadius: '10px', fontSize: '13px', marginBottom: '20px' }}>
              <i className="fa-solid fa-tags" style={{ fontSize: '26px', marginBottom: '8px', display: 'block', opacity: .4 }} />
              Abhi koi custom category nahi banayi. Upar se ek add karein.
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '20px' }}>
              {customCats.map(cat => (
                <span key={cat} style={{
                  display: 'inline-flex', alignItems: 'center', gap: '8px',
                  padding: '7px 8px 7px 13px', borderRadius: '999px',
                  background: '#ede9fe', color: '#6d28d9',
                  fontSize: '12.5px', fontWeight: 700,
                }}>
                  {cat}
                  <button onClick={() => handleDelete(cat)} title="Delete" style={{
                    width: '20px', height: '20px', borderRadius: '50%', border: 'none',
                    background: 'rgba(109,40,217,.12)', color: '#6d28d9', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px',
                  }}
                    onMouseEnter={e => { e.currentTarget.style.background = '#dc2626'; e.currentTarget.style.color = '#fff' }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'rgba(109,40,217,.12)'; e.currentTarget.style.color = '#6d28d9' }}
                  >
                    <i className="fa-solid fa-xmark" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </SCard>
      </div>
    </div>
  )
}
