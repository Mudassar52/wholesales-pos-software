import { useState, useEffect } from 'react'
import { toast } from 'react-toastify'
import { confirmToast } from '../../utils/confirmToast'
import { getAllCategories } from '../../utils/categories'
import Pagination from '../../components/ui/Pagination'
import {
  useGetProductsQuery,
  useCreateProductMutation,
  useUpdateProductMutation,
  useDeleteProductMutation,
} from '../../store/slices/productsApiSlice'
export const INITIAL_PRODUCTS = []
const PAGE_SIZE = 20

const fmt = n => '₨' + Number(n).toLocaleString('en-PK')

function getStatus(p) {
  if (p.stock === 0) return 'out'
  const thresh = p.threshold !== undefined && p.threshold !== null ? Number(p.threshold) : 10
  if (p.stock <= thresh) return 'low'
  return 'in-stock'
}

/* ─── Stat Card ─── */
function StatCard({ color, borderColor, iconBg, iconColor, icon, bgIcon, label, value, sub }) {
  return (
    <div style={{
      background: '#fff', border: '1px solid #e2e8f0',
      borderRadius: '14px', padding: '13px 16px',
      boxShadow: '0 1px 3px rgba(0,0,0,0.07),0 4px 16px rgba(0,0,0,0.05)',
      transition: 'transform .2s,box-shadow .2s', cursor: 'default',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,.1)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.07),0 4px 16px rgba(0,0,0,0.05)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <div style={{ width: '34px', height: '34px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', background: iconBg, color: iconColor }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
        <i className={`fa-solid fa-${bgIcon}`} style={{ color, fontSize: '14px', opacity: .35 }} />
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '22px', fontWeight: 900, lineHeight: 1, letterSpacing: '-.5px', color }}>{value}</div>
      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{sub}</div>
    </div>
  )
}

/* ─── Product Card (Grid) ─── */
function ProductCard({ product, onEdit, onDelete }) {
  const st = getStatus(product)
  const pillStyle = {
    'in-stock': { background: '#dcfce7', color: '#16a34a' },
    low:        { background: '#fef9c3', color: '#b45309' },
    out:        { background: '#fee2e2', color: '#dc2626' },
  }[st]
  const pillLabel = st === 'in-stock' ? 'In Stock' : st === 'low' ? 'Low Stock' : 'Out of Stock'

  return (
    <div style={{
      border: '1px solid #e2e8f0', borderRadius: '12px', padding: '15px',
      background: '#f5f7fa', display: 'flex', flexDirection: 'column',
      transition: 'all .2s', position: 'relative',
      minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', overflow: 'hidden',
    }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = '#16a34a'; e.currentTarget.style.boxShadow = '0 4px 18px rgba(22,163,74,.12)'; e.currentTarget.style.transform = 'translateY(-2px)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.boxShadow = 'none'; e.currentTarget.style.transform = '' }}
    >
      {/* Icon area */}
      <div style={{
        width: '100%', height: '90px', borderRadius: '9px',
        background: 'linear-gradient(135deg,#dcfce7 0%,#ede9fe 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        marginBottom: '11px', position: 'relative',
      }}>
        <i className="fa-solid fa-box" style={{ fontSize: '36px', color: '#6366f1', opacity: .7 }} />
        <span style={{
          position: 'absolute', top: '7px', right: '7px',
          padding: '2px 9px', borderRadius: '999px', fontSize: '10px', fontWeight: 700, ...pillStyle,
        }}>{pillLabel}</span>
      </div>

      <div style={{ fontWeight: 700, fontSize: '13px', color: '#1e293b', marginBottom: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={product.name}>
        {product.name}
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', marginBottom: '10px' }}>
        <i className="fa-solid fa-tag" style={{ fontSize: '9px', marginRight: '3px', opacity: .6 }} />{product.cat}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: product.wholesale ? '1fr 1fr 1fr' : '1fr 1fr', gap: '6px', marginBottom: '10px' }}>
        {[
          { label: 'Purchase', val: fmt(product.purchase), color: '#6366f1', icon: 'arrow-down' },
          { label: 'Retail',   val: fmt(product.selling),  color: '#10b981', icon: 'arrow-up' },
          ...(product.wholesale ? [{ label: 'Wholesale', val: fmt(product.wholesale), color: '#8b5cf6', icon: 'boxes-stacked' }] : []),
        ].map(({ label, val, color, icon }) => (
          <div key={label} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '7px', padding: '6px 9px', minWidth: 0 }}>
            <div style={{ fontSize: '9.5px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.4px', marginBottom: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <i className={`fa-solid fa-${icon}`} style={{ fontSize: '8px', marginRight: '2px' }} />{label}
            </div>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '12.5px', color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{val}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
        <span style={{ fontSize: '12px', color: '#94a3b8' }}><i className="fa-solid fa-cubes" style={{ marginRight: '3px', opacity: .6 }} />Stock</span>
        <span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '14px', color: '#1e293b' }}>{product.stock} pcs</span>
      </div>
      {product.ctn > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
          <span style={{ fontSize: '12px', color: '#94a3b8' }}><i className="fa-solid fa-box" style={{ marginRight: '3px', opacity: .6 }} />CTN</span>
          <span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, fontSize: '13px', color: '#6366f1' }}>{product.ctn} pcs/ctn</span>
        </div>
      )}

      <div style={{ display: 'flex', gap: '5px', marginTop: 'auto' }}>
        <button onClick={() => onEdit(product)} style={{
          flex: 1, padding: '7px 0', borderRadius: '7px', border: 'none',
          background: '#dcfce7', color: '#15803d', fontSize: '11.5px', fontWeight: 600,
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '3px',
          transition: 'background .18s',
        }}
          onMouseEnter={e => e.currentTarget.style.background = '#bbf7d0'}
          onMouseLeave={e => e.currentTarget.style.background = '#dcfce7'}
        >
          <i className="fa-solid fa-pen-to-square" /> Edit / Stock
        </button>
        <button onClick={() => onDelete(product.id)} style={{
          padding: '7px 10px', borderRadius: '7px', border: 'none',
          background: '#fef2f2', color: '#dc2626', cursor: 'pointer',
          fontSize: '11.5px', transition: 'background .18s',
        }}
          onMouseEnter={e => e.currentTarget.style.background = '#fee2e2'}
          onMouseLeave={e => e.currentTarget.style.background = '#fef2f2'}
        >
          <i className="fa-solid fa-trash" />
        </button>
      </div>
    </div>
  )
}

