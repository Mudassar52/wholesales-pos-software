import { useState, useMemo, useCallback, useEffect } from 'react'
import { useOutletContext, useParams, useNavigate } from 'react-router-dom'
import { buildInvoiceHTML } from './InvoiceSystem'
import Pagination from '../../components/ui/Pagination'

const UDHAR_PAGE_SIZE = 15
const UDHAR_ENTRIES_PAGE_SIZE = 14
import {
  useGetShopsQuery,
  useCreateShopMutation,
  useUpdateShopMutation,
  useDeleteShopMutation,
} from '../../store/slices/shopsApiSlice';
import {
  useGetUdharQuery,
  useCreateUdharMutation,
  useUpdateUdharMutation,
  useDeleteUdharMutation,
} from '../../store/slices/udharApiSlice';
import { useGetProductsQuery } from '../../store/slices/productsApiSlice';

/* ══════════════════════════════════════
   INITIAL DATA
══════════════════════════════════════ */

/* ══════════════════════════════════════
   HELPERS
══════════════════════════════════════ */
const fmt = n => '₨ ' + Number(n || 0).toLocaleString('en-PK')
const todayStr = () => new Date().toISOString().split('T')[0]

export function getLedger(ledger, shopId) {
  return ledger.find(l => String(l.shopId) === String(shopId))?.entries || []
}
export function getBalance(ledger, shopId) {
  return getLedger(ledger, shopId).reduce((s, e) => s + e.udharAmt, 0)
}
// Total Given = full invoice total (total field), not just the udharAmt remainder
function getTotalGiven(ledger, shopId) {
  return getLedger(ledger, shopId).filter(e => e.type === 'udhar').reduce((s, e) => s + (e.total || e.udharAmt || 0), 0)
}
// Total Received = advance paid at order time + all subsequent payment entries
function getTotalReceived(ledger, shopId) {
  const advPaid = getLedger(ledger, shopId).filter(e => e.type === 'udhar').reduce((s, e) => s + (e.advance || 0), 0)
  const payments = getLedger(ledger, shopId).filter(e => e.type === 'payment').reduce((s, e) => s + Math.abs(e.udharAmt), 0)
  return advPaid + payments
}
// Keep these for backward compat
function getTotalUdhar(ledger, shopId) { return getTotalGiven(ledger, shopId) }
function getTotalPayment(ledger, shopId) { return getTotalReceived(ledger, shopId) }

// Payments that were recorded specifically against one udhar invoice (entry)
function getPaidForEntry(ledger, shopId, entryId) {
  if (!entryId) return 0
  return getLedger(ledger, shopId)
    .filter(e => e.type === 'payment' && e.relatedEntryId && String(e.relatedEntryId) === String(entryId))
    .reduce((s, e) => s + Math.abs(e.udharAmt), 0)
}
// Remaining balance still owed on one specific udhar invoice
export function getRemainingForEntry(ledger, shopId, entry) {
  if (!entry || entry.type !== 'udhar') return 0
  const total    = entry.total || entry.udharAmt || 0
  const advance  = entry.advance || 0
  const paidMore = getPaidForEntry(ledger, shopId, entry._id || entry.id)
  return Math.max(0, total - advance - paidMore)
}

// Groups raw /udhar API rows into per-shop ledgers: [{ shopId, entries: [...] }]
export function groupLedger(dbLedger) {
  const grouped = {}
  ;(dbLedger || []).forEach(entry => {
    const cId = entry.customerId
    if (!grouped[cId]) {
      grouped[cId] = { shopId: cId, entries: [] }
    }
    grouped[cId].entries.push({
      id: entry.id,
      _id: entry._id,
      date: entry.date,
      type: entry.type,
      desc: entry.desc,
      products: entry.products || [],
      total: entry.total || 0,
      advance: entry.advance || 0,
      udharAmt: entry.udharAmt,
      relatedEntryId: entry.relatedEntryId || null,
    })
  })
  return Object.values(grouped)
}

/* ══════════════════════════════════════
   REUSABLE UI
══════════════════════════════════════ */
const WARN    = '#16a34a'
const SUCCESS = '#10b981'
const DANGER  = '#ef4444'
const ACCENT  = '#16a34a'
const ACCENT2 = '#6366f1'

const inputSt = {
  width: '100%', padding: '10px 13px',
  border: '1.5px solid #e2e8f0', borderRadius: '9px',
  fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px',
  color: '#1e293b', background: '#f5f7fa', outline: 'none', transition: 'border-color .2s',
}
const focIn  = e => { e.target.style.borderColor = WARN;    e.target.style.background = '#fff'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)' }
const focOut = e => { e.target.style.borderColor = '#e2e8f0'; e.target.style.background = '#f5f7fa'; e.target.style.boxShadow = 'none' }

function Btn({ children, onClick, bg, color, shadow, hoverBg, style = {}, ...rest }) {
  return (
    <button onClick={onClick} style={{
      display: 'inline-flex', alignItems: 'center', gap: '6px',
      border: 'none', borderRadius: '9px', cursor: 'pointer',
      fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700,
      transition: 'all .2s', background: bg, color, boxShadow: shadow || 'none',
      ...style,
    }}
      onMouseEnter={e => { if (hoverBg) e.currentTarget.style.background = hoverBg; e.currentTarget.style.transform = 'translateY(-1px)' }}
      onMouseLeave={e => { if (hoverBg) e.currentTarget.style.background = bg; e.currentTarget.style.transform = '' }}
      {...rest}
    >{children}</button>
  )
}

function MLabel({ icon, children }) {
  return (
    <label style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'flex', alignItems: 'center', gap: '5px' }}>
      <i className={`fa-solid fa-${icon}`} />{children}
    </label>
  )
}

function Modal({ show, onClose, maxWidth = 520, children }) {
  if (!show) return null
  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)',
      backdropFilter: 'blur(4px)', zIndex: 2000,
      display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: '20px', overflowY: 'auto',
    }}>
      <div style={{
        background: '#fff', borderRadius: '16px', padding: '26px',
        width: '100%', maxWidth, margin: 'auto',
        boxShadow: '0 24px 64px rgba(0,0,0,.18)',
        animation: 'udharMIn .22s ease',
      }}>
        <style>{`@keyframes udharMIn{from{opacity:0;transform:scale(.95) translateY(10px);}to{opacity:1;transform:scale(1) translateY(0);}}`}</style>
        {children}
      </div>
    </div>
  )
}

function ModalHeader({ title, sub, onClose }) {
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '19px' }}>{title}</div>
        <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '18px', padding: '4px', borderRadius: '6px' }}
          onMouseEnter={e => { e.currentTarget.style.background = '#f5f7fa'; e.currentTarget.style.color = '#1e293b' }}
          onMouseLeave={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = '#94a3b8' }}>
          <i className="fa-solid fa-xmark" />
        </button>
      </div>
      {sub && <div style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '18px' }}>{sub}</div>}
    </>
  )
}

/* ══════════════════════════════════════
   STAT CARD
══════════════════════════════════════ */
function StatCard({ borderColor, iconBg, iconColor, icon, bgIcon, bgIconColor, label, value, sub }) {
  return (
    <div style={{
      background: '#fff', border: '1px solid #e2e8f0',
      borderRadius: '14px',
      padding: '13px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)',
      transition: 'transform .2s,box-shadow .2s', cursor: 'default',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,.1)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <div style={{ width: '34px', height: '34px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', background: iconBg, color: iconColor }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
        <i className={`fa-solid fa-${bgIcon}`} style={{ color: bgIconColor, fontSize: '14px', opacity: .3 }} />
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '20px', fontWeight: 900, lineHeight: 1, letterSpacing: '-.5px', color: borderColor }}>{value}</div>
      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{sub}</div>
    </div>
  )
}

