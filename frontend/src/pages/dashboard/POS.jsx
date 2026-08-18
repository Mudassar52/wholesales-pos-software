import { useState, useMemo, useEffect, useRef } from 'react'
import { useOutletContext } from 'react-router-dom'
import { toast } from 'react-toastify'
import { useGetProductsQuery } from '../../store/slices/productsApiSlice'
import { useGetShopsQuery } from '../../store/slices/shopsApiSlice'
import { useCreateOrderMutation } from '../../store/slices/ordersApiSlice'
import { getAllCategories } from '../../utils/categories'
import Pagination from '../../components/ui/Pagination'

const POS_PAGE_SIZE = 20

const fmt = n => '₨' + Number(n || 0).toLocaleString('en-PK')

function getStatus(p) {
  if (p.stock === 0) return 'out'
  const thresh = p.threshold !== undefined && p.threshold !== null ? Number(p.threshold) : 10
  if (p.stock <= thresh) return 'low'
  return 'in-stock'
}

function isToday(order) {
  const raw = order.createdAt || order.date
  const d = new Date(raw)
  if (isNaN(d.getTime())) return false
  const now = new Date()
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
}

/* ─── Stat Card ─── */
function StatCard({ color, borderColor, iconBg, iconColor, icon, label, value, sub }) {
  return (
    <div style={{
      background: '#fff', border: '1px solid #e2e8f0',
      borderRadius: '14px', padding: '12px 15px',
      boxShadow: '0 1px 3px rgba(0,0,0,0.07),0 4px 16px rgba(0,0,0,0.05)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
        <div style={{ width: '32px', height: '32px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', background: iconBg, color: iconColor }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '20px', fontWeight: 900, lineHeight: 1, letterSpacing: '-.5px', color }}>{value}</div>
      {sub && <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>{sub}</div>}
    </div>
  )
}

/* ─── Product Card ─── */
function POSProductCard({ product, qtyInCart, onAdd, priceMode, price }) {
  const st = getStatus(product)
  const disabled = st === 'out'
  const pillStyle = {
    'in-stock': { background: '#dcfce7', color: '#16a34a' },
    low: { background: '#fef9c3', color: '#b45309' },
    out: { background: '#fee2e2', color: '#dc2626' },
  }[st]
  const pillLabel = st === 'in-stock' ? 'In Stock' : st === 'low' ? 'Low Stock' : 'Out of Stock'
  const shownPrice = price ?? product.selling
  const isWholesale = priceMode === 'wholesale' && product.wholesale > 0

  return (
    <div
      onClick={() => { if (!disabled) onAdd(product) }}
      style={{
        border: qtyInCart ? '1.5px solid #16a34a' : '1px solid #e2e8f0', borderRadius: '12px', padding: '13px',
        background: disabled ? '#f1f5f9' : '#fff', display: 'flex', flexDirection: 'column',
        transition: 'all .15s', position: 'relative', cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.6 : 1, minWidth: 0, boxSizing: 'border-box',
        boxShadow: qtyInCart ? '0 4px 14px rgba(22,163,74,.18)' : '0 1px 2px rgba(0,0,0,.04)',
      }}
      onMouseEnter={e => { if (!disabled) { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.borderColor = '#16a34a' } }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; if (!qtyInCart) e.currentTarget.style.borderColor = '#e2e8f0' }}
    >
      {qtyInCart > 0 && (
        <div style={{
          position: 'absolute', top: '-8px', right: '-8px', width: '24px', height: '24px', borderRadius: '50%',
          background: '#16a34a', color: '#fff', fontSize: '11px', fontWeight: 800, display: 'flex',
          alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 6px rgba(22,163,74,.4)', zIndex: 2,
        }}>{qtyInCart}</div>
      )}

      <div style={{
        width: '100%', height: '72px', borderRadius: '9px',
        background: 'linear-gradient(135deg,#dcfce7 0%,#ede9fe 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        marginBottom: '10px', position: 'relative',
      }}>
        <i className="fa-solid fa-box" style={{ fontSize: '28px', color: '#6366f1', opacity: .7 }} />
        <span style={{ position: 'absolute', top: '6px', right: '6px', padding: '2px 8px', borderRadius: '999px', fontSize: '9.5px', fontWeight: 700, ...pillStyle }}>
          {pillLabel}
        </span>
      </div>

      <div style={{ fontWeight: 700, fontSize: '13px', color: '#1e293b', marginBottom: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={product.name}>
        {product.name}
      </div>
      <div style={{ fontSize: '10.5px', color: '#94a3b8', marginBottom: '8px' }}>
        <i className="fa-solid fa-tag" style={{ fontSize: '9px', marginRight: '3px', opacity: .6 }} />{product.cat}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', color: '#16a34a' }}>{fmt(shownPrice)}</div>
          {isWholesale && (
            <span style={{ fontSize: '8.5px', fontWeight: 700, color: '#8b5cf6', background: '#ede9fe', padding: '1px 6px', borderRadius: '999px', flexShrink: 0 }}>WS</span>
          )}
        </div>
        <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600 }}>{product.stock} available</div>
      </div>
    </div>
  )
}

