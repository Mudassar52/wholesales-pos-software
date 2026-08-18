import { useMemo, useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'react-toastify'
import { confirmToast } from '../../utils/confirmToast'
import { useGetProductsQuery, useUpdateProductMutation } from '../../store/slices/productsApiSlice'
import Pagination from '../../components/ui/Pagination'

const RETURNS_PAGE_SIZE = 15

const ACCENT2 = '#6366f1'
const HISTORY_KEY = 'wholesale_returns_history'

const inputStyle = {
  width: '100%', padding: '10px 13px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
  fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
  background: '#f5f7fa', outline: 'none', boxSizing: 'border-box',
}
const labelStyle = { fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'block' }

function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]') } catch { return [] }
}
function saveHistory(list) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)) } catch {}
}

/* ─── Stat Box ─── */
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

/* ─── Main: Order Returns Page ─── */
export default function OrderReturns() {
  const navigate = useNavigate()
  const { data: products = [] } = useGetProductsQuery({})
  const [updateProduct] = useUpdateProductMutation()

  // ── Add-return form state ──
  const [name, setName] = useState('')
  const [matched, setMatched] = useState(null) // the selected product object
  const [qty, setQty] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // ── History ──
  const [history, setHistory] = useState(loadHistory())
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  function handleNameChange(val) {
    setName(val)
    setMatched(null)
    setError('')
    if (val.trim().length === 0) { setSuggestions([]); setShowSuggestions(false); return }
    const q = val.trim().toLowerCase()
    const list = products.filter(p => (p.name || '').toLowerCase().includes(q)).slice(0, 8)
    setSuggestions(list)
    setShowSuggestions(true)
  }

  function selectProduct(p) {
    setMatched(p)
    setName(p.name)
    setShowSuggestions(false)
  }

  async function handleAddReturn() {
    if (!name.trim()) { setError('Product ka naam likhein.'); return }
    if (!matched) { setError('List se product select karein — bina select kiye stock update nahi ho sakta.'); return }
    const qtyNum = parseInt(qty)
    if (!qtyNum || qtyNum <= 0) { setError('Sahi quantity darj karein.'); return }

    setError('')
    setSaving(true)
    try {
      const newStock = (Number(matched.stock) || 0) + qtyNum
      await updateProduct({ id: matched.id, stock: newStock }).unwrap()

      const entry = {
        id: Date.now(),
        productName: matched.name,
        qty: qtyNum,
        date: new Date().toLocaleDateString('en-GB'),
        time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      }
      const nextHistory = [entry, ...history]
      setHistory(nextHistory)
      saveHistory(nextHistory)

      toast.success(`${qtyNum} × "${matched.name}" wapas stock mein add ho gaya.`)
      setName(''); setMatched(null); setQty(''); setSuggestions([]); setShowSuggestions(false)
    } catch (err) {
      console.error(err)
      toast.error('Stock update karte waqt error aaya.')
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteHistoryEntry(entry) {
    const ok = await confirmToast('Is return record ko list se hata dein? (Stock wapas nahi ghatega, sirf record hatega)')
    if (!ok) return
    const nextHistory = history.filter(h => h.id !== entry.id)
    setHistory(nextHistory)
    saveHistory(nextHistory)
  }

  const filteredHistory = useMemo(() => {
    const q = search.toLowerCase()
    if (!q) return history
    return history.filter(h => h.productName.toLowerCase().includes(q))
  }, [history, search])

  useEffect(() => { setPage(1) }, [search])
  const returnsTotalPages = Math.max(1, Math.ceil(filteredHistory.length / RETURNS_PAGE_SIZE))
  const pagedHistory = filteredHistory.slice((page - 1) * RETURNS_PAGE_SIZE, page * RETURNS_PAGE_SIZE)

  const totalEntries = history.length
  const totalQtyReturned = history.reduce((s, h) => s + (h.qty || 0), 0)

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
            <i className="fa-solid fa-rotate-left" style={{ color: ACCENT2 }} />
            Order Returns
          </div>
          <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>
            Jo product wapas aaye, uska naam aur quantity darj karein — seedha stock mein add ho jayega
          </div>
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '14px', marginBottom: '20px' }}>
        <StatBox icon="rotate-left" label="Total Returns"    value={totalEntries}       color="#16a34a" bg="#dcfce7" />
        <StatBox icon="boxes-stacked" label="Qty Returned"   value={totalQtyReturned}   color="#16a34a" bg="#dcfce7" />
      </div>

      {/* Add Return Form */}
      <div style={{ background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '20px 22px', marginBottom: '22px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15.5px', color: '#1e293b', marginBottom: '4px' }}>
          <i className="fa-solid fa-box-open" style={{ marginRight: '7px', color: ACCENT2 }} />Add Returned Product
        </div>
        <div style={{ fontSize: '12.5px', color: '#94a3b8', marginBottom: '16px' }}>
          Product select karein aur quantity likh kar stock mein wapas add karein
        </div>

        {error && (
          <div style={{ background: '#fee2e2', color: '#dc2626', padding: '9px 13px', borderRadius: '8px', fontSize: '12.5px', marginBottom: '14px', fontWeight: 600 }}>
            <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }} />{error}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: '12px', alignItems: 'end' }} className="return-form-grid">
          <div style={{ position: 'relative' }}>
            <label style={labelStyle}><i className="fa-solid fa-box" style={{ marginRight: '4px' }} />Product Name</label>
            <input
              style={inputStyle}
              type="text"
              placeholder="Search product..."
              value={name}
              onChange={e => handleNameChange(e.target.value)}
              onFocus={e => { e.target.style.borderColor = '#16a34a'; e.target.style.background = '#fff'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)'; if (name) handleNameChange(name) }}
              onBlur={e => { e.target.style.borderColor = '#e2e8f0'; e.target.style.background = '#f5f7fa'; e.target.style.boxShadow = 'none'; setTimeout(() => setShowSuggestions(false), 180) }}
            />
            {showSuggestions && suggestions.length > 0 && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100, background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '10px', boxShadow: '0 8px 24px rgba(0,0,0,.12)', marginTop: '4px', overflow: 'hidden', maxHeight: '260px', overflowY: 'auto' }}>
                {suggestions.map(p => (
                  <div key={p.id} onMouseDown={() => selectProduct(p)}
                    style={{ padding: '9px 13px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', borderBottom: '1px solid #f1f5f9' }}
                    onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                  >
                    <div>
                      <div style={{ fontWeight: 600, color: '#1e293b' }}>{p.name}</div>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>{p.cat || '—'} · Current Stock: {p.stock}</div>
                    </div>
                    <i className="fa-solid fa-circle-plus" style={{ color: '#16a34a' }} />
                  </div>
                ))}
              </div>
            )}
            {matched && (
              <div style={{ fontSize: '11.5px', color: '#16a34a', marginTop: '5px', fontWeight: 600 }}>
                <i className="fa-solid fa-circle-check" style={{ marginRight: '4px' }} />
                Selected — Current Stock: {matched.stock}
              </div>
            )}
          </div>

          <div>
            <label style={labelStyle}><i className="fa-solid fa-hashtag" style={{ marginRight: '4px' }} />Quantity</label>
            <input style={inputStyle} type="number" min="1" placeholder="e.g. 5" value={qty} onChange={e => setQty(e.target.value)} />
          </div>

          <button
            onClick={handleAddReturn}
            disabled={saving}
            style={{
              display: 'flex', alignItems: 'center', gap: '7px', whiteSpace: 'nowrap',
              padding: '10px 18px', borderRadius: '9px', border: 'none',
              background: saving ? '#94a3b8' : '#16a34a', color: '#fff',
              fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700,
              cursor: saving ? 'not-allowed' : 'pointer', height: '40px',
            }}
          >
            <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-plus'}`} />
            {saving ? 'Adding...' : 'Add to Stock'}
          </button>
        </div>
      </div>

      {/* History */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15.5px', color: '#1e293b' }}>
          <i className="fa-solid fa-clock-rotate-left" style={{ marginRight: '7px', color: ACCENT2 }} />Return History
        </div>
        <div style={{ position: 'relative', minWidth: '220px' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '12px' }} />
          <input
            type="text" placeholder="Search returned product..."
            value={search} onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', padding: '8px 12px 8px 32px', border: '1.5px solid #e2e8f0', borderRadius: '9px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12.5px', background: '#f8fafc', color: '#1e293b', outline: 'none' }}
          />
        </div>
      </div>

      {filteredHistory.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '50px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px dashed #e2e8f0' }}>
          <i className="fa-solid fa-inbox" style={{ fontSize: '42px', marginBottom: '12px', display: 'block', opacity: .3 }} />
          <div style={{ fontSize: '14px', fontWeight: 600, color: '#64748b' }}>Abhi tak koi return record nahi</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {pagedHistory.map(h => (
            <div key={h.id} style={{
              background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '12px',
              padding: '11px 15px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap',
              boxShadow: '0 1px 3px rgba(0,0,0,.05)',
            }}>
              <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: '#dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <i className="fa-solid fa-box" style={{ color: '#16a34a', fontSize: '13px' }} />
              </div>
              <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#1e293b' }}>{h.productName}</div>
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>{h.date} · {h.time}</div>
              </div>
              <span style={{ padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 700, background: '#dcfce7', color: '#15803d', whiteSpace: 'nowrap' }}>
                +{h.qty} units
              </span>
              <button onClick={() => handleDeleteHistoryEntry(h)} title="Remove record" style={{
                width: '30px', height: '30px', borderRadius: '8px', border: 'none',
                background: '#fee2e2', color: '#dc2626', cursor: 'pointer', flexShrink: 0,
              }}>
                <i className="fa-solid fa-trash" style={{ fontSize: '11px' }} />
              </button>
            </div>
          ))}
        </div>
      )}

      <Pagination page={page} totalPages={returnsTotalPages} total={filteredHistory.length} pageSize={RETURNS_PAGE_SIZE} onPageChange={setPage} />

      <style>{`@media(max-width:640px){.return-form-grid{grid-template-columns:1fr !important;}}`}</style>
    </div>
  )
}