/* ══════════════════════════════════════
   CUSTOMER CARD (List View)
══════════════════════════════════════ */
function CustomerCard({ shop, ledger, onView, onPay, onUdhar, onEdit, onDelete }) {
  const baki    = getBalance(ledger, shop.id)
  const cleared = baki <= 0
  const initial = shop.shopName.charAt(0).toUpperCase()

  return (
    <div onClick={() => onView(shop.id)} style={{
      background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px',
      overflow: 'hidden', cursor: 'pointer', transition: 'all .22s',
      boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = '0 8px 28px rgba(0,0,0,.1)'; e.currentTarget.style.borderColor = '#cbd5e1' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)'; e.currentTarget.style.borderColor = '#e2e8f0' }}
    >
      {/* Color Strip */}
      <div style={{ height: '4px', background: cleared ? SUCCESS : DANGER }} />

      <div style={{ padding: '16px' }}>
        {/* Head */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', marginBottom: '12px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: '12px', background: 'linear-gradient(135deg,#dcfce7,#fee2e2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '19px', fontWeight: 900, color: WARN, flexShrink: 0 }}>
            {initial}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', color: '#1e293b', marginBottom: '2px' }}>{shop.shopName}</div>
            <div style={{ fontSize: '12.5px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <i className="fa-solid fa-user" style={{ fontSize: '10px' }} />{shop.ownerName}
              {shop.phone && <><span style={{ opacity: .4 }}>&nbsp;·&nbsp;</span>
                <a href={`tel:${shop.phone}`} onClick={e => e.stopPropagation()} style={{ color: ACCENT, display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '12px' }}>
                  <i className="fa-solid fa-phone" style={{ fontSize: '10px' }} />{shop.phone}
                </a></>}
            </div>
          </div>
          <div style={{ padding: '4px 11px', borderRadius: '999px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12px', fontWeight: 800, flexShrink: 0, display: 'flex', alignItems: 'center', gap: '5px', background: cleared ? '#dcfce7' : '#fee2e2', color: cleared ? '#16a34a' : DANGER }}>
            <i className={`fa-solid fa-${cleared ? 'circle-check' : 'triangle-exclamation'}`} style={{ fontSize: '10px' }} />
            {cleared ? 'Cleared' : 'Due'}
          </div>
        </div>

        <div style={{ height: '1px', background: '#e2e8f0', margin: '10px 0' }} />

        {/* Actions */}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { label: 'Edit',  icon: 'pen-to-square',   bg: '#dcfce7', color: '#15803d', hoverBg: '#bbf7d0', fn: () => onEdit(shop.id)  },
            { label: 'Delete', icon: 'trash',          bg: '#fee2e2', color: '#dc2626', hoverBg: '#fecaca', fn: () => onDelete(shop.id) },
          ].map(({ label, icon, bg, color, hoverBg, fn }) => (
            <button key={label} onClick={e => { e.stopPropagation(); fn() }} style={{
              display: 'flex', alignItems: 'center', gap: '4px',
              padding: '7px 12px', borderRadius: '8px', border: 'none',
              fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12px', fontWeight: 600,
              cursor: 'pointer', background: bg, color, transition: 'all .18s', whiteSpace: 'nowrap',
            }}
              onMouseEnter={e => { e.currentTarget.style.background = hoverBg; e.currentTarget.style.transform = 'translateY(-1px)' }}
              onMouseLeave={e => { e.currentTarget.style.background = bg; e.currentTarget.style.transform = '' }}
            >
              <i className={`fa-solid fa-${icon}`} style={{ fontSize: '11px' }} /> {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ══════════════════════════════════════
   ENTRY CARD (Detail Ledger)
══════════════════════════════════════ */
function EntryCard({ entry, onEdit, onDelete, onView, onPayEntry, remainingForEntry = 0 }) {
  const isPay = entry.type === 'payment'
  return (
    <div style={{
      background: '#fff', border: `1.5px solid #e2e8f0`,
      borderLeft: `4px solid ${isPay ? SUCCESS : DANGER}`,
      borderRadius: '13px', overflow: 'hidden',
      boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)',
      transition: 'all .2s', height: '100%', display: 'flex', flexDirection: 'column',
    }}
      onMouseEnter={e => e.currentTarget.style.boxShadow = '0 4px 18px rgba(0,0,0,.09)'}
      onMouseLeave={e => e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)'}
    >
      {/* Top row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '14px 16px' }}>
        <div style={{ width: '40px', height: '40px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', flexShrink: 0, background: isPay ? '#d1fae5' : '#fee2e2', color: isPay ? SUCCESS : DANGER }}>
          <i className={`fa-solid fa-${isPay ? 'money-bill-wave' : 'hand-holding-dollar'}`} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#1e293b', marginBottom: '3px' }}>{entry.desc || '—'}</div>
          <div style={{ fontSize: '12px', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <i className="fa-regular fa-calendar" style={{ fontSize: '10px' }} />{entry.date}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '17px', fontWeight: 900, color: isPay ? SUCCESS : DANGER }}>
            {isPay ? '+ ' : '- '}{fmt(Math.abs(entry.udharAmt))}
          </div>
          <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '2px' }}>{isPay ? 'Payment' : 'Udhar'}</div>
        </div>
      </div>

      {/* Products */}
      {!isPay && entry.products && entry.products.length > 0 && (
        <div style={{ borderTop: '1px solid #e2e8f0' }}>
          {entry.products.map((p, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 16px', borderBottom: i < entry.products.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b' }}>{p.name}</div>
                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '1px' }}>Qty: {p.qty} &nbsp;×&nbsp; ₨ {Number(p.price).toLocaleString('en-PK')}</div>
              </div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 800, color: WARN }}>₨ {Number(p.qty * p.price).toLocaleString('en-PK')}</div>
            </div>
          ))}
        </div>
      )}

      {/* Bottom bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 16px', background: '#f5f7fa', borderTop: '1px solid #e2e8f0', flexWrap: 'wrap', gap: '8px', marginTop: 'auto' }}>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          {!isPay && entry.total > 0 ? (
            <>
              <span style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}><i className="fa-solid fa-receipt" />Bill: {fmt(entry.total)}</span>
              <span style={{ fontSize: '12px', color: SUCCESS, display: 'flex', alignItems: 'center', gap: '4px' }}><i className="fa-solid fa-circle-minus" />Advance: {fmt(entry.advance)}</span>
              <span style={{ fontSize: '12px', color: remainingForEntry > 0 ? DANGER : SUCCESS, display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                <i className={`fa-solid fa-${remainingForEntry > 0 ? 'triangle-exclamation' : 'circle-check'}`} />
                {remainingForEntry > 0 ? `Due: ${fmt(remainingForEntry)}` : 'Fully Paid'}
              </span>
            </>
          ) : (
            <span style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}><i className="fa-solid fa-check-circle" />Payment Recorded</span>
          )}
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          {!isPay && (
            <>
              <button onClick={() => onView(entry)} title="View Invoice" style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 10px', borderRadius: '7px', border: 'none', background: '#dcfce7', color: '#15803d', fontSize: '12px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Plus Jakarta Sans',sans-serif" }}
                onMouseEnter={e => e.currentTarget.style.background = '#fde68a'}
                onMouseLeave={e => e.currentTarget.style.background = '#dcfce7'}
              >
                <i className="fa-solid fa-eye" /> View
              </button>
              <button
                onClick={() => onPayEntry(entry)}
                disabled={remainingForEntry <= 0}
                title={remainingForEntry <= 0 ? 'Already fully paid' : 'Receive payment for this invoice'}
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 10px', borderRadius: '7px', border: 'none',
                  background: remainingForEntry <= 0 ? '#f1f5f9' : '#d1fae5',
                  color: remainingForEntry <= 0 ? '#94a3b8' : '#065f46',
                  fontSize: '12px', fontWeight: 600,
                  cursor: remainingForEntry <= 0 ? 'not-allowed' : 'pointer',
                  fontFamily: "'Plus Jakarta Sans',sans-serif",
                }}
                onMouseEnter={e => { if (remainingForEntry > 0) e.currentTarget.style.background = '#a7f3d0' }}
                onMouseLeave={e => { if (remainingForEntry > 0) e.currentTarget.style.background = '#d1fae5' }}
              >
                <i className="fa-solid fa-money-bill-wave" /> Pay
              </button>
              <button onClick={() => onEdit(entry._id || entry.id)} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 10px', borderRadius: '7px', border: 'none', background: '#dcfce7', color: '#15803d', fontSize: '12px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Plus Jakarta Sans',sans-serif" }}
                onMouseEnter={e => e.currentTarget.style.background = '#bbf7d0'}
                onMouseLeave={e => e.currentTarget.style.background = '#dcfce7'}
              >
                <i className="fa-solid fa-pen-to-square" /> Edit
              </button>
            </>
          )}
          <button onClick={() => onDelete(entry._id || entry.id)} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 10px', borderRadius: '7px', border: 'none', background: '#fee2e2', color: DANGER, fontSize: '12px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Plus Jakarta Sans',sans-serif" }}
            onMouseEnter={e => e.currentTarget.style.background = '#fecaca'}
            onMouseLeave={e => e.currentTarget.style.background = '#fee2e2'}
          >
            <i className="fa-solid fa-trash" />
          </button>
        </div>
      </div>
    </div>
  )
}

/* ══════════════════════════════════════
   PRODUCT ROW (inside Udhar modal)
══════════════════════════════════════ */
function ProductRow({ row, onChange, onDelete, productsList = [] }) {
  const handleSelect = e => {
    const selected = productsList.find(p => p.name === e.target.value)
    onChange({ ...row, name: e.target.value, price: selected ? selected.price : row.price })
  }
  return (
    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '8px' }}>
      <select value={row.name} onChange={handleSelect} style={{ ...inputSt, flex: 2, minWidth: 0, padding: '9px 10px' }} onFocus={focIn} onBlur={focOut}>
        <option value="">-- Product --</option>
        {productsList.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
      </select>
      <input type="number" placeholder="Qty" min="1" value={row.qty}
        onChange={e => onChange({ ...row, qty: e.target.value })}
        style={{ ...inputSt, width: '72px', padding: '9px 10px' }} onFocus={focIn} onBlur={focOut}
      />
      <input type="number" placeholder="Price" min="0" value={row.price}
        onChange={e => onChange({ ...row, price: e.target.value })}
        style={{ ...inputSt, width: '96px', padding: '9px 10px', background: 'rgba(22,163,74,.07)', borderColor: 'rgba(22,163,74,.3)', color: WARN, fontWeight: 700 }}
        onFocus={e => { e.target.style.borderColor = WARN; e.target.style.background = '#f0fdf4'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)' }}
        onBlur={e => { e.target.style.borderColor = 'rgba(22,163,74,.3)'; e.target.style.background = 'rgba(22,163,74,.07)'; e.target.style.boxShadow = 'none' }}
      />
      <button onClick={onDelete} style={{ width: '36px', height: '40px', flexShrink: 0, border: 'none', background: '#fee2e2', color: DANGER, borderRadius: '9px', cursor: 'pointer', fontSize: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        onMouseEnter={e => e.currentTarget.style.background = '#fecaca'}
        onMouseLeave={e => e.currentTarget.style.background = '#fee2e2'}
      >
        <i className="fa-solid fa-xmark" />
      </button>
    </div>
  )
}

/* ══════════════════════════════════════
   TOAST
══════════════════════════════════════ */
function Toast({ msg, show }) {
  return (
    <div style={{
      position: 'fixed', bottom: '24px', right: '24px',
      background: '#1e293b', color: '#fff', padding: '12px 18px',
      borderRadius: '12px', fontSize: '13.5px', fontWeight: 600,
      display: 'flex', alignItems: 'center', gap: '10px',
      boxShadow: '0 8px 30px rgba(0,0,0,.2)',
      transform: show ? 'translateY(0)' : 'translateY(80px)',
      opacity: show ? 1 : 0,
      transition: 'all .35s cubic-bezier(.34,1.56,.64,1)',
      zIndex: 9999, pointerEvents: 'none',
    }}>
      <i className="fa-solid fa-circle-check" style={{ color: SUCCESS }} />
      {msg}
    </div>
  )
}

/* ══════════════════════════════════════
   MAIN COMPONENT
══════════════════════════════════════ */
export default function UdharManagement() {
  const ctx = useOutletContext() || {}
  const sharedOrders = ctx.sharedOrders ?? []

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('pending')
  const [page, setPage] = useState(1)
  const [entriesPage, setEntriesPage] = useState(1)

  /* ── RTK Query ── */
  // search-filtered shops (backend handles text search)
  const { data: dbShops = [], isLoading: isLoadingShops } = useGetShopsQuery({ search })
  // all shops for summary totals (unaffected by search)
  const { data: allDbShops = [] } = useGetShopsQuery({})
  const { data: dbLedger = [], isLoading: isLoadingLedger } = useGetUdharQuery()
  const { data: dbProducts = [], isLoading: isLoadingProducts } = useGetProductsQuery({})

  const [createShop] = useCreateShopMutation()
  const [updateShop] = useUpdateShopMutation()
  const [deleteShop] = useDeleteShopMutation()

  const [createUdhar] = useCreateUdharMutation()
  const [updateUdhar] = useUpdateUdharMutation()
  const [deleteUdhar] = useDeleteUdharMutation()

  /* ── Derived Mapped State ── */
  const mapShop = s => ({ id: s.id, _id: s._id, shopName: s.name, ownerName: s.owner, phone: s.phone, status: s.status })

  // search-filtered shops (for the list)
  const shops = useMemo(() => dbShops.filter(s => s && s.id && s.name).map(mapShop), [dbShops])
  // all shops (for summary totals — not affected by search filter)
  const allShops = useMemo(() => allDbShops.map(mapShop), [allDbShops])

  const [udharPriceMode, setUdharPriceMode] = useState('retail') // 'retail' | 'wholesale'

  const productsList = useMemo(() => {
    return dbProducts.map(p => ({
      name: p.name,
      price: (udharPriceMode === 'wholesale' && p.wholesale > 0) ? p.wholesale : p.selling,
    }))
  }, [dbProducts, udharPriceMode])

  const ledger = useMemo(() => groupLedger(dbLedger), [dbLedger])

  // Sync Udaar orders from admin order panel into ledger
  useEffect(() => {
    const udaarOrders = sharedOrders.filter(o => o.payment === 'Udaar')
    if (udaarOrders.length === 0 || isLoadingShops || isLoadingLedger || isLoadingProducts) return

    udaarOrders.forEach(order => {
      const shopKey = order.shop || order.shopName || ''
      const shopRef = dbShops.find(s => s.name.toLowerCase() === shopKey.toLowerCase())
      if (!shopRef) return

      const entryId = 'sync_' + order.id
      const alreadyHas = dbLedger.some(e => e.id === entryId)
      if (alreadyHas) return

      const total = order.products ? order.products.reduce((s, p) => s + p.qty * p.price, 0) : (order.total || 0)
      const advAmt = order.advance || 0
      const baki = Math.max(0, total - advAmt)
      if (baki <= 0) return

      const formattedDate = order.date ? order.date.replace(/(\d+) (\w+) (\d+)/, '$3-$2-$1').replace(/Jan/,'01').replace(/Feb/,'02').replace(/Mar/,'03').replace(/Apr/,'04').replace(/May/,'05').replace(/Jun/,'06').replace(/Jul/,'07').replace(/Aug/,'08').replace(/Sep/,'09').replace(/Oct/,'10').replace(/Nov/,'11').replace(/Dec/,'12') : todayStr()

      createUdhar({
        id: entryId,
        customerId: shopRef.id,
        date: formattedDate,
        type: 'udhar',
        desc: 'Order ' + order.id + (order.salesman ? ' — ' + order.salesman : ''),
        products: order.products ? order.products.map(p => ({ name: p.name, qty: p.qty, price: p.price })) : [],
        total,
        advance: advAmt,
        udharAmt: baki,
      })
    })
  }, [sharedOrders, dbShops, dbLedger, isLoadingShops, isLoadingLedger, isLoadingProducts, createUdhar])

  const { shopId: routeShopId } = useParams()
  const navigate = useNavigate()
  const view  = routeShopId ? 'detail' : 'list' // 'list' | 'detail' — driven by the URL
  const selId = routeShopId || null              // selected shop id (from the route)
  const setView = (v) => { if (v === 'list') navigate('/udhar') }
  const setSelId = (id) => { navigate(id ? `/udhar/${id}` : '/udhar') }

  // Toast
  const [toast, setToast]   = useState({ show: false, msg: '' })

  // Customer Modal
  const [custModal, setCustModal] = useState(false)
  const [custEdit,  setCustEdit]  = useState(null)
  const [custForm,  setCustForm]  = useState({ shopName: '', ownerName: '', phone: '' })
  const [custErr,   setCustErr]   = useState('')

  // Udhar Modal
  const [udharModal,   setUdharModal]   = useState(false)
  const [udharShopId,  setUdharShopId]  = useState(null)
  const [editEntryId,  setEditEntryId]  = useState(null)
  const [udharForm,    setUdharForm]    = useState({ date: todayStr(), desc: '', advance: '0' })
  const [prodRows,     setProdRows]     = useState([{ name: '', qty: 1, price: '' }])
  const handleUdharPriceModeChange = (mode) => {
    setUdharPriceMode(mode)
    setProdRows(prev => prev.map(row => {
      if (!row.name) return row
      const prod = dbProducts.find(p => p.name === row.name)
      if (!prod) return row
      return { ...row, price: (mode === 'wholesale' && prod.wholesale > 0) ? prod.wholesale : prod.selling }
    }))
  }

  // Payment Modal
  const [payModal, setPayModal] = useState(false)
  const [payShopId,setPayShopId]= useState(null)
  const [payEntryId, setPayEntryId] = useState(null)
  const [payForm,  setPayForm]  = useState({ date: todayStr(), amount: '', note: '' })

  // Old Udhar Modal (add a previous/old outstanding balance — date + amount)
  const [oldUdharModal,  setOldUdharModal]  = useState(false)
  const [oldUdharShopId, setOldUdharShopId] = useState(null)
  const [oldUdharForm,   setOldUdharForm]   = useState({ date: todayStr(), amount: '', desc: '' })

  /* ── Helpers ── */
  const showToast = useCallback(msg => {
    setToast({ show: true, msg })
    setTimeout(() => setToast({ show: false, msg: '' }), 3000)
  }, [])

  const ensureLedger = useCallback((sId, prev) => {
    if (prev.find(l => l.shopId === sId)) return prev
    return [...prev, { shopId: sId, entries: [] }]
  }, [])

  /* ── SUMMARY TOTALS (always from all shops, ignoring search) ── */
  const sumDiya  = allShops.reduce((s, sh) => s + getTotalGiven(ledger, sh.id), 0)
  const sumWapas = allShops.reduce((s, sh) => s + getTotalReceived(ledger, sh.id), 0)
  const sumBaki  = allShops.reduce((s, sh) => s + Math.max(0, getBalance(ledger, sh.id)), 0)

  /* ── Filtered list (balance filter only — search is already done by backend) ── */
  const filtered = useMemo(() => {
    return shops.filter(sh => {
      const bal = getBalance(ledger, sh.id)
      if (filter === 'pending') return bal > 0
      if (filter === 'cleared') return bal <= 0
      return true
    })
  }, [shops, ledger, filter])

  useEffect(() => { setPage(1) }, [search, filter])
  const udharTotalPages = Math.max(1, Math.ceil(filtered.length / UDHAR_PAGE_SIZE))
  const pagedShopsList = filtered.slice((page - 1) * UDHAR_PAGE_SIZE, page * UDHAR_PAGE_SIZE)

  /* ── Detail shop ── */
  const detailShop = selId ? shops.find(s => String(s.id) === String(selId)) : null
  const detailEntries = selId ? [...(getLedger(ledger, selId))].reverse() : []

  useEffect(() => { setEntriesPage(1) }, [selId])
  const entriesTotalPages = Math.max(1, Math.ceil(detailEntries.length / UDHAR_ENTRIES_PAGE_SIZE))
  const pagedDetailEntries = detailEntries.slice((entriesPage - 1) * UDHAR_ENTRIES_PAGE_SIZE, entriesPage * UDHAR_ENTRIES_PAGE_SIZE)

  function pickExistingShopForUdhar(shopId) {
    if (!shopId) return
    setCustModal(false)
    setSelId(shopId)
  }

  /* ══ CUSTOMER HANDLERS ══ */
  function openAddCustomer() {
    setCustEdit(null)
    setCustForm({ shopName: '', ownerName: '', phone: '' })
    setCustErr('')
    setCustModal(true)
  }
  function openEditCustomer(shopId) {
    const sh = shops.find(s => String(s.id) === String(shopId))
    setCustEdit(shopId)
    setCustForm({ shopName: sh.shopName, ownerName: sh.ownerName, phone: sh.phone || '' })
    setCustErr('')
    setCustModal(true)
  }
  function saveCustomer() {
    const { shopName, ownerName, phone } = custForm
    if (!shopName.trim() || !ownerName.trim()) { setCustErr('Shop name aur owner name zaroor bharo!'); return }
    setCustErr('')
    if (custEdit) {
      const originalShop = shops.find(s => s.id === custEdit)
      updateShop({ id: originalShop._id || custEdit, name: shopName.trim(), owner: ownerName.trim(), phone: phone.trim() })
        .unwrap()
        .then(() => {
          showToast('Customer updated!')
          setCustModal(false)
        })
        .catch(err => {
          setCustErr(err?.data?.message || 'Update failed')
        })
    } else {
      createShop({ name: shopName.trim(), owner: ownerName.trim(), phone: phone.trim() })
        .unwrap()
        .then(() => {
          showToast('Customer added!')
          setCustModal(false)
        })
        .catch(err => {
          setCustErr(err?.data?.message || 'Creation failed')
        })
    }
  }
  function deleteCustomer(shopId) {
    const sh = shops.find(s => String(s.id) === String(shopId))
    if (!confirm(`Delete "${sh?.shopName}" and all their ledger data?`)) return
    deleteShop(sh._id || shopId)
      .unwrap()
      .then(() => {
        const entriesToDelete = dbLedger.filter(e => String(e.customerId) === String(shopId))
        entriesToDelete.forEach(e => {
          deleteUdhar(e._id || e.id)
        })
        showToast('Customer deleted.')
        setView('list')
      })
      .catch(() => showToast('Failed to delete customer'))
  }

  /* ══ UDHAR HANDLERS ══ */
  function openAddUdhar(shopId) {
    setUdharShopId(shopId)
    setEditEntryId(null)
    setUdharForm({ date: todayStr(), desc: '', advance: '0' })
    setProdRows([{ name: '', qty: 1, price: '' }])
    setUdharModal(true)
  }
  function openEditEntry(entryId) {
    const entry = getLedger(ledger, selId).find(e => e._id === entryId || e.id === entryId)
    if (!entry) return
    setUdharShopId(selId)
    setEditEntryId(entry._id || entry.id)
    setUdharForm({ date: entry.date, desc: entry.desc || '', advance: String(entry.advance || 0) })
    const prods = entry.products && entry.products.length ? entry.products : [{ name: '', qty: 1, price: entry.total || '' }]
    setProdRows(prods.map(p => ({ name: p.name, qty: p.qty, price: String(p.price) })))
    setUdharModal(true)
  }
  function saveUdhar() {
    const sId = udharShopId
    if (!sId) { showToast('Customer select karo!'); return }
    const validProds = prodRows.filter(p => p.name && parseFloat(p.qty) > 0)
    if (!validProds.length) { showToast('Kam az kam ek product add karo!'); return }
    const advance = parseFloat(udharForm.advance) || 0
    const total   = validProds.reduce((s, p) => s + (parseFloat(p.qty) || 0) * (parseFloat(p.price) || 0), 0)
    const udharAmt = Math.max(0, total - advance)
    if (udharAmt === 0) { showToast('Udhar zero nahi ho sakta!'); return }
    const desc = udharForm.desc.trim() || validProds.map(p => p.name).join(', ')
    const products = validProds.map(p => ({ name: p.name, qty: parseFloat(p.qty), price: parseFloat(p.price) || 0 }))

    if (editEntryId) {
      updateUdhar({
        id: editEntryId,
        customerId: sId,
        date: udharForm.date,
        desc,
        products,
        total,
        advance,
        udharAmt,
      })
        .unwrap()
        .then(() => {
          showToast('Udhar updated!')
          setUdharModal(false)
        })
        .catch(() => showToast('Failed to update Udhar'))
    } else {
      createUdhar({
        customerId: sId,
        date: udharForm.date,
        type: 'udhar',
        desc,
        products,
        total,
        advance,
        udharAmt,
      })
        .unwrap()
        .then(() => {
          showToast('Udhar saved!')
          setUdharModal(false)
        })
        .catch(() => showToast('Failed to save Udhar'))
    }
  }

  /* ══ OLD UDHAR HANDLERS (previous/old outstanding balance) ══ */
  function openAddOldUdhar(shopId) {
    setOldUdharShopId(shopId)
    setOldUdharForm({ date: todayStr(), amount: '', desc: '' })
    setOldUdharModal(true)
  }
  function saveOldUdhar() {
    const sId = oldUdharShopId
    if (!sId) { showToast('Customer select karo!'); return }
    const amount = parseFloat(oldUdharForm.amount) || 0
    if (amount <= 0) { showToast('Amount bharo!'); return }
    const desc = oldUdharForm.desc.trim() || 'Purana Udhar (Previous Balance)'

    createUdhar({
      customerId: sId,
      date: oldUdharForm.date,
      type: 'udhar',
      desc,
      products: [{ name: desc, qty: 1, price: amount, ctn: 'OLD_UDHAR' }],
      total: amount,
      advance: 0,
      udharAmt: amount,
    })
      .unwrap()
      .then(() => {
        showToast('Purana udhar add ho gaya!')
        setOldUdharModal(false)
      })
      .catch(() => showToast('Purana udhar add nahi ho saka.'))
  }

  /* ══ PAYMENT HANDLERS ══ */
  function openPayment(shopId, entryId = null) {
    setPayShopId(shopId)
    setPayEntryId(entryId)
    setPayForm({ date: todayStr(), amount: '', note: '' })
    setPayModal(true)
  }
  function savePayment() {
    const amount = parseFloat(payForm.amount) || 0
    if (amount <= 0) { showToast('Amount bharo!'); return }
    const note = payForm.note.trim() || 'Payment received'

    createUdhar({
      customerId: payShopId,
      date: payForm.date,
      type: 'payment',
      desc: note,
      products: [],
      total: 0,
      advance: 0,
      udharAmt: -amount,
      relatedEntryId: payEntryId || null,
    })
      .unwrap()
      .then(() => {
        showToast('Payment recorded!')
        setPayModal(false)
        setPayEntryId(null)
      })
      .catch(() => showToast('Failed to record payment'))
  }

  /* ══ DELETE ENTRY ══ */
  function deleteEntry(entryId) {
    if (!confirm('Delete this entry?')) return
    deleteUdhar(entryId)
      .unwrap()
      .then(() => showToast('Entry deleted.'))
      .catch(() => showToast('Failed to delete entry.'))
  }

  if (isLoadingShops || isLoadingLedger || isLoadingProducts) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '60vh', gap: '15px' }}>
        <div style={{ width: '48px', height: '48px', borderRadius: '50%', border: '4.5px solid #fee2e2', borderTopColor: WARN, animation: 'udharSpin 1s linear infinite' }} />
        <style>{`@keyframes udharSpin{to{transform:rotate(360deg);}}`}</style>
        <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, fontSize: '15px', color: '#64748b' }}>Loading credit registry...</div>
      </div>
    )
  }

  /* ── Udhar calc ── */
  const udharTotal   = prodRows.reduce((s, p) => s + (parseFloat(p.qty) || 0) * (parseFloat(p.price) || 0), 0)
  const udharAdvance = parseFloat(udharForm.advance) || 0
  const udharRemain  = Math.max(0, udharTotal - udharAdvance)

  // Print/View a single udhar invoice entry — uses the exact same invoice template as Invoice System page
  const printSingleUdharEntry = (shop, entry) => {
    const bizInfo = (() => { try { return JSON.parse(localStorage.getItem('wholesale_biz') || '{}') } catch { return {} } })()
    const bizAddress = bizInfo.address || 'Wholesale Distribution Center'

    const orderTotalAmt = entry.total || entry.udharAmt || 0
    const advancePaid   = entry.advance || 0
    const extraPaid     = getPaidForEntry(ledger, shop.id, entry._id || entry.id)
    const amountReceived = advancePaid + extraPaid // advance given at order time + any extra payments already received
    const invoiceNumber  = 'UD-' + String(entry._id || entry.id).slice(-6).toUpperCase()
    const isOldUdhar     = (entry.products || []).some(p => p.ctn === 'OLD_UDHAR')

    const pseudoOrder = {
      id: invoiceNumber,
      date: entry.date || '',
      shop: shop.shopName,
      salesman: '',
      customer: shop.ownerName || '',
      phone: shop.phone || '',
      payment: 'Udaar',
      products: (entry.products && entry.products.length) ? entry.products : [{ name: entry.desc || 'Udhar', qty: 1, price: orderTotalAmt }],
    }

    const html = buildInvoiceHTML(pseudoOrder, invoiceNumber, true, {
      shopAddress: bizAddress,
      advance: amountReceived,
      simpleTable: isOldUdhar,
    })

    const blob = new Blob([html], { type: 'text/html' })
    const url  = URL.createObjectURL(blob)
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  const filterBtns = [
    { key: 'all',     label: 'All',     icon: 'border-all' },
    { key: 'pending', label: 'Pending', icon: 'clock',        iconColor: DANGER  },
    { key: 'cleared', label: 'Cleared', icon: 'circle-check', iconColor: SUCCESS },
  ]

  // The specific udhar invoice (if any) the payment modal is currently targeting
  const activePayEntry = payEntryId ? getLedger(ledger, payShopId).find(e => (e._id || e.id) === payEntryId) : null
  const payBaki = activePayEntry
    ? getRemainingForEntry(ledger, payShopId, activePayEntry)
    : (payShopId ? Math.max(0, getBalance(ledger, payShopId)) : 0)
  // All udhar invoices for this shop that still have a balance due — shown in the "Pick an Invoice" tab
  const payPendingEntries = payShopId
    ? getLedger(ledger, payShopId).filter(e => e.type !== 'payment' && getRemainingForEntry(ledger, payShopId, e) > 0)
    : []

  /* ════════════════════════════════════
     DETAIL VIEW
  ════════════════════════════════════ */
  if (view === 'detail' && detailShop) {
    const baki   = getBalance(ledger, selId)
    const diya   = getTotalGiven(ledger, selId)
    const wapas  = getTotalReceived(ledger, selId)
    const cleared = baki <= 0

    return (
      <div>
        {/* Header Card */}
        <div style={{ background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
            <button onClick={() => setView('list')} style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', background: '#f5f7fa', border: '1.5px solid #e2e8f0', color: '#475569', padding: '8px 16px', borderRadius: '9px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = WARN; e.currentTarget.style.color = WARN }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.color = '#475569' }}
            >
              <i className="fa-solid fa-arrow-left" /> Back to Customers
            </button>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button onClick={() => openEditCustomer(selId)} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#dcfce7', color: '#15803d', fontSize: '12px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Plus Jakarta Sans',sans-serif" }}
                onMouseEnter={e => e.currentTarget.style.background = '#bbf7d0'}
                onMouseLeave={e => e.currentTarget.style.background = '#dcfce7'}
              >
                <i className="fa-solid fa-pen-to-square" /> Edit Customer
              </button>
              <button onClick={() => deleteCustomer(selId)} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#fee2e2', color: DANGER, fontSize: '12px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Plus Jakarta Sans',sans-serif" }}
                onMouseEnter={e => e.currentTarget.style.background = '#fecaca'}
                onMouseLeave={e => e.currentTarget.style.background = '#fee2e2'}
              >
                <i className="fa-solid fa-trash" /> Delete
              </button>
            </div>
          </div>

          {/* Info Row */}
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', marginBottom: '16px' }}>
            <div style={{ width: '54px', height: '54px', borderRadius: '14px', background: 'linear-gradient(135deg,#dcfce7,#fee2e2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '22px', fontWeight: 900, color: WARN, flexShrink: 0 }}>
              {detailShop.shopName.charAt(0).toUpperCase()}
            </div>
            <div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '18px', color: '#1e293b', marginBottom: '4px' }}>{detailShop.shopName}</div>
              <div style={{ fontSize: '13px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <i className="fa-solid fa-user" style={{ fontSize: '11px' }} />{detailShop.ownerName}
                {detailShop.phone && <><span>&nbsp;·&nbsp;</span>
                  <a href={`tel:${detailShop.phone}`} style={{ color: ACCENT, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <i className="fa-solid fa-phone" style={{ fontSize: '11px' }} />{detailShop.phone}
                  </a></>}
              </div>
            </div>
          </div>

          {/* Detail Stats */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: '10px' }}>
            {[
              { val: fmt(diya),  color: WARN,   lbl: 'Total Given'  },
              { val: fmt(wapas), color: SUCCESS, lbl: 'Received'     },
              { val: fmt(Math.max(0, baki)), color: DANGER, lbl: 'Balance Due' },
            ].map(({ val, color, lbl }) => (
              <div key={lbl} style={{ background: '#f5f7fa', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px', textAlign: 'center' }}>
                <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '16px', fontWeight: 900, marginBottom: '3px', color }}>{val}</div>
                <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>{lbl}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Balance Due Banner */}
        <div style={{
          background: cleared ? 'linear-gradient(135deg,#f0fdf4,#dcfce7)' : 'linear-gradient(135deg,#fff5f5,#ffe4e6)',
          border: `1.5px solid ${cleared ? '#bbf7d0' : '#fecaca'}`,
          borderRadius: '14px', padding: '16px 20px',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px',
        }}>
          <div>
            <div style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600, marginBottom: '4px' }}>Total Balance Due</div>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '26px', fontWeight: 900, color: cleared ? SUCCESS : DANGER }}>
              {cleared ? 'All Cleared ✓' : fmt(Math.max(0, baki))}
            </div>
          </div>
          <i className={`fa-solid fa-${cleared ? 'circle-check' : 'triangle-exclamation'}`} style={{ fontSize: '28px', color: cleared ? SUCCESS : DANGER, opacity: .7 }} />
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <button onClick={() => openPayment(selId)} style={{
            flex: 1, minWidth: '130px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
            padding: '12px 16px', borderRadius: '10px', border: 'none',
            background: SUCCESS, color: '#fff', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '14px', fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 10px rgba(16,185,129,.3)', transition: 'all .2s',
          }}
            onMouseEnter={e => { e.currentTarget.style.background = '#059669'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.background = SUCCESS; e.currentTarget.style.transform = '' }}
          >
            <i className="fa-solid fa-money-bill-wave" /> Payment Received
          </button>
          <button onClick={() => openAddUdhar(selId)} style={{
            flex: 1, minWidth: '130px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
            padding: '12px 16px', borderRadius: '10px', border: 'none',
            background: WARN, color: '#fff', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '14px', fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 10px rgba(22,163,74,.3)', transition: 'all .2s',
          }}
            onMouseEnter={e => { e.currentTarget.style.background = '#15803d'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.background = WARN; e.currentTarget.style.transform = '' }}
          >
            <i className="fa-solid fa-plus" /> Add Udhar
          </button>
          <button onClick={() => openAddOldUdhar(selId)} style={{
            minWidth: '130px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
            padding: '12px 16px', borderRadius: '10px', border: 'none',
            background: '#1e293b', color: '#fff', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '14px', fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 10px rgba(0,0,0,.2)', transition: 'all .2s',
          }}
            onMouseEnter={e => { e.currentTarget.style.background = '#334155'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.background = '#1e293b'; e.currentTarget.style.transform = '' }}
          >
            <i className="fa-solid fa-clock-rotate-left" /> Add Old Udhar
          </button>
        </div>

        {/* Ledger */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fa-solid fa-book-open" style={{ color: WARN }} />
            Ledger / Transaction History
          </div>
          <span style={{ fontSize: '12.5px', color: '#94a3b8' }}>
            <strong style={{ color: '#1e293b' }}>{detailEntries.length}</strong> entr{detailEntries.length !== 1 ? 'ies' : 'y'}
          </span>
        </div>

        {detailEntries.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8' }}>
            <i className="fa-solid fa-book-open" style={{ fontSize: '48px', marginBottom: '14px', display: 'block', opacity: .3 }} />
            <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '6px', color: '#64748b' }}>No entries yet</div>
            <div style={{ fontSize: '13px' }}>Add an udhar to start the ledger</div>
          </div>
        ) : (
          <div className="ud-entries-grid" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '12px' }}>
            {pagedDetailEntries.map(entry => (
              <EntryCard
                key={entry.id}
                entry={entry}
                onEdit={openEditEntry}
                onDelete={deleteEntry}
                onView={e => printSingleUdharEntry(detailShop, e)}
                onPayEntry={e => openPayment(selId, e._id || e.id)}
                remainingForEntry={getRemainingForEntry(ledger, selId, entry)}
              />
            ))}
          </div>
        )}
        <Pagination page={entriesPage} totalPages={entriesTotalPages} total={detailEntries.length} pageSize={UDHAR_ENTRIES_PAGE_SIZE} onPageChange={setEntriesPage} />
        <style>{`@media(min-width:900px){.ud-entries-grid{grid-template-columns:repeat(2,1fr) !important;}}@media(min-width:1400px){.ud-entries-grid{grid-template-columns:repeat(3,1fr) !important;}}`}</style>

        {/* Edit Customer Modal (in detail view) */}
        <CustomerModal
          show={custModal} onClose={() => setCustModal(false)}
          title={custEdit ? 'Edit Customer' : 'Add New Customer'}
          form={custForm} setForm={setCustForm}
          onSave={saveCustomer} err={custErr}
          isEdit={!!custEdit}
          existingShops={allDbShops}
          onPickExisting={pickExistingShopForUdhar}
        />

        {/* Udhar Modal */}
        <UdharModal
          show={udharModal} onClose={() => setUdharModal(false)}
          shops={shops} udharShopId={udharShopId} showShopSelect={false}
          form={udharForm} setForm={setUdharForm}
          prodRows={prodRows} setProdRows={setProdRows}
          productsList={productsList}
          total={udharTotal} advance={udharAdvance} remain={udharRemain}
          onSave={saveUdhar} isEdit={!!editEntryId}
          priceMode={udharPriceMode} setPriceMode={handleUdharPriceModeChange}
        />

        {/* Payment Modal */}
        <PaymentModal
          show={payModal} onClose={() => { setPayModal(false); setPayEntryId(null) }}
          baki={payBaki}
          entryDate={activePayEntry?.date}
          form={payForm} setForm={setPayForm}
          onSave={savePayment}
          entries={payPendingEntries}
          selectedEntryId={payEntryId}
          onSelectEntry={id => setPayEntryId(id)}
          ledger={ledger}
          shopId={payShopId}
        />

        {/* Old Udhar Modal */}
        <OldUdharModal
          show={oldUdharModal} onClose={() => setOldUdharModal(false)}
          form={oldUdharForm} setForm={setOldUdharForm}
          onSave={saveOldUdhar}
        />

        <Toast show={toast.show} msg={toast.msg} />
        <div style={{ height: '30px' }} />
      </div>
    )
  }

  /* ════════════════════════════════════
     LIST VIEW
  ════════════════════════════════════ */
  return (
    <div>
      {/* Page Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '22px', display: 'flex', alignItems: 'center', gap: '10px', color: '#1e293b' }}>
            <i className="fa-solid fa-handshake-angle" style={{ color: WARN }} />
            Udhar Management
          </div>
          <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Track credit, dues and payment history for all customers</div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={openAddCustomer} style={{
            display: 'inline-flex', alignItems: 'center', gap: '7px',
            background: WARN, color: '#fff', border: 'none',
            padding: '10px 20px', borderRadius: '10px',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 10px rgba(22,163,74,.3)', transition: 'all .2s', whiteSpace: 'nowrap',
          }}
            onMouseEnter={e => { e.currentTarget.style.background = '#15803d'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.background = WARN; e.currentTarget.style.transform = '' }}
          >
            <i className="fa-solid fa-user-plus" /> Add Customer
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: '14px', marginBottom: '20px' }} className="ud-stats">
        <StatCard borderColor={DANGER}  iconBg="#fee2e2" iconColor={DANGER}  icon="triangle-exclamation" bgIcon="arrow-trend-up"  bgIconColor={DANGER}  label="Total Due"           value={fmt(sumBaki)}  sub="Outstanding balance" />
        <StatCard borderColor={WARN}    iconBg="#dcfce7" iconColor={WARN}    icon="hand-holding-dollar"  bgIcon="layer-group"     bgIconColor={WARN}    label="Total Given (Udhar)" value={fmt(sumDiya)}  sub="All credit extended" />
        <StatCard borderColor={SUCCESS} iconBg="#d1fae5" iconColor={SUCCESS} icon="money-bill-wave"       bgIcon="circle-check"    bgIconColor={SUCCESS} label="Total Received"      value={fmt(sumWapas)} sub="Payments collected" />
      </div>
      <style>{`@media(max-width:768px){.ud-stats{grid-template-columns:repeat(2,1fr) !important;}}`}</style>

      {/* Toolbar */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '13px 16px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '18px', boxShadow: '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '200px' }}>
          <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '13px' }} />
          <input type="text" placeholder="Search by customer name or owner..." value={search} onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', padding: '9px 12px 9px 34px', border: '1px solid #e2e8f0', borderRadius: '9px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', background: '#f5f7fa', color: '#1e293b', outline: 'none' }}
            onFocus={e => { e.target.style.borderColor = WARN; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)'; e.target.style.background = '#fff' }}
            onBlur={e => { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = 'none'; e.target.style.background = '#f5f7fa' }}
          />
        </div>
        <button onClick={openAddCustomer} style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', background: WARN, color: '#fff', border: 'none', padding: '9px 16px', borderRadius: '10px', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
          onMouseEnter={e => e.currentTarget.style.background = '#15803d'}
          onMouseLeave={e => e.currentTarget.style.background = WARN}
        >
          <i className="fa-solid fa-user-plus" /> Add Customer
        </button>
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
          {filterBtns.map(({ key, label, icon, iconColor }) => {
            const isAct = filter === key
            return (
              <button key={key} onClick={() => setFilter(key)} style={{
                padding: '7px 13px', borderRadius: '8px',
                border: `1px solid ${isAct ? WARN : '#e2e8f0'}`,
                background: isAct ? WARN : '#f5f7fa',
                color: isAct ? '#fff' : '#64748b',
                fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12.5px',
                fontWeight: isAct ? 600 : 500, cursor: 'pointer', transition: 'all .18s', whiteSpace: 'nowrap',
              }}
                onMouseEnter={e => { if (!isAct) { e.currentTarget.style.borderColor = WARN; e.currentTarget.style.color = WARN; e.currentTarget.style.background = '#f0fdf4' } }}
                onMouseLeave={e => { if (!isAct) { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.color = '#64748b'; e.currentTarget.style.background = '#f5f7fa' } }}
              >
                <i className={`fa-solid fa-${icon}`} style={{ fontSize: '11px', marginRight: '3px', color: isAct ? '#fff' : iconColor }} />
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Results */}
      <div style={{ fontSize: '12.5px', color: '#94a3b8', marginBottom: '14px' }}>
        Showing <strong style={{ color: '#1e293b' }}>{filtered.length}</strong> customer{filtered.length !== 1 ? 's' : ''}
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8' }}>
          <i className="fa-solid fa-handshake" style={{ fontSize: '48px', marginBottom: '14px', display: 'block', opacity: .3 }} />
          <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '6px', color: '#64748b' }}>No customers found</div>
          <div style={{ fontSize: '13px' }}>Add a customer to get started</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(320px,1fr))', gap: '16px' }}>
          {pagedShopsList.map(sh => (
            <CustomerCard
              key={sh.id} shop={sh} ledger={ledger}
              onView={id => setSelId(id)}
              onPay={openPayment}
              onUdhar={openAddUdhar}
              onEdit={openEditCustomer}
              onDelete={deleteCustomer}
            />
          ))}
        </div>
      )}

      <Pagination page={page} totalPages={udharTotalPages} total={filtered.length} pageSize={UDHAR_PAGE_SIZE} onPageChange={setPage} />

      {/* ── MODALS ── */}
      <CustomerModal
        show={custModal} onClose={() => setCustModal(false)}
        title={custEdit ? 'Edit Customer' : 'Add New Customer'}
        form={custForm} setForm={setCustForm}
        onSave={saveCustomer} err={custErr} isEdit={!!custEdit}
        existingShops={allDbShops}
        onPickExisting={pickExistingShopForUdhar}
      />

      <UdharModal
        show={udharModal} onClose={() => setUdharModal(false)}
        shops={shops} udharShopId={udharShopId} showShopSelect={!selId}
        onShopChange={setUdharShopId}
        form={udharForm} setForm={setUdharForm}
        prodRows={prodRows} setProdRows={setProdRows}
        productsList={productsList}
        total={udharTotal} advance={udharAdvance} remain={udharRemain}
        onSave={saveUdhar} isEdit={!!editEntryId}
        priceMode={udharPriceMode} setPriceMode={handleUdharPriceModeChange}
      />

      <PaymentModal
        show={payModal} onClose={() => { setPayModal(false); setPayEntryId(null) }}
        baki={payBaki}
        entryDate={activePayEntry?.date}
        form={payForm} setForm={setPayForm}
        onSave={savePayment}
        entries={payPendingEntries}
        selectedEntryId={payEntryId}
        onSelectEntry={id => setPayEntryId(id)}
        ledger={ledger}
        shopId={payShopId}
      />

      <Toast show={toast.show} msg={toast.msg} />
      <div style={{ height: '30px' }} />
    </div>
  )
}

