import { useMemo, useState, useEffect } from 'react'
import { toast } from 'react-toastify'
import { confirmToast } from '../../utils/confirmToast'
import Pagination from '../../components/ui/Pagination'
import { loadExpenses, saveExpenses } from '../../utils/expenseStats'

const EXPENSE_PAGE_SIZE = 15

const ACCENT = '#16a34a'
const ACCENT2 = '#6366f1'

const CATEGORIES = [
  { key: 'rent',        label: 'Rent',            icon: 'house',            color: '#15803d', bg: '#dcfce7' },
  { key: 'salary',      label: 'Salary',          icon: 'user-tie',         color: '#6d28d9', bg: '#ede9fe' },
  { key: 'utility',     label: 'Utility Bills',   icon: 'bolt',             color: '#b45309', bg: '#fef9c3' },
  { key: 'transport',   label: 'Transport',       icon: 'truck',            color: '#0f766e', bg: '#ccfbf1' },
  { key: 'maintenance', label: 'Maintenance',     icon: 'screwdriver-wrench', color: '#be185d', bg: '#fce7f3' },
  { key: 'supplies',    label: 'Supplies',        icon: 'boxes-stacked',    color: '#4338ca', bg: '#e0e7ff' },
  { key: 'misc',        label: 'Miscellaneous',   icon: 'ellipsis',         color: '#64748b', bg: '#f1f5f9' },
]
const catInfo = key => CATEGORIES.find(c => c.key === key) || CATEGORIES[CATEGORIES.length - 1]

const fmt = n => '₨' + (Number(n) || 0).toLocaleString('en-PK')
const todayISO = () => new Date().toISOString().slice(0, 10)

function isWithinFilter(exp, filter) {
  if (filter === 'all') return true
  const d = new Date(exp.date)
  const now = new Date()
  if (filter === 'today') {
    return d.toDateString() === now.toDateString()
  }
  if (filter === 'week') {
    const start = new Date(now); start.setDate(now.getDate() - now.getDay())
    start.setHours(0, 0, 0, 0)
    return d >= start
  }
  if (filter === 'month') {
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
  }
  if (filter === 'year') {
    return d.getFullYear() === now.getFullYear()
  }
  return true
}

const inputStyle = {
  width: '100%', padding: '10px 13px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
  fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
  background: '#f5f7fa', outline: 'none', boxSizing: 'border-box',
}
const labelStyle = { fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'block' }

/* ─── Stat Box ─── */
function StatBox({ icon, label, value, color, bg }) {
  return (
    <div style={{
      background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px',
      padding: '13px 16px',
      boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)', transition: 'all .2s',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,.1)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', color }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '20px', color: '#1e293b', lineHeight: 1 }}>{value}</div>
    </div>
  )
}