/* ─── Table Row ─── */
function TableView({ products, onEdit, onDelete }) {
  const badgeStyle = {
    'in-stock': { background: '#dcfce7', color: '#16a34a' },
    low:        { background: '#fef9c3', color: '#b45309' },
    out:        { background: '#fee2e2', color: '#dc2626' },
  }
  const badgeLabel = { 'in-stock': 'In Stock', low: 'Low Stock', out: 'Out of Stock' }

  if (!products.length) {
    return (
      <div style={{ textAlign: 'center', padding: '50px 20px', color: '#94a3b8' }}>
        <i className="fa-solid fa-box-open" style={{ fontSize: '44px', marginBottom: '12px', display: 'block', opacity: .4 }} />
        No products found
      </div>
    )
  }

  return (
    <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '600px' }}>
        <thead>
          <tr>
            {['Product', 'Category', 'Purchase Price', 'Retail Price', 'Wholesale Price', 'Stock', 'Status', ''].map(h => (
              <th key={h} style={{ textAlign: h === '' ? 'right' : 'left', fontSize: '11px', color: '#94a3b8', padding: '0 10px 10px 0', textTransform: 'uppercase', letterSpacing: '.5px', fontWeight: 700, borderBottom: '2px solid #e2e8f0' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {products.map(p => {
            const st = getStatus(p)
            return (
              <tr key={p.id} style={{ borderBottom: '1px solid #f1f5f9', transition: 'background .15s' }}
                onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                onMouseLeave={e => e.currentTarget.style.background = ''}
              >
                <td style={{ padding: '11px 10px 11px 0', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: 'linear-gradient(135deg,#dcfce7,#ede9fe)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <i className="fa-solid fa-box" style={{ fontSize: '16px', color: '#6366f1', opacity: .75 }} />
                    </div>
                    <div style={{ fontWeight: 600, fontSize: '13px' }}>{p.name}</div>
                  </div>
                </td>
                <td style={{ padding: '11px 10px 11px 0', fontSize: '12px', color: '#94a3b8' }}>{p.cat}</td>
                <td style={{ padding: '11px 10px 11px 0' }}><span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, fontSize: '13px', color: '#6366f1' }}>{fmt(p.purchase)}</span></td>
                <td style={{ padding: '11px 10px 11px 0' }}><span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, fontSize: '13px', color: '#10b981' }}>{fmt(p.selling)}</span></td>
                <td style={{ padding: '11px 10px 11px 0' }}><span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, fontSize: '13px', color: '#8b5cf6' }}>{p.wholesale ? fmt(p.wholesale) : '—'}</span></td>
                <td style={{ padding: '11px 10px 11px 0' }}><span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '14px' }}>{p.stock}</span></td>
                <td style={{ padding: '11px 10px 11px 0' }}>
                  <span style={{ padding: '3px 9px', borderRadius: '5px', fontSize: '11px', fontWeight: 700, ...badgeStyle[st] }}>{badgeLabel[st]}</span>
                </td>
                <td style={{ padding: '11px 0' }}>
                  <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end' }}>
                    {[
                      { cls: 'edit', icon: 'pen-to-square', bg: '#dcfce7', color: '#15803d', hov: '#bbf7d0', action: () => onEdit(p) },
                      { cls: 'del',  icon: 'trash',          bg: '#fef2f2', color: '#dc2626', hov: '#fee2e2', action: () => onDelete(p.id) },
                    ].map(({ cls, icon, bg, color, hov, action }) => (
                      <button key={cls} onClick={action} style={{ width: '28px', height: '28px', borderRadius: '7px', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', cursor: 'pointer', background: bg, color, transition: 'background .15s' }}
                        onMouseEnter={e => e.currentTarget.style.background = hov}
                        onMouseLeave={e => e.currentTarget.style.background = bg}
                      >
                        <i className={`fa-solid fa-${icon}`} />
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/* ─── Modal ─── */
function Modal({ isOpen, onClose, title, children }) {
  if (!isOpen) return null
  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)',
        backdropFilter: 'blur(4px)', zIndex: 2000,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
      }}
    >
      <div style={{
        background: '#fff', borderRadius: '16px', padding: '26px',
        width: '100%', maxWidth: '500px',
        boxShadow: '0 20px 60px rgba(0,0,0,.15)',
        animation: 'modalIn .22s ease',
        maxHeight: '90vh', overflowY: 'auto',
      }}>
        {title}
        {children}
      </div>
      <style>{`@keyframes modalIn{from{opacity:0;transform:scale(.95) translateY(10px);}to{opacity:1;transform:scale(1) translateY(0);}}`}</style>
    </div>
  )
}

const inputStyle = {
  width: '100%', padding: '10px 13px',
  border: '1.5px solid #e2e8f0', borderRadius: '9px',
  fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px',
  color: '#1e293b', background: '#f5f7fa', outline: 'none',
  transition: 'border-color .2s',
}
const labelStyle = { fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'block' }

function FieldInput({ label, children }) {
  return (
    <div style={{ marginBottom: '14px' }}>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  )
}

/* ─── ADD MODAL ─── */
function AddModal({ isOpen, onClose, onAdd, isLoading }) {
  const [form, setForm] = useState({ name: '', cat: '', purchase: '', selling: '', wholesale: '', stock: '', threshold: '10', ctn: '' })
  const [error, setError] = useState('')

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const handleAdd = () => {
    if (!form.name.trim() || !form.cat) { setError('Product name and category are required.'); return }
    setError('')
    onAdd({
      name: form.name.trim(), cat: form.cat,
      purchase:  parseInt(form.purchase)  || 0,
      selling:   parseInt(form.selling)   || 0,
      wholesale: parseInt(form.wholesale) || 0,
      stock:     parseInt(form.stock)     || 0,
      threshold: parseInt(form.threshold) || 10,
      ctn:       parseInt(form.ctn)       || 0,
    })
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={
      <div style={{ marginBottom: '18px' }}>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '18px' }}>
          <i className="fa-solid fa-box" style={{ color: '#16a34a', marginRight: '8px' }} />Add New Product
        </div>
        <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Enter product details to add to inventory</div>
      </div>
    }>
      {error && <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px 13px', fontSize: '13px', color: '#dc2626', marginBottom: '14px', fontWeight: 600 }}>{error}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
        <div style={{ gridColumn: '1/-1' }}>
          <FieldInput label="Product Name">
            <input style={inputStyle} type="text" placeholder="e.g. Basmati Rice 5kg" value={form.name} onChange={e => set('name', e.target.value)}
              onFocus={e => { e.target.style.borderColor = '#16a34a'; e.target.style.background = '#fff'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)' }}
              onBlur={e => { e.target.style.borderColor = '#e2e8f0'; e.target.style.background = '#f5f7fa'; e.target.style.boxShadow = 'none' }}
            />
          </FieldInput>
        </div>
        <FieldInput label="Category">
          <select style={inputStyle} value={form.cat} onChange={e => set('cat', e.target.value)}>
            <option value="">Select category</option>
            {getAllCategories().map(c => <option key={c}>{c}</option>)}
          </select>
        </FieldInput>
        <FieldInput label="Low Stock Alert (qty)">
          <input style={inputStyle} type="number" min="1" placeholder="10" value={form.threshold} onChange={e => set('threshold', e.target.value)} />
        </FieldInput>
        <FieldInput label="Purchase Price (₨)">
          <input style={inputStyle} type="number" min="0" placeholder="0" value={form.purchase} onChange={e => set('purchase', e.target.value)} />
        </FieldInput>
        <FieldInput label="Retail Price (₨)">
          <input style={inputStyle} type="number" min="0" placeholder="0" value={form.selling} onChange={e => set('selling', e.target.value)} />
        </FieldInput>
        <FieldInput label="Wholesale Price (₨)">
          <input style={inputStyle} type="number" min="0" placeholder="0" value={form.wholesale} onChange={e => set('wholesale', e.target.value)} />
        </FieldInput>
        <FieldInput label="CTN (Carton qty)">
          <input style={inputStyle} type="number" min="0" placeholder="e.g. 12" value={form.ctn} onChange={e => set('ctn', e.target.value)} />
        </FieldInput>
        <div style={{ gridColumn: '1/-1' }}>
          <FieldInput label="Initial Stock (qty)">
            <input style={inputStyle} type="number" min="0" placeholder="0" value={form.stock} onChange={e => set('stock', e.target.value)} />
          </FieldInput>
        </div>
      </div>
      <div style={{ display: 'flex', gap: '9px', marginTop: '6px' }}>
        <button onClick={handleAdd} disabled={isLoading}
          style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: isLoading ? '#6ee7b7' : '#10b981', color: '#fff', fontSize: '13.5px', fontWeight: 700, cursor: isLoading ? 'not-allowed' : 'pointer', transition: 'background .2s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px' }}
          onMouseEnter={e => { if (!isLoading) e.currentTarget.style.background = '#059669' }}
          onMouseLeave={e => { if (!isLoading) e.currentTarget.style.background = '#10b981' }}
        >
          <i className={`fa-solid ${isLoading ? 'fa-circle-notch fa-spin' : 'fa-plus'}`} />
          {isLoading ? 'Adding...' : 'Add Product'}
        </button>
        <button onClick={onClose} disabled={isLoading} style={{ padding: '11px 18px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontSize: '13.5px', fontWeight: 600, cursor: isLoading ? 'not-allowed' : 'pointer' }}>
          Cancel
        </button>
      </div>
    </Modal>
  )
}

/* ─── EDIT MODAL ─── */
function EditModal({ isOpen, onClose, product, onSave, isLoading }) {
  const [form, setForm] = useState({})
  const [stockQty, setStockQty] = useState('')
  const [curStock, setCurStock] = useState(0)

  // Reset when product changes
  const prevId = form.id
  if (product && product.id !== prevId) {
    setForm({ ...product })
    setCurStock(product.stock)
    setStockQty('')
  }

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const applyStock = (action) => {
    const qty = parseInt(stockQty)
    if (!qty || qty <= 0) return
    if (action === 'add') {
      setCurStock(s => s + qty)
      setForm(f => ({ ...f, stock: f.stock + qty }))
    } else {
      if (qty > curStock) { toast.error(`Cannot reduce more than current stock (${curStock})`); return }
      setCurStock(s => s - qty)
      setForm(f => ({ ...f, stock: f.stock - qty }))
    }
    setStockQty('')
  }

  const handleSave = () => {
    if (!form.name?.trim() || !form.cat) { toast.error('Name and category are required.'); return }
    onSave({ ...form, purchase: parseInt(form.purchase) || 0, selling: parseInt(form.selling) || 0, wholesale: parseInt(form.wholesale) || 0, threshold: parseInt(form.threshold) || 10 })
  }

  if (!product) return null

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={
      <div style={{ marginBottom: '18px' }}>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '18px' }}>
          <i className="fa-solid fa-box" style={{ color: '#6366f1', marginRight: '8px' }} />Edit Product
        </div>
        <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Editing: {product.name}</div>
      </div>
    }>
      {/* Stock Control */}
      <div style={{ background: '#f5f7fa', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px', marginBottom: '18px' }}>
        <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '10px' }}>
          <i className="fa-solid fa-cubes" style={{ marginRight: '5px' }} />Stock Control
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
          <span style={{ fontSize: '13px', color: '#94a3b8' }}>Current Stock:</span>
          <span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '22px', color: '#1e293b' }}>{curStock}</span>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input style={{ ...inputStyle, flex: 1 }} type="number" min="1" placeholder="Qty" value={stockQty} onChange={e => setStockQty(e.target.value)} />
          {[
            { label: 'Add Stock', icon: 'plus', action: 'add', bg: '#dcfce7', color: '#16a34a', hov: '#bbf7d0' },
            { label: 'Reduce',    icon: 'minus', action: 'sub', bg: '#fee2e2', color: '#dc2626', hov: '#fecaca' },
          ].map(({ label, icon, action, bg, color, hov }) => (
            <button key={action} onClick={() => applyStock(action)}
              style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: bg, color, fontSize: '13px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', transition: 'background .18s' }}
              onMouseEnter={e => e.currentTarget.style.background = hov}
              onMouseLeave={e => e.currentTarget.style.background = bg}
            >
              <i className={`fa-solid fa-${icon}`} /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* Edit Fields */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
        <div style={{ gridColumn: '1/-1' }}>
          <FieldInput label="Product Name">
            <input style={inputStyle} type="text" value={form.name || ''} onChange={e => set('name', e.target.value)} />
          </FieldInput>
        </div>
        <FieldInput label="Category">
          <select style={inputStyle} value={form.cat || ''} onChange={e => set('cat', e.target.value)}>
            <option value="">Select</option>
            {getAllCategories().map(c => <option key={c}>{c}</option>)}
          </select>
        </FieldInput>
        <FieldInput label="Low Stock Alert">
          <input style={inputStyle} type="number" min="1" value={form.threshold || ''} onChange={e => set('threshold', e.target.value)} />
        </FieldInput>
        <FieldInput label="Purchase Price (₨)">
          <input style={inputStyle} type="number" min="0" value={form.purchase || ''} onChange={e => set('purchase', e.target.value)} />
        </FieldInput>
        <FieldInput label="Retail Price (₨)">
          <input style={inputStyle} type="number" min="0" value={form.selling || ''} onChange={e => set('selling', e.target.value)} />
        </FieldInput>
        <FieldInput label="Wholesale Price (₨)">
          <input style={inputStyle} type="number" min="0" value={form.wholesale || ''} onChange={e => set('wholesale', e.target.value)} />
        </FieldInput>
        <FieldInput label="CTN (Carton qty)">
          <input style={inputStyle} type="number" min="0" placeholder="e.g. 12" value={form.ctn || ''} onChange={e => set('ctn', parseInt(e.target.value) || 0)} />
        </FieldInput>
      </div>

      <div style={{ display: 'flex', gap: '9px', marginTop: '6px' }}>
        <button onClick={handleSave} disabled={isLoading}
          style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: isLoading ? '#86efac' : '#16a34a', color: '#fff', fontSize: '13.5px', fontWeight: 700, cursor: isLoading ? 'not-allowed' : 'pointer', transition: 'background .2s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px' }}
          onMouseEnter={e => { if (!isLoading) e.currentTarget.style.background = '#15803d' }}
          onMouseLeave={e => { if (!isLoading) e.currentTarget.style.background = '#16a34a' }}
        >
          <i className={`fa-solid ${isLoading ? 'fa-circle-notch fa-spin' : 'fa-check'}`} />
          {isLoading ? 'Saving...' : 'Save Changes'}
        </button>
        <button onClick={onClose} disabled={isLoading} style={{ padding: '11px 18px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontSize: '13.5px', fontWeight: 600, cursor: isLoading ? 'not-allowed' : 'pointer' }}>
          Cancel
        </button>
      </div>
    </Modal>
  )
}