/* ══════════════════════════════════════
   CUSTOMER MODAL
══════════════════════════════════════ */
function CustomerModal({ show, onClose, title, form, setForm, onSave, err, isEdit, existingShops = [], onPickExisting }) {
  const sf = k => e => setForm(p => ({ ...p, [k]: e.target.value }))
  return (
    <Modal show={show} onClose={onClose} maxWidth={480}>
      <ModalHeader title={title} sub="Enter customer / shop details below" onClose={onClose} />
      {err && <div style={{ background: '#fee2e2', color: '#dc2626', padding: '10px 14px', borderRadius: '8px', fontSize: '13px', marginBottom: '14px', fontWeight: 600 }}><i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }} />{err}</div>}

      {!isEdit && existingShops.length > 0 && (
        <div style={{ marginBottom: '16px' }}>
          <MLabel icon="store">Select an Existing Shop (from Shops Management)</MLabel>
          <select
            style={inputSt} defaultValue=""
            onChange={e => onPickExisting && onPickExisting(e.target.value)}
            onFocus={focIn} onBlur={focOut}
          >
            <option value="">-- Pick an already-created shop --</option>
            {existingShops.map(s => (
              <option key={s.id} value={s.id}>{s.shopName} ({s.ownerName})</option>
            ))}
          </select>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '14px 0' }}>
            <div style={{ flex: 1, height: '1px', background: '#e2e8f0' }} />
            <span style={{ fontSize: '11.5px', color: '#94a3b8', fontWeight: 700 }}>OR CREATE NEW</span>
            <div style={{ flex: 1, height: '1px', background: '#e2e8f0' }} />
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        <div style={{ gridColumn: '1/-1' }}>
          <MLabel icon="store">Shop / Customer Name</MLabel>
          <input style={inputSt} placeholder="e.g. Hassan Electronics" value={form.shopName} onChange={sf('shopName')} onFocus={focIn} onBlur={focOut} />
        </div>
        <div>
          <MLabel icon="user">Owner Name</MLabel>
          <input style={inputSt} placeholder="e.g. Ali Hassan" value={form.ownerName} onChange={sf('ownerName')} onFocus={focIn} onBlur={focOut} />
        </div>
        <div>
          <MLabel icon="phone">Phone Number</MLabel>
          <input style={inputSt} type="tel" placeholder="+92-300-1234567" value={form.phone} onChange={sf('phone')} onFocus={focIn} onBlur={focOut} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: '9px', marginTop: '20px' }}>
        <button onClick={onSave} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700, cursor: 'pointer', background: WARN, color: '#fff', transition: 'all .2s' }}
          onMouseEnter={e => e.currentTarget.style.background = '#15803d'}
          onMouseLeave={e => e.currentTarget.style.background = WARN}
        >
          <i className={`fa-solid fa-${isEdit ? 'floppy-disk' : 'user-plus'}`} style={{ marginRight: '5px' }} />
          {isEdit ? 'Save Changes' : 'Add Customer'}
        </button>
        <button onClick={onClose} style={{ padding: '11px 18px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }}
          onMouseEnter={e => e.currentTarget.style.background = '#e2e8f0'}
          onMouseLeave={e => e.currentTarget.style.background = '#f5f7fa'}
        >Cancel</button>
      </div>
    </Modal>
  )
}