/* ─── Add / Edit Expense Form (modal) ─── */
function ExpenseFormModal({ initial, onClose, onSave }) {
  const [title, setTitle] = useState(initial?.title || '')
  const [category, setCategory] = useState(initial?.category || CATEGORIES[0].key)
  const [amount, setAmount] = useState(initial?.amount ?? '')
  const [date, setDate] = useState(initial?.date || todayISO())
  const [notes, setNotes] = useState(initial?.notes || '')
  const [err, setErr] = useState('')

  function handleSubmit() {
    if (!title.trim()) { setErr('Expense ka title likhein.'); return }
    const amt = parseFloat(amount)
    if (!amt || amt <= 0) { setErr('Sahi amount darj karein.'); return }
    if (!date) { setErr('Date select karein.'); return }
    onSave({
      id: initial?.id || Date.now(),
      title: title.trim(),
      category,
      amount: amt,
      date,
      notes: notes.trim(),
    })
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '460px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.25)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 22px', borderBottom: '1px solid #e2e8f0' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', color: '#1e293b' }}>
            <i className="fa-solid fa-receipt" style={{ marginRight: '8px', color: ACCENT2 }} />
            {initial ? 'Edit Expense' : 'Add Expense'}
          </div>
          <button onClick={onClose} style={{ width: '32px', height: '32px', borderRadius: '8px', border: 'none', background: '#f1f5f9', color: '#64748b', cursor: 'pointer' }}>
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        <div style={{ padding: '20px 22px' }}>
          {err && (
            <div style={{ background: '#fee2e2', color: '#dc2626', padding: '9px 13px', borderRadius: '8px', fontSize: '12.5px', marginBottom: '14px', fontWeight: 600 }}>
              <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }} />{err}
            </div>
          )}

          <div style={{ marginBottom: '14px' }}>
            <label style={labelStyle}>Expense Title</label>
            <input style={inputStyle} type="text" placeholder="e.g. Shop Rent - August" value={title} onChange={e => setTitle(e.target.value)} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>Category</label>
              <select style={{ ...inputStyle, cursor: 'pointer' }} value={category} onChange={e => setCategory(e.target.value)}>
                {CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Amount (₨)</label>
              <input style={inputStyle} type="number" min="0" placeholder="0" value={amount} onChange={e => setAmount(e.target.value)} />
            </div>
          </div>

          <div style={{ marginBottom: '14px' }}>
            <label style={labelStyle}>Date</label>
            <input style={inputStyle} type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>

          <div style={{ marginBottom: '18px' }}>
            <label style={labelStyle}>Notes (Optional)</label>
            <textarea style={{ ...inputStyle, minHeight: '70px', resize: 'vertical', fontFamily: "'Plus Jakarta Sans',sans-serif" }} placeholder="Additional details..." value={notes} onChange={e => setNotes(e.target.value)} />
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={onClose} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: '1.5px solid #e2e8f0', background: '#fff', color: '#64748b', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
              Cancel
            </button>
            <button onClick={handleSubmit} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', background: ACCENT2, color: '#fff', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
              <i className="fa-solid fa-check" style={{ marginRight: '6px' }} />
              {initial ? 'Save Changes' : 'Add Expense'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ─── Main: Expense Management Page ─── */
export default function ExpenseManagement() {
  const [expenses, setExpenses] = useState(loadExpenses())
  const [search, setSearch] = useState('')
  const [dayFilter, setDayFilter] = useState('all')
  const [catFilter, setCatFilter] = useState('all')
  const [modal, setModal] = useState(null) // null | 'new' | expense object being edited
  const [page, setPage] = useState(1)

  function persist(next) {
    setExpenses(next)
    saveExpenses(next)
  }

  function handleSave(exp) {
    const exists = expenses.some(e => e.id === exp.id)
    const next = exists ? expenses.map(e => e.id === exp.id ? exp : e) : [exp, ...expenses]
    persist(next)
    setModal(null)
    toast.success(exists ? 'Expense update ho gaya.' : 'Expense add ho gaya.')
  }

  async function handleDelete(exp) {
    const ok = await confirmToast(`"${exp.title}" expense delete karna chahte hain?`)
    if (!ok) return
    persist(expenses.filter(e => e.id !== exp.id))
    toast.success('Expense delete ho gaya.')
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return expenses
      .filter(e => isWithinFilter(e, dayFilter))
      .filter(e => catFilter === 'all' || e.category === catFilter)
      .filter(e => !q || e.title.toLowerCase().includes(q) || (e.notes || '').toLowerCase().includes(q))
      .slice()
      .sort((a, b) => new Date(b.date) - new Date(a.date))
  }, [expenses, search, dayFilter, catFilter])

  useEffect(() => { setPage(1) }, [search, dayFilter, catFilter])
  const expTotalPages = Math.max(1, Math.ceil(filtered.length / EXPENSE_PAGE_SIZE))
  const pagedExpenses = filtered.slice((page - 1) * EXPENSE_PAGE_SIZE, page * EXPENSE_PAGE_SIZE)

  const totalAll = expenses.reduce((s, e) => s + e.amount, 0)
  const totalToday = expenses.filter(e => isWithinFilter(e, 'today')).reduce((s, e) => s + e.amount, 0)
  const totalMonth = expenses.filter(e => isWithinFilter(e, 'month')).reduce((s, e) => s + e.amount, 0)
  const totalFiltered = filtered.reduce((s, e) => s + e.amount, 0)

  const selStyle = {
    padding: '9px 13px', border: '1.5px solid #e2e8f0', borderRadius: '10px',
    fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
    background: '#fff', outline: 'none', cursor: 'pointer',
  }

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '22px', display: 'flex', alignItems: 'center', gap: '10px', color: '#1e293b' }}>
            <i className="fa-solid fa-receipt" style={{ color: ACCENT2 }} />
            Expense Management
          </div>
          <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Apne business ke rozana kharche track karein</div>
        </div>
        <button onClick={() => setModal('new')} style={{
          display: 'flex', alignItems: 'center', gap: '8px',
          background: ACCENT2, color: '#fff', border: 'none',
          padding: '11px 20px', borderRadius: '10px',
          fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700,
          cursor: 'pointer', boxShadow: '0 4px 12px rgba(99,102,241,.3)',
        }}>
          <i className="fa-solid fa-plus" /> Add Expense
        </button>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '14px', marginBottom: '20px' }}>
        <StatBox icon="calendar-day"      label="Today"          value={fmt(totalToday)} color="#16a34a" bg="#dcfce7" />
        <StatBox icon="calendar-days"     label="This Month"     value={fmt(totalMonth)} color="#6d28d9" bg="#ede9fe" />
        <StatBox icon="sack-dollar"       label="All Time Total" value={fmt(totalAll)}   color="#16a34a" bg="#dcfce7" />
        <StatBox icon="receipt"           label="Total Entries"  value={expenses.length} color="#b45309" bg="#fef9c3" />
      </div>

      {/* Toolbar */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '13px 16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '18px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
          <input
            type="text"
            placeholder="Search by title or notes..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', padding: '9px 12px 9px 36px', border: '1.5px solid #e2e8f0', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', background: '#f8fafc', color: '#1e293b', outline: 'none' }}
          />
        </div>
        <select value={catFilter} onChange={e => setCatFilter(e.target.value)} style={selStyle}>
          <option value="all">All Categories</option>
          {CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <select value={dayFilter} onChange={e => setDayFilter(e.target.value)} style={selStyle}>
          <option value="all">All Time</option>
          <option value="today">Today</option>
          <option value="week">This Week</option>
          <option value="month">This Month</option>
          <option value="year">This Year</option>
        </select>
      </div>

      <div style={{ fontSize: '12.5px', color: '#94a3b8', marginBottom: '14px' }}>
        Showing <strong style={{ color: '#1e293b' }}>{filtered.length}</strong> expense{filtered.length !== 1 ? 's' : ''} · Total: <strong style={{ color: '#1e293b' }}>{fmt(totalFiltered)}</strong>
      </div>

      {filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8', background: '#fff', borderRadius: '16px', border: '1.5px dashed #e2e8f0' }}>
          <i className="fa-solid fa-receipt" style={{ fontSize: '48px', marginBottom: '14px', display: 'block', opacity: .3 }} />
          <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '6px', color: '#64748b' }}>No expenses found</div>
          <div style={{ fontSize: '13px' }}>"Add Expense" par click kar ke apna pehla kharcha darj karein</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
          {pagedExpenses.map(exp => {
            const cat = catInfo(exp.category)
            return (
              <div key={exp.id} style={{
                background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '12px',
                padding: '13px 16px', display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap',
                boxShadow: '0 1px 3px rgba(0,0,0,.05)', transition: 'all .2s',
              }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = '#c7d2fe'; e.currentTarget.style.boxShadow = '0 6px 18px rgba(0,0,0,.08)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.05)' }}
              >
                <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: cat.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <i className={`fa-solid fa-${cat.icon}`} style={{ color: cat.color, fontSize: '14px' }} />
                </div>

                <div style={{ minWidth: '160px', flex: '1 1 160px' }}>
                  <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, fontSize: '14px', color: '#1e293b' }}>{exp.title}</div>
                  <div style={{ fontSize: '11px', color: '#94a3b8' }}>{new Date(exp.date).toLocaleDateString('en-GB')}</div>
                </div>

                <span style={{ padding: '4px 11px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, background: cat.bg, color: cat.color, whiteSpace: 'nowrap' }}>
                  {cat.label}
                </span>

                {exp.notes && (
                  <div style={{ fontSize: '11.5px', color: '#94a3b8', flex: '1 1 140px', minWidth: '100px', fontStyle: 'italic' }}>
                    {exp.notes}
                  </div>
                )}

                <div style={{ minWidth: '100px', textAlign: 'right' }}>
                  <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 900, fontSize: '15px', color: '#dc2626' }}>-{fmt(exp.amount)}</div>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                  <button onClick={() => setModal(exp)} title="Edit" style={{ width: '32px', height: '32px', borderRadius: '9px', border: 'none', background: '#dcfce7', color: '#15803d', cursor: 'pointer' }}>
                    <i className="fa-solid fa-pen-to-square" style={{ fontSize: '12px' }} />
                  </button>
                  <button onClick={() => handleDelete(exp)} title="Delete" style={{ width: '32px', height: '32px', borderRadius: '9px', border: 'none', background: '#fee2e2', color: '#dc2626', cursor: 'pointer' }}>
                    <i className="fa-solid fa-trash" style={{ fontSize: '12px' }} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Pagination page={page} totalPages={expTotalPages} total={filtered.length} pageSize={EXPENSE_PAGE_SIZE} onPageChange={setPage} />

      {modal && (
        <ExpenseFormModal
          initial={modal === 'new' ? null : modal}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}
    </div>
  )
}