/* ─── Review / Checkout Modal (fully editable) ─── */
function CheckoutModal({ isOpen, onClose, cartRows, products, shops, onConfirm, isPlacing }) {
  const [rows, setRows] = useState([])
  const [customer, setCustomer] = useState('')
  const [shop, setShop] = useState('')
  const [phone, setPhone] = useState('')
  const [custSuggestions, setCustSuggestions] = useState([])
  const [payment, setPayment] = useState('Paid')
  const [advance, setAdvance] = useState('')
  const [error, setError] = useState('')
  const [addSearch, setAddSearch] = useState('')
  const [addSuggestions, setAddSuggestions] = useState([])
  const nextRowId = useRef(1)

  // Load the cart into the editable rows fresh, every time the modal opens
  useEffect(() => {
    if (isOpen) {
      setRows(cartRows.map(r => ({ rowId: nextRowId.current++, id: r.id, name: r.name, selling: r.selling, qty: r.qty, stock: r.stock })))
      setError('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  if (!isOpen) return null

  const total = rows.reduce((s, r) => s + r.qty * r.selling, 0)
  const advanceAmt = payment === 'Udaar' ? (parseInt(advance) || 0) : 0
  const remaining = Math.max(0, total - advanceAmt)

  const inputStyle = {
    width: '100%', padding: '10px 13px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
    fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
    background: '#f5f7fa', outline: 'none', boxSizing: 'border-box',
  }
  const labelStyle = { fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'block' }

  const handleCustomerSearch = (val) => {
    setCustomer(val)
    if (val.trim().length < 1) { setCustSuggestions([]); return }
    const q = val.toLowerCase()
    setCustSuggestions(shops.filter(s => s.owner?.toLowerCase().includes(q) || s.name?.toLowerCase().includes(q)).slice(0, 6))
  }
  const selectShop = (s) => { setCustomer(s.owner); setShop(s.name); setPhone(s.phone || ''); setCustSuggestions([]) }

  const changeQty = (rowId, delta) => {
    setRows(rs => rs.map(r => {
      if (r.rowId !== rowId) return r
      const newQty = r.qty + delta
      if (newQty < 1) return r
      if (r.stock !== undefined && newQty > r.stock) { toast.error(`Sirf ${r.stock} pcs stock mein hain.`); return r }
      return { ...r, qty: newQty }
    }))
  }
  const setQtyDirect = (rowId, val) => {
    const q = parseInt(val) || 1
    setRows(rs => rs.map(r => {
      if (r.rowId !== rowId) return r
      if (r.stock !== undefined && q > r.stock) { toast.error(`Sirf ${r.stock} pcs stock mein hain.`); return { ...r, qty: r.stock || 1 } }
      return { ...r, qty: Math.max(1, q) }
    }))
  }
  const deleteRow = (rowId) => setRows(rs => rs.filter(r => r.rowId !== rowId))

  const handleAddSearch = (val) => {
    setAddSearch(val)
    if (val.trim().length < 1) { setAddSuggestions([]); return }
    const q = val.toLowerCase()
    setAddSuggestions(products.filter(p => p.name.toLowerCase().includes(q)).slice(0, 6))
  }
  const addProduct = (p) => {
    const pid = p.id || p._id
    setRows(rs => {
      const existing = rs.find(r => String(r.id) === String(pid))
      if (existing) {
        if (p.stock !== undefined && existing.qty + 1 > p.stock) { toast.error(`Sirf ${p.stock} pcs stock mein hain.`); return rs }
        return rs.map(r => r.rowId === existing.rowId ? { ...r, qty: r.qty + 1 } : r)
      }
      return [...rs, { rowId: nextRowId.current++, id: pid, name: p.name, selling: p.selling, qty: 1, stock: p.stock }]
    })
    setAddSearch(''); setAddSuggestions([])
  }

  const reset = () => {
    setCustomer(''); setShop(''); setPhone(''); setCustSuggestions([])
    setPayment('Paid'); setAdvance(''); setError(''); setAddSearch(''); setAddSuggestions([])
  }
  const handleClose = () => { reset(); onClose() }

  const handleConfirm = async () => {
    if (!rows.length) { setError('Cart khali hai, kam se kam ek product zaroori hai.'); return }
    if (!customer.trim()) { setError('Customer ka naam zaroori hai.'); return }
    if (payment === 'Udaar' && advanceAmt > total) { setError('Advance total se zyada nahi ho sakta.'); return }
    const ok = await onConfirm({
      customer: customer.trim(),
      shop: shop.trim() || customer.trim(),
      phone: phone.trim(),
      payment,
      advance: advanceAmt,
      products: rows.map(r => ({ name: r.name, qty: r.qty, price: r.selling, ctn: 0 })),
    })
    if (ok) { reset(); onClose() }
  }

  return (
    <div onClick={e => { if (e.target === e.currentTarget) handleClose() }} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', backdropFilter: 'blur(4px)',
      zIndex: 2000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: '16px', overflowY: 'auto',
    }}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '22px', width: '100%', maxWidth: '620px', boxShadow: '0 24px 64px rgba(0,0,0,.18)', margin: 'auto', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '19px' }}>
            <i className="fa-solid fa-receipt" style={{ color: '#16a34a', marginRight: '8px' }} />Review Order
          </div>
          <button onClick={handleClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px' }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <div style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '14px' }}>Yahan qty badha/ghata sakte ho, item add ya delete kar sakte ho</div>

        {error && <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px 13px', fontSize: '13px', color: '#dc2626', marginBottom: '14px', fontWeight: 600 }}>{error}</div>}

        {/* Editable cart rows */}
        <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden', marginBottom: '10px', maxHeight: '240px', overflowY: 'auto' }}>
          {rows.length === 0 && (
            <div style={{ padding: '18px', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px' }}>Koi product select nahi hai</div>
          )}
          {rows.map(r => (
            <div key={r.rowId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 12px', borderBottom: '1px solid #f1f5f9', fontSize: '12.5px', gap: '8px' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</div>
                <div style={{ color: '#94a3b8', fontSize: '11px' }}>{fmt(r.selling)} / unit</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                <button onClick={() => changeQty(r.rowId, -1)} style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#f5f7fa', cursor: 'pointer', fontSize: '12px' }}>−</button>
                <input value={r.qty} onChange={e => setQtyDirect(r.rowId, e.target.value)} style={{ width: '38px', textAlign: 'center', padding: '4px 2px', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }} />
                <button onClick={() => changeQty(r.rowId, 1)} style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#f5f7fa', cursor: 'pointer', fontSize: '12px' }}>+</button>
              </div>
              <div style={{ fontWeight: 800, color: '#16a34a', minWidth: '70px', textAlign: 'right', flexShrink: 0 }}>{fmt(r.qty * r.selling)}</div>
              <button onClick={() => deleteRow(r.rowId)} style={{ background: '#fee2e2', color: '#dc2626', border: 'none', width: '26px', height: '26px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', flexShrink: 0 }}>
                <i className="fa-solid fa-trash" />
              </button>
            </div>
          ))}
        </div>

        {/* Add another item */}
        <div style={{ position: 'relative', marginBottom: '16px' }}>
          <input style={inputStyle} placeholder="+ Item add karne ke liye search karo..." value={addSearch} onChange={e => handleAddSearch(e.target.value)} />
          {addSuggestions.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid #e2e8f0', borderRadius: '9px', marginTop: '4px', boxShadow: '0 8px 24px rgba(0,0,0,.1)', zIndex: 10, maxHeight: '180px', overflowY: 'auto' }}>
              {addSuggestions.map(p => (
                <div key={p.id || p._id} onClick={() => addProduct(p)}
                  style={{ padding: '9px 13px', cursor: 'pointer', fontSize: '12.5px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                  onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                >
                  <div>
                    <div style={{ fontWeight: 700, color: '#1e293b' }}>{p.name}</div>
                    <div style={{ color: '#94a3b8', fontSize: '11px' }}>{p.cat} · Stock: {p.stock}</div>
                  </div>
                  <div style={{ fontWeight: 700, color: '#10b981' }}>{fmt(p.selling)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f5f7fa', borderRadius: '9px', padding: '10px 14px', marginBottom: '16px' }}>
          <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#64748b' }}>Total</div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '19px', color: '#1e293b' }}>{fmt(total)}</div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }} className="pos-checkout-grid">
          <div style={{ position: 'relative', gridColumn: '1/-1' }}>
            <label style={labelStyle}>Customer Name <span style={{ color: '#ef4444' }}>*</span></label>
            <input style={inputStyle} placeholder="Search shop ya naam likho..." value={customer} onChange={e => handleCustomerSearch(e.target.value)} />
            {custSuggestions.length > 0 && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid #e2e8f0', borderRadius: '9px', marginTop: '4px', boxShadow: '0 8px 24px rgba(0,0,0,.1)', zIndex: 10, maxHeight: '180px', overflowY: 'auto' }}>
                {custSuggestions.map(s => (
                  <div key={s.id || s._id || s.name} onClick={() => selectShop(s)}
                    style={{ padding: '9px 13px', cursor: 'pointer', fontSize: '12.5px', borderBottom: '1px solid #f1f5f9' }}
                    onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                  >
                    <div style={{ fontWeight: 700, color: '#1e293b' }}>{s.owner}</div>
                    <div style={{ color: '#94a3b8', fontSize: '11px' }}><i className="fa-solid fa-store" style={{ marginRight: '4px' }} />{s.name}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label style={labelStyle}><i className="fa-solid fa-store" style={{ marginRight: '4px' }} />Shop Name</label>
            <input style={inputStyle} placeholder="e.g. Al-Noor Store" value={shop} onChange={e => setShop(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}><i className="fa-solid fa-phone" style={{ marginRight: '4px' }} />Phone Number</label>
            <input style={inputStyle} type="text" placeholder="03067251356" inputMode="numeric" maxLength={11} value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} />
          </div>

          <div style={{ gridColumn: '1/-1' }}>
            <label style={labelStyle}>Payment Type</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              {['Paid', 'Udaar'].map(p => (
                <button key={p} onClick={() => setPayment(p)} style={{
                  flex: 1, padding: '10px', borderRadius: '9px', border: payment === p ? '1.5px solid #16a34a' : '1.5px solid #e2e8f0',
                  background: payment === p ? '#dcfce7' : '#f5f7fa', color: payment === p ? '#15803d' : '#64748b',
                  fontWeight: 700, fontSize: '13px', cursor: 'pointer',
                }}>
                  <i className={`fa-solid ${p === 'Paid' ? 'fa-money-bill-wave' : 'fa-hand-holding-dollar'}`} style={{ marginRight: '6px' }} />{p}
                </button>
              ))}
            </div>
          </div>

          {payment === 'Udaar' && (
            <div style={{ gridColumn: '1/-1' }}>
              <label style={labelStyle}>Advance Paid (Rs)</label>
              <input style={inputStyle} type="number" min="0" max={total} placeholder="0" value={advance} onChange={e => setAdvance(e.target.value)} />
              <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '5px' }}>
                Total: {fmt(total)} — Baki rahega: <strong style={{ color: '#dc2626' }}>{fmt(remaining)}</strong>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '9px', marginTop: '22px' }}>
          <button onClick={handleConfirm} disabled={isPlacing} style={{
            flex: 1, padding: '12px', borderRadius: '9px', border: 'none',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700,
            cursor: isPlacing ? 'default' : 'pointer', background: '#10b981', color: '#fff', opacity: isPlacing ? .7 : 1,
          }}>
            <i className={`fa-solid ${isPlacing ? 'fa-circle-notch fa-spin' : 'fa-check'}`} style={{ marginRight: '6px' }} />
            {isPlacing ? 'Placing...' : 'Confirm & Complete Sale'}
          </button>
          <button onClick={handleClose} style={{ padding: '12px 18px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }}>
            Cancel
          </button>
        </div>
        <style>{`@media(max-width:520px){.pos-checkout-grid{grid-template-columns:1fr !important;}}`}</style>
      </div>
    </div>
  )
}

/* ─── MAIN COMPONENT ─── */
export default function POS() {
  const ctx = useOutletContext() || {}
  const orders = ctx.sharedOrders ?? []
  const isMobile = !!ctx.isMobile
  const sidebarOpen = !!ctx.sidebarOpen
  const cartBarLeft = isMobile ? 0 : (sidebarOpen ? 260 : 64)

  const { data: products = [], isLoading } = useGetProductsQuery({})
  const { data: shops = [] } = useGetShopsQuery({})
  const [createOrder, { isLoading: isPlacing }] = useCreateOrderMutation()

  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [cart, setCart] = useState({}) // { productId: qty }
  const [showCheckout, setShowCheckout] = useState(false)
  const [priceMode, setPriceMode] = useState('retail') // 'retail' | 'wholesale'
  const [page, setPage] = useState(1)

  const categories = useMemo(() => getAllCategories(), [])

  const productId = p => p.id || p._id
  const priceFor = p => (priceMode === 'wholesale' && p.wholesale > 0) ? p.wholesale : p.selling

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase()
    return products.filter(p => {
      const mq = !q || p.name.toLowerCase().includes(q)
      const mc = category === 'all' || p.cat === category
      return mq && mc
    })
  }, [products, search, category])

  useEffect(() => { setPage(1) }, [search, category])

  const posTotalPages = Math.max(1, Math.ceil(filteredProducts.length / POS_PAGE_SIZE))
  const pagedProducts = filteredProducts.slice((page - 1) * POS_PAGE_SIZE, page * POS_PAGE_SIZE)

  const cartRows = useMemo(() => {
    return Object.entries(cart).map(([id, qty]) => {
      const p = products.find(pp => String(productId(pp)) === String(id))
      if (!p) return null
      return { id, name: p.name, selling: priceFor(p), stock: p.stock, qty }
    }).filter(Boolean)
  }, [cart, products, priceMode])

  const cartTotal = cartRows.reduce((s, r) => s + r.qty * r.selling, 0)
  const cartCount = cartRows.reduce((s, r) => s + r.qty, 0)

  const inStockCount = products.filter(p => getStatus(p) === 'in-stock').length

  const todaysOrders = useMemo(() => orders.filter(o => isToday(o) && o.status !== 'cancelled'), [orders])
  const todaysSalesCount = todaysOrders.length
  const todaysRevenue = todaysOrders.reduce((s, o) => s + (o.products || []).reduce((ss, p) => ss + p.qty * p.price, 0), 0)

  const addToCart = (product) => {
    const id = productId(product)
    const currentQty = cart[id] || 0
    if (currentQty + 1 > product.stock) {
      toast.error(`Sirf ${product.stock} pcs stock mein hain.`)
      return
    }
    setCart(c => ({ ...c, [id]: currentQty + 1 }))
  }

  const removeOneFromCart = (id) => {
    setCart(c => {
      const next = { ...c }
      if (!next[id]) return c
      if (next[id] <= 1) delete next[id]
      else next[id] -= 1
      return next
    })
  }

  const removeFromCart = (id) => {
    setCart(c => {
      const next = { ...c }
      delete next[id]
      return next
    })
  }

  const clearCart = () => setCart({})

  const handleConfirmOrder = async (customerData) => {
    const prods = customerData.products
    if (!prods || !prods.length) { toast.error('Cart khali hai.'); return false }
    try {
      await createOrder({
        customer: customerData.customer,
        shop: customerData.shop,
        phone: customerData.phone,
        salesman: '',
        payment: customerData.payment,
        advance: customerData.advance,
        status: 'completed', // POS sales go straight to completed — never pending
        products: prods,
      }).unwrap()
      toast.success('Sale complete! Invoice ban gaya hai.')
      clearCart()
      return true
    } catch (err) {
      toast.error(err?.data?.message || 'Sale complete karne mein error aaya.')
      return false
    }
  }

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h1 style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '22px', color: '#1e293b', margin: 0 }}>
            <i className="fa-solid fa-cash-register" style={{ color: '#16a34a', marginRight: '10px' }} />Point of Sale
          </h1>
          <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Product select karo aur turant sale complete karo</div>
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '12px', marginBottom: '18px' }}>
        <StatCard color="#10b981" borderColor="#10b981" iconBg="#d1fae5" iconColor="#10b981" icon="circle-check" label="In Stock" value={inStockCount} sub="Products ready to sell" />
        <StatCard color="#6366f1" borderColor="#6366f1" iconBg="#ede9fe" iconColor="#6366f1" icon="cart-shopping" label="Today's Sales" value={todaysSalesCount} sub="Orders completed today" />
        <StatCard color="#16a34a" borderColor="#16a34a" iconBg="#dcfce7" iconColor="#16a34a" icon="sack-dollar" label="Today's Revenue" value={fmt(todaysRevenue)} sub="Revenue today" />
        <StatCard color="#f59e0b" borderColor="#f59e0b" iconBg="#fef9c3" iconColor="#b45309" icon="cart-plus" label="Cart Total" value={fmt(cartTotal)} sub={`${cartCount} item${cartCount !== 1 ? 's' : ''} in cart`} />
      </div>

      {/* Search + Category filter + Price Mode */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '14px', alignItems: 'center' }}>
        <div style={{ flex: '1 1 220px', position: 'relative' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '13px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
          <input
            placeholder="Product search karo..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', padding: '10px 13px 10px 34px', border: '1.5px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', background: '#fff', outline: 'none', boxSizing: 'border-box' }}
          />
        </div>
        <select value={category} onChange={e => setCategory(e.target.value)} style={{ padding: '10px 13px', border: '1.5px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', background: '#fff', outline: 'none', minWidth: '170px' }}>
          <option value="all">All Categories</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <div style={{ display: 'flex', background: '#f5f7fa', border: '1.5px solid #e2e8f0', borderRadius: '9px', padding: '3px', flexShrink: 0 }}>
          {[
            { key: 'retail', label: 'Retail', icon: 'store' },
            { key: 'wholesale', label: 'Wholesale', icon: 'boxes-stacked' },
          ].map(m => (
            <button key={m.key} onClick={() => setPriceMode(m.key)} style={{
              padding: '7px 14px', borderRadius: '7px', border: 'none', cursor: 'pointer',
              background: priceMode === m.key ? '#16a34a' : 'transparent',
              color: priceMode === m.key ? '#fff' : '#64748b',
              fontSize: '12.5px', fontWeight: 700, fontFamily: "'Plus Jakarta Sans',sans-serif",
              transition: 'all .15s', whiteSpace: 'nowrap',
            }}>
              <i className={`fa-solid fa-${m.icon}`} style={{ marginRight: '6px' }} />{m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Product Grid */}
      {isLoading ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: '#94a3b8' }}>
          <i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: '28px', marginBottom: '10px' }} />
          <div>Products load ho rahe hain...</div>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: '#94a3b8' }}>
          <i className="fa-solid fa-box-open" style={{ fontSize: '30px', marginBottom: '10px' }} />
          <div>Koi product nahi mila</div>
        </div>
      ) : (
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: '12px',
          marginBottom: cartRows.length ? '160px' : '20px',
        }}>
          {pagedProducts.map(p => (
            <POSProductCard key={productId(p)} product={p} qtyInCart={cart[productId(p)] || 0} onAdd={addToCart} priceMode={priceMode} price={priceFor(p)} />
          ))}
        </div>
      )}

      {!isLoading && filteredProducts.length > 0 && (
        <Pagination page={page} totalPages={posTotalPages} total={filteredProducts.length} pageSize={POS_PAGE_SIZE} onPageChange={setPage} />
      )}

      {/* Bottom Cart Bar */}
      {cartRows.length > 0 && (
        <div style={{
          position: 'fixed', bottom: 0, left: `${cartBarLeft}px`, right: 0, background: '#fff',
          borderTop: '1.5px solid #e2e8f0', boxShadow: '0 -6px 24px rgba(0,0,0,.08)',
          zIndex: 900, padding: '14px 20px', transition: 'left 0.3s ease',
          boxSizing: 'border-box',
        }}>
          <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#64748b' }}>
                <i className="fa-solid fa-cart-shopping" style={{ marginRight: '6px', color: '#16a34a' }} />Selected Products
              </div>
              <button onClick={clearCart} style={{ background: 'none', border: 'none', color: '#dc2626', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                <i className="fa-solid fa-trash" style={{ marginRight: '5px' }} />Clear All
              </button>
            </div>

            <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '10px' }}>
              {cartRows.map(r => (
                <div key={r.id} style={{
                  flexShrink: 0, background: '#f5f7fa', border: '1px solid #e2e8f0', borderRadius: '9px',
                  padding: '8px 10px', minWidth: '150px', display: 'flex', flexDirection: 'column', gap: '4px',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</div>
                    <button onClick={() => removeFromCart(r.id)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '11px' }}>
                      <i className="fa-solid fa-xmark" />
                    </button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button onClick={() => removeOneFromCart(r.id)} style={{ width: '20px', height: '20px', borderRadius: '5px', border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer', fontSize: '10px' }}>−</button>
                      <span style={{ fontSize: '12px', fontWeight: 700 }}>{r.qty}</span>
                      <button onClick={() => {
                        const prod = products.find(pp => String(productId(pp)) === String(r.id))
                        if (prod) addToCart(prod)
                      }} style={{ width: '20px', height: '20px', borderRadius: '5px', border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer', fontSize: '10px' }}>+</button>
                    </div>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: '#16a34a' }}>{fmt(r.qty * r.selling)}</div>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Cart Total</div>
                <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '20px', color: '#1e293b' }}>{fmt(cartTotal)}</div>
              </div>
              <button onClick={() => setShowCheckout(true)} style={{
                padding: '13px 26px', borderRadius: '10px', border: 'none', background: '#16a34a', color: '#fff',
                fontSize: '14px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px',
              }}>
                Next <i className="fa-solid fa-arrow-right" />
              </button>
            </div>
          </div>
        </div>
      )}

      <CheckoutModal
        isOpen={showCheckout}
        onClose={() => setShowCheckout(false)}
        cartRows={cartRows}
        products={products}
        shops={shops}
        onConfirm={handleConfirmOrder}
        isPlacing={isPlacing}
      />
    </div>
  )
}