/* ══════════════════════════════════════
   UDHAR MODAL
══════════════════════════════════════ */
function UdharModal({ show, onClose, shops, udharShopId, showShopSelect, onShopChange, form, setForm, prodRows, setProdRows, productsList = [], total, advance, remain, onSave, isEdit, priceMode, setPriceMode }) {
  const sf = k => e => setForm(p => ({ ...p, [k]: e.target.value }))

  return (
    <Modal show={show} onClose={onClose} maxWidth={520}>
      <ModalHeader title={isEdit ? 'Edit Udhar Entry' : 'Add New Udhar'} sub="Enter sale / credit details below" onClose={onClose} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>

        {showShopSelect && (
          <div style={{ gridColumn: '1/-1' }}>
            <MLabel icon="store">Select Customer</MLabel>
            <select value={udharShopId || ''} onChange={e => onShopChange && onShopChange(parseInt(e.target.value))} style={inputSt} onFocus={focIn} onBlur={focOut}>
              <option value="">-- Select Customer --</option>
              {shops.map(s => <option key={s.id} value={s.id}>{s.shopName} ({s.ownerName})</option>)}
            </select>
          </div>
        )}

        <div>
          <MLabel icon="calendar">Date</MLabel>
          <input type="date" style={inputSt} value={form.date} onChange={sf('date')} onFocus={focIn} onBlur={focOut} />
        </div>
        <div>
          <MLabel icon="file-lines">Note (Optional)</MLabel>
          <input style={inputSt} placeholder="e.g. Order #123" value={form.desc} onChange={sf('desc')} onFocus={focIn} onBlur={focOut} />
        </div>

        {/* Price Mode */}
        {priceMode && setPriceMode && (
          <div style={{ gridColumn: '1/-1' }}>
            <MLabel icon="tags">Price Mode</MLabel>
            <div style={{ display: 'flex', background: '#f5f7fa', border: '1.5px solid #e2e8f0', borderRadius: '9px', padding: '3px', maxWidth: '260px' }}>
              {[
                { key: 'retail', label: 'Retail', icon: 'store' },
                { key: 'wholesale', label: 'Wholesale', icon: 'boxes-stacked' },
              ].map(m => (
                <button key={m.key} type="button" onClick={() => setPriceMode(m.key)} style={{
                  flex: 1, padding: '7px 10px', borderRadius: '7px', border: 'none', cursor: 'pointer',
                  background: priceMode === m.key ? WARN : 'transparent',
                  color: priceMode === m.key ? '#fff' : '#64748b',
                  fontSize: '12.5px', fontWeight: 700, fontFamily: "'Plus Jakarta Sans',sans-serif",
                  transition: 'all .15s',
                }}>
                  <i className={`fa-solid fa-${m.icon}`} style={{ marginRight: '6px' }} />{m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Products */}
        <div style={{ gridColumn: '1/-1' }}>
          <MLabel icon="boxes-stacked">Products (Name · Qty · Price)</MLabel>
          {prodRows.map((row, i) => (
            <ProductRow key={i} row={row} productsList={productsList}
              onChange={updated => setProdRows(prev => prev.map((r, ri) => ri === i ? updated : r))}
              onDelete={() => setProdRows(prev => prev.filter((_, ri) => ri !== i))}
            />
          ))}
          <button onClick={() => setProdRows(prev => [...prev, { name: '', qty: 1, price: '' }])} style={{
            width: '100%', padding: '10px', background: 'transparent', border: '1.5px dashed #e2e8f0',
            borderRadius: '9px', color: '#94a3b8', fontSize: '13px', fontWeight: 600,
            cursor: 'pointer', fontFamily: "'Plus Jakarta Sans',sans-serif", transition: 'all .18s', marginTop: '4px',
          }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = WARN; e.currentTarget.style.color = WARN }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.color = '#94a3b8' }}
          >
            <i className="fa-solid fa-plus" /> Add Product
          </button>
        </div>

        {/* Advance */}
        <div style={{ gridColumn: '1/-1' }}>
          <MLabel icon="money-bill">Advance Paid (0 if none)</MLabel>
          <input type="number" style={inputSt} placeholder="0" min="0" value={form.advance} onChange={sf('advance')} onFocus={focIn} onBlur={focOut} />
        </div>

        {/* Calc Box */}
        <div style={{ gridColumn: '1/-1', background: '#f5f7fa', border: '1.5px solid #e2e8f0', borderRadius: '10px', padding: '12px 16px' }}>
          {[
            { lbl: 'Total Bill',       icon: 'receipt',                iconColor: '#94a3b8', val: `₨ ${total.toLocaleString('en-PK')}`,   color: WARN    },
            { lbl: 'Advance',          icon: 'circle-minus',           iconColor: SUCCESS,   val: `₨ ${advance.toLocaleString('en-PK')}`, color: SUCCESS },
            { lbl: 'Remaining Udhar',  icon: 'triangle-exclamation',   iconColor: DANGER,    val: `₨ ${remain.toLocaleString('en-PK')}`,  color: DANGER  },
          ].map(({ lbl, icon, iconColor, val, color }, i, arr) => (
            <div key={lbl} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: i < arr.length - 1 ? '1px solid #e2e8f0' : 'none' }}>
              <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <i className={`fa-solid fa-${icon}`} style={{ color: iconColor }} />{lbl}
              </span>
              <span style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '16px', fontWeight: 900, color }}>{val}</span>
            </div>
          ))}
        </div>

      </div>
      <div style={{ display: 'flex', gap: '9px', marginTop: '20px' }}>
        <button onClick={onSave} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700, cursor: 'pointer', background: WARN, color: '#fff', transition: 'all .2s' }}
          onMouseEnter={e => e.currentTarget.style.background = '#15803d'}
          onMouseLeave={e => e.currentTarget.style.background = WARN}
        >
          <i className="fa-solid fa-floppy-disk" style={{ marginRight: '5px' }} />
          {isEdit ? 'Save Changes' : 'Save Udhar'}
        </button>
        <button onClick={onClose} style={{ padding: '11px 18px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }}
          onMouseEnter={e => e.currentTarget.style.background = '#e2e8f0'}
          onMouseLeave={e => e.currentTarget.style.background = '#f5f7fa'}
        >Cancel</button>
      </div>
    </Modal>
  )
}