/* ─── MAIN COMPONENT ─── */
export default function ProductManagement() {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [view, setView] = useState('list')
  const [sort, setSort] = useState('name')
  const [showAdd, setShowAdd] = useState(false)
  const [editProduct, setEditProduct] = useState(null)
  const [page, setPage] = useState(1)

  // Filtered + sorted list — backend does the work
  const { data: filtered = [], isLoading, isError, refetch } = useGetProductsQuery({ search, filter, sort })
  // Unfiltered counts for the tab badges
  const { data: allProducts = [] } = useGetProductsQuery({})

  // Reset to page 1 whenever the underlying list changes shape
  useEffect(() => { setPage(1) }, [search, filter, sort, view])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const [createProduct, { isLoading: isCreating }] = useCreateProductMutation()
  const [updateProduct, { isLoading: isUpdating }] = useUpdateProductMutation()
  const [deleteProduct] = useDeleteProductMutation()

  const counts = {
    total:   allProducts.length,
    instock: allProducts.filter(p => getStatus(p) === 'in-stock').length,
    low:     allProducts.filter(p => getStatus(p) === 'low').length,
    out:     allProducts.filter(p => getStatus(p) === 'out').length,
  }

  // Inventory value totals — based on current stock across all products
  const valueTotals = allProducts.reduce((acc, p) => {
    const stock = Number(p.stock) || 0
    const purchase = Number(p.purchase) || 0
    const selling = Number(p.selling) || 0
    const wholesale = Number(p.wholesale) || 0
    acc.cost += purchase * stock
    acc.retail += selling * stock
    acc.wholesale += (wholesale || selling) * stock
    return acc
  }, { cost: 0, retail: 0, wholesale: 0 })
  const wholesaleProfit = valueTotals.wholesale - valueTotals.cost
  const retailProfit = valueTotals.retail - valueTotals.cost

  const handleAdd = async (data) => {
    try {
      await createProduct(data).unwrap()
      toast.success('Product added successfully!')
      setShowAdd(false)
    } catch (err) {
      console.error('Create product failed:', err)
      const msg = err?.data?.message || err?.error || (err?.status ? `Server error (${err.status})` : null) || 'Failed to add product. Please try again.'
      toast.error(msg)
    }
  }

  const handleSave = async (updated) => {
    try {
      await updateProduct({ id: updated.id, ...updated }).unwrap()
      toast.success('Product updated successfully!')
      setEditProduct(null)
    } catch (err) {
      console.error('Update product failed:', err)
      const msg = err?.data?.message || err?.error || (err?.status ? `Server error (${err.status})` : null) || 'Failed to update product. Please try again.'
      toast.error(msg)
    }
  }

  const handleDelete = async (id) => {
    const ok = await confirmToast('Delete this product? This cannot be undone.')
    if (!ok) return
    try {
      await deleteProduct(id).unwrap()
      toast.success('Product deleted.')
    } catch {
      toast.error('Failed to delete product. Please try again.')
    }
  }

  if (isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '400px', color: '#64748b' }}>
        <i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: '40px', color: '#16a34a', marginBottom: '16px' }} />
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '17px', color: '#1e293b' }}>Loading Inventory...</div>
        <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '4px' }}>Connecting to database, please wait</div>
      </div>
    )
  }

  if (isError) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 20px', color: '#dc2626', background: '#fff', borderRadius: '14px', border: '1px solid #fee2e2', maxWidth: '500px', margin: '40px auto' }}>
        <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '44px', marginBottom: '16px', color: '#ef4444' }} />
        <div style={{ fontWeight: 800, fontSize: '18px', color: '#1e293b', marginBottom: '8px' }}>Failed to Load Inventory</div>
        <div style={{ fontSize: '13.5px', color: '#64748b', marginBottom: '20px' }}>
          An error occurred while establishing a secure link with the warehouse service.
        </div>
        <button onClick={refetch} style={{ padding: '9px 24px', borderRadius: '8px', background: '#16a34a', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: '13px', boxShadow: '0 2px 8px rgba(22,163,74,.2)' }}>
          Retry Connection
        </button>
      </div>
    )
  }

  const statsConfig = [
    { color: '#16a34a', borderColor: '#16a34a', iconBg: '#dcfce7', iconColor: '#16a34a', icon: 'boxes-stacked', bgIcon: 'layer-group', label: 'Total Products', value: counts.total, sub: 'All registered items' },
    { color: '#10b981', borderColor: '#10b981', iconBg: '#d1fae5', iconColor: '#10b981', icon: 'circle-check',  bgIcon: 'check-double', label: 'In Stock',       value: counts.instock, sub: 'Ready to sell' },
    { color: '#f59e0b', borderColor: '#f59e0b', iconBg: '#fef3c7', iconColor: '#f59e0b', icon: 'triangle-exclamation', bgIcon: 'arrow-down', label: 'Low Stock', value: counts.low, sub: 'Reorder soon' },
    { color: '#ef4444', borderColor: '#ef4444', iconBg: '#fee2e2', iconColor: '#ef4444', icon: 'circle-xmark',  bgIcon: 'ban',          label: 'Out of Stock',  value: counts.out, sub: 'Urgent restock' },
  ]

  const valueStatsConfig = [
    { color: '#6366f1', borderColor: '#6366f1', iconBg: '#eef2ff', iconColor: '#6366f1', icon: 'coins', bgIcon: 'sack-dollar', label: 'Total Cost Value', value: fmt(valueTotals.cost), sub: 'Purchase price × stock' },
    { color: '#8b5cf6', borderColor: '#8b5cf6', iconBg: '#f3e8ff', iconColor: '#8b5cf6', icon: 'boxes-stacked', bgIcon: 'chart-line', label: 'Total Wholesale Value', value: fmt(valueTotals.wholesale), sub: `Wholesale profit: ${fmt(wholesaleProfit)}` },
    { color: '#10b981', borderColor: '#10b981', iconBg: '#d1fae5', iconColor: '#10b981', icon: 'tags', bgIcon: 'arrow-trend-up', label: 'Total Retail Value', value: fmt(valueTotals.retail), sub: `Retail profit: ${fmt(retailProfit)}` },
  ]

  const filterBtns = [
    { key: 'all',      label: 'All',      icon: 'border-all',           iconColor: '' },
    { key: 'in-stock', label: 'In Stock', icon: 'circle-check',         iconColor: '#10b981' },
    { key: 'low',      label: 'Low',      icon: 'triangle-exclamation', iconColor: '#f59e0b' },
    { key: 'out',      label: 'Out',      icon: 'circle-xmark',         iconColor: '#ef4444' },
  ]

  return (
    <div>
      {/* Stat Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: '14px', marginBottom: '14px' }} className="pm-stats">
        {statsConfig.map(s => <StatCard key={s.label} {...s} />)}
      </div>

      {/* Inventory Value Stat Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: '14px', marginBottom: '18px' }} className="pm-value-stats">
        {valueStatsConfig.map(s => <StatCard key={s.label} {...s} />)}
      </div>

      {/* Toolbar */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '13px 16px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '16px', boxShadow: '0 1px 3px rgba(0,0,0,0.07)' }}>
        {/* Search */}
        <div style={{ position: 'relative', flex: 1, minWidth: '180px' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
          <input
            type="text" placeholder="Search by name or category..."
            value={search} onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', padding: '9px 12px 9px 34px', border: '1px solid #e2e8f0', borderRadius: '9px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', background: '#f5f7fa', color: '#1e293b', outline: 'none' }}
            onFocus={e => { e.target.style.borderColor = '#16a34a'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)'; e.target.style.background = '#fff' }}
            onBlur={e => { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = 'none'; e.target.style.background = '#f5f7fa' }}
          />
        </div>

        {/* Add button */}
        <button onClick={() => setShowAdd(true)} style={{ display: 'flex', alignItems: 'center', gap: '7px', background: '#16a34a', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: '9px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 600, cursor: 'pointer', boxShadow: '0 2px 8px rgba(22,163,74,.3)', whiteSpace: 'nowrap' }}>
          <i className="fa-solid fa-plus" /> Add Product
        </button>

        {/* Filters */}
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
          {filterBtns.map(({ key, label, icon, iconColor }) => (
            <button key={key} onClick={() => setFilter(key)}
              style={{
                padding: '7px 13px', borderRadius: '8px', cursor: 'pointer',
                border: `1px solid ${filter === key ? '#16a34a' : '#e2e8f0'}`,
                background: filter === key ? '#16a34a' : '#f5f7fa',
                color: filter === key ? '#fff' : '#64748b',
                fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12.5px', fontWeight: filter === key ? 600 : 500,
                transition: 'all .18s', whiteSpace: 'nowrap',
              }}
            >
              <i className={`fa-solid fa-${icon}`} style={{ fontSize: '11px', marginRight: '4px', color: filter === key ? '#fff' : iconColor || 'inherit' }} />
              {label}
            </button>
          ))}
        </div>

        {/* View toggle */}
        <div style={{ display: 'flex', gap: '2px', background: '#f5f7fa', padding: '3px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
          {[{ v: 'grid', icon: 'grip' }, { v: 'list', icon: 'list' }].map(({ v, icon }) => (
            <button key={v} onClick={() => setView(v)}
              style={{
                padding: '6px 10px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '13px',
                background: view === v ? '#fff' : 'none',
                color: view === v ? '#16a34a' : '#94a3b8',
                boxShadow: view === v ? '0 1px 3px rgba(0,0,0,.1)' : 'none',
                transition: 'all .18s',
              }}
            >
              <i className={`fa-solid fa-${icon}`} />
            </button>
          ))}
        </div>
      </div>

      {/* Products Section */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px 22px', boxShadow: '0 1px 3px rgba(0,0,0,0.07)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, fontSize: '15px' }}>All Products</div>
            <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>Showing {filtered.length} product{filtered.length !== 1 ? 's' : ''}</div>
          </div>
          <select value={sort} onChange={e => setSort(e.target.value)}
            style={{ padding: '7px 12px', border: '1px solid #e2e8f0', borderRadius: '8px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12px', color: '#1e293b', background: '#f5f7fa', outline: 'none', cursor: 'pointer' }}>
            <option value="name">Sort: Name A–Z</option>
            <option value="price-h">Price: High–Low</option>
            <option value="price-l">Price: Low–High</option>
            <option value="stock-l">Stock: Low First</option>
          </select>
        </div>

        {view === 'grid' ? (
          filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '50px 20px', color: '#94a3b8' }}>
              <i className="fa-solid fa-box-open" style={{ fontSize: '44px', marginBottom: '12px', display: 'block', opacity: .4 }} />
              No products found
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '14px' }} className="pm-grid">
              {pageItems.map(p => (
                <ProductCard key={p.id} product={p} onEdit={setEditProduct} onDelete={handleDelete} />
              ))}
            </div>
          )
        ) : (
          <TableView products={pageItems} onEdit={setEditProduct} onDelete={handleDelete} />
        )}

        <Pagination page={page} totalPages={totalPages} total={filtered.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </div>

      <div style={{ textAlign: 'center', padding: '14px 0 4px', color: '#94a3b8', fontSize: '12px' }}>
        WholesalePro Management System © 2026
      </div>

      <AddModal isOpen={showAdd} onClose={() => setShowAdd(false)} onAdd={handleAdd} isLoading={isCreating} />
      <EditModal isOpen={!!editProduct} onClose={() => setEditProduct(null)} product={editProduct} onSave={handleSave} isLoading={isUpdating} />

      <style>{`
        @media(max-width:1100px){
          .pm-stats{ grid-template-columns: repeat(2,1fr) !important; }
          .pm-value-stats{ grid-template-columns: 1fr !important; }
        }
        @media(max-width:768px){
          .pm-stats{ grid-template-columns: 1fr 1fr !important; gap: 10px !important; }
          .pm-value-stats{ grid-template-columns: 1fr !important; gap: 10px !important; }
          .pm-grid{ grid-template-columns: repeat(2,1fr) !important; gap: 10px !important; }
          .pm-header-row{ flex-direction: column !important; align-items: flex-start !important; }
          .pm-search-row{ flex-wrap: wrap !important; }
          .pm-search-row > div:first-child { min-width: 100% !important; }
        }
        @media(max-width:480px){
          .pm-grid{ grid-template-columns: repeat(2,1fr) !important; gap: 8px !important; }
          .pm-stats{ grid-template-columns: 1fr 1fr !important; }
        }
        @media(max-width:360px){
          .pm-grid{ grid-template-columns: 1fr !important; }
        }
        .pm-grid > div { min-width: 0; max-width: 100%; box-sizing: border-box; }
      `}</style>
    </div>
  )
}