/* ══════════════════════════════════════
   PAYMENT MODAL
══════════════════════════════════════ */
function PaymentModal({ show, onClose, baki, entryDate, form, setForm, onSave, entries = [], selectedEntryId, onSelectEntry, ledger, shopId }) {
  const sf = k => e => setForm(p => ({ ...p, [k]: e.target.value }))
  const [tab, setTab] = useState('general')

  // Keep tab in sync with whether a specific invoice is targeted
  useEffect(() => {
    if (show) setTab(selectedEntryId ? 'invoice' : 'general')
  }, [show, selectedEntryId])

  return (
    <Modal show={show} onClose={onClose} maxWidth={520}>
      <ModalHeader
        title="Payment Received"
        sub="Record a payment from this customer"
        onClose={onClose}
      />

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '6px', background: '#f5f7fa', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '4px', marginBottom: '16px' }}>
        {[
          { key: 'general', label: 'General Payment', icon: 'wallet' },
          { key: 'invoice', label: `Pick an Invoice (${entries.length})`, icon: 'file-invoice-dollar' },
        ].map(t => (
          <button key={t.key} onClick={() => { setTab(t.key); if (t.key === 'general') onSelectEntry(null) }} style={{
            flex: 1, padding: '9px 10px', borderRadius: '8px', border: 'none', cursor: 'pointer',
            background: tab === t.key ? '#fff' : 'transparent',
            color: tab === t.key ? SUCCESS : '#64748b',
            boxShadow: tab === t.key ? '0 1px 3px rgba(0,0,0,.1)' : 'none',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12.5px', fontWeight: 700, transition: 'all .15s',
          }}>
            <i className={`fa-solid fa-${t.icon}`} style={{ marginRight: '5px' }} />{t.label}
          </button>
        ))}
      </div>

      {tab === 'invoice' && (
        <div style={{ maxHeight: '220px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px', paddingRight: '2px' }}>
          {entries.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 10px', color: '#94a3b8', fontSize: '12.5px' }}>
              <i className="fa-solid fa-circle-check" style={{ fontSize: '26px', display: 'block', marginBottom: '8px', opacity: .4 }} />
              No pending udhar invoices — sab clear hain!
            </div>
          ) : entries.map(entry => {
            const remaining = getRemainingForEntry(ledger, shopId, entry)
            const isSel = selectedEntryId === (entry._id || entry.id)
            return (
              <div key={entry._id || entry.id} onClick={() => onSelectEntry(entry._id || entry.id)} style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                padding: '10px 12px', borderRadius: '9px', cursor: 'pointer',
                border: `1.5px solid ${isSel ? SUCCESS : '#e2e8f0'}`,
                background: isSel ? '#f0fdf4' : '#fff',
                transition: 'all .15s',
              }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.desc || 'Udhar'}</div>
                  <div style={{ fontSize: '11px', color: '#94a3b8' }}>{entry.date}</div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: '10px' }}>
                  <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 800, color: DANGER }}>{fmt(remaining)}</div>
                  <div style={{ fontSize: '10px', color: '#94a3b8' }}>due</div>
                </div>
                {isSel && <i className="fa-solid fa-circle-check" style={{ color: SUCCESS, marginLeft: '10px', fontSize: '15px' }} />}
              </div>
            )
          })}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>

        {/* Balance Due info box */}
        <div style={{ gridColumn: '1/-1', background: '#fff5f5', border: '1.5px solid #fecaca', borderRadius: '10px', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600 }}>{entryDate ? 'Remaining Due (Selected Invoice)' : 'Current Balance Due'}</div>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '18px', fontWeight: 900, color: DANGER }}>₨ {baki.toLocaleString('en-PK')}</div>
          </div>
          <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '22px', color: DANGER, opacity: .6 }} />
        </div>

        <div>
          <MLabel icon="calendar">Date</MLabel>
          <input type="date" style={inputSt} value={form.date} onChange={sf('date')} onFocus={focIn} onBlur={focOut} />
        </div>
        <div>
          <MLabel icon="money-bill-wave">Amount Received</MLabel>
          <input type="number" style={inputSt} placeholder="0" min="1" value={form.amount} onChange={sf('amount')} onFocus={focIn} onBlur={focOut} />
        </div>
        <div style={{ gridColumn: '1/-1' }}>
          <MLabel icon="note-sticky">Note (Optional)</MLabel>
          <input style={inputSt} placeholder="e.g. Cash received" value={form.note} onChange={sf('note')} onFocus={focIn} onBlur={focOut} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: '9px', marginTop: '20px' }}>
        <button onClick={onSave} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700, cursor: 'pointer', background: SUCCESS, color: '#fff', transition: 'all .2s' }}
          onMouseEnter={e => e.currentTarget.style.background = '#059669'}
          onMouseLeave={e => e.currentTarget.style.background = SUCCESS}
        >
          <i className="fa-solid fa-check" style={{ marginRight: '5px' }} />Record Payment
        </button>
        <button onClick={onClose} style={{ padding: '11px 18px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }}
          onMouseEnter={e => e.currentTarget.style.background = '#e2e8f0'}
          onMouseLeave={e => e.currentTarget.style.background = '#f5f7fa'}
        >Cancel</button>
      </div>
    </Modal>
  )
}

/* ══════════════════════════════════════
   OLD UDHAR MODAL — add a previous/old outstanding balance
   (date + amount). Saved as a normal udhar ledger entry, and
   its invoice prints using the exact same template as Invoice System.
══════════════════════════════════════ */
function OldUdharModal({ show, onClose, form, setForm, onSave }) {
  const sf = k => e => setForm(p => ({ ...p, [k]: e.target.value }))
  return (
    <Modal show={show} onClose={onClose} maxWidth={480}>
      <ModalHeader
        title="Add Old Udhar"
        sub="Pichla / purana baqaya udhar record karein"
        onClose={onClose}
      />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        <div>
          <MLabel icon="calendar">Date</MLabel>
          <input type="date" style={inputSt} value={form.date} onChange={sf('date')} onFocus={focIn} onBlur={focOut} />
        </div>
        <div>
          <MLabel icon="money-bill-wave">Amount</MLabel>
          <input type="number" style={inputSt} placeholder="0" min="1" value={form.amount} onChange={sf('amount')} onFocus={focIn} onBlur={focOut} />
        </div>
        <div style={{ gridColumn: '1/-1' }}>
          <MLabel icon="note-sticky">Description (Optional)</MLabel>
          <input style={inputSt} placeholder="e.g. Purana Udhar (Previous Balance)" value={form.desc} onChange={sf('desc')} onFocus={focIn} onBlur={focOut} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: '9px', marginTop: '20px' }}>
        <button onClick={onSave} style={{ flex: 1, padding: '11px', borderRadius: '9px', border: 'none', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 700, cursor: 'pointer', background: WARN, color: '#fff', transition: 'all .2s' }}
          onMouseEnter={e => e.currentTarget.style.background = '#15803d'}
          onMouseLeave={e => e.currentTarget.style.background = WARN}
        >
          <i className="fa-solid fa-check" style={{ marginRight: '5px' }} />Add Udhar
        </button>
        <button onClick={onClose} style={{ padding: '11px 18px', borderRadius: '9px', border: '1px solid #e2e8f0', background: '#f5f7fa', color: '#64748b', fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }}
          onMouseEnter={e => e.currentTarget.style.background = '#e2e8f0'}
          onMouseLeave={e => e.currentTarget.style.background = '#f5f7fa'}
        >Cancel</button>
      </div>
    </Modal>
  )
}
