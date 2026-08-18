import { useState, useEffect } from 'react'
import { useGetReportsQuery } from '../../store/slices/reportsApiSlice'
import Pagination from '../../components/ui/Pagination'
import { totalExpenseInRange } from '../../utils/expenseStats'

const REPORTS_PAGE_SIZE = 10

const MONTHS       = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const CHART_COLORS = ['#6366f1', '#16a34a', '#10b981', '#f59e0b', '#ef4444', '#94a3b8']
const CARD_SHADOW  = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)'

const fmt = n => 'Rs ' + Number(n).toLocaleString('en-PK')

/* ══════════════════════════════════════
   STAT CARD
══════════════════════════════════════ */
function StatCard({ borderColor, iconBg, iconColor, icon, bgIcon, bgIconColor, label, value, trendUp, trendText }) {
  return (
    <div style={{
      background: '#fff', border: '1px solid #e2e8f0',
      borderRadius: '14px',
      padding: '13px 16px', boxShadow: CARD_SHADOW,
      transition: 'transform .2s,box-shadow .2s',
    }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,.1)' }}
      onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = CARD_SHADOW }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <div style={{ width: '34px', height: '34px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', background: iconBg, color: iconColor }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
        <i className={`fa-solid fa-${bgIcon}`} style={{ color: bgIconColor, fontSize: '14px', opacity: .3 }} />
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '2px' }}>{label}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '22px', fontWeight: 900, lineHeight: 1, letterSpacing: '-.5px', color: borderColor }}>{value}</div>
      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
        {trendUp !== undefined && trendText ? (
          <>
            <span style={{ color: trendUp ? '#10b981' : '#ef4444', display: 'flex', alignItems: 'center', gap: '2px' }}>
              <i className={`fa-solid fa-caret-${trendUp ? 'up' : 'down'}`} /> {trendText}
            </span>
            <span>vs last period</span>
          </>
        ) : (
          <span style={{ color: '#cbd5e1' }}>—</span>
        )}
      </div>
    </div>
  )
}

/* ══════════════════════════════════════
   REVENUE vs PROFIT — DUAL LINE CHART (SVG)
   Falls back to an estimated profit margin
   when the backend doesn't send monthlyProfit.
══════════════════════════════════════ */
const FALLBACK_PROFIT_MARGIN = 0.22 // used only if backend has no real profit numbers

function computeMonthlyProfit(monthlyRevenue, monthlyProfit) {
  if (monthlyProfit && monthlyProfit.length) return { values: monthlyProfit, estimated: false }
  const revenue = (monthlyRevenue && monthlyRevenue.length) ? monthlyRevenue : Array(12).fill(0)
  return { values: revenue.map(v => Math.round(v * FALLBACK_PROFIT_MARGIN)), estimated: true }
}

function buildLinePath(points) {
  return points.map((p, i) => (i === 0 ? `M ${p.cx},${p.cy}` : `L ${p.cx},${p.cy}`)).join(' ')
}

function SalesLineChart({ monthlyRevenue, monthlyProfit }) {
  const [hoverIdx, setHoverIdx] = useState(null)

  const revenue = (monthlyRevenue && monthlyRevenue.length) ? monthlyRevenue : Array(12).fill(0)
  const { values: profit, estimated: profitEstimated } = computeMonthlyProfit(monthlyRevenue, monthlyProfit)

  const W = 580, H = 230
  const PAD = { top: 16, right: 20, bottom: 32, left: 56 }
  const chartW = W - PAD.left - PAD.right
  const chartH = H - PAD.top  - PAD.bottom

  const maxVal = Math.max(...revenue, ...profit, 1)
  const stepX  = chartW / (revenue.length - 1 || 1)

  const revPoints = revenue.map((v, i) => ({
    cx: PAD.left + i * stepX,
    cy: PAD.top + chartH - (v / maxVal) * chartH,
    v, i,
  }))
  const profitPoints = profit.map((v, i) => ({
    cx: PAD.left + i * stepX,
    cy: PAD.top + chartH - (v / maxVal) * chartH,
    v, i,
  }))

  // Straight-segment polylines (not smoothed) — gives the chart a sharper,
  // more "data-accurate" look instead of the earlier bezier-curved version.
  const revPath    = buildLinePath(revPoints)
  const profitPath = buildLinePath(profitPoints)
  const baseline   = PAD.top + chartH
  const revAreaPath    = revPath    + ` L ${revPoints[revPoints.length - 1].cx},${baseline} L ${revPoints[0].cx},${baseline} Z`
  const profitAreaPath = profitPath + ` L ${profitPoints[profitPoints.length - 1].cx},${baseline} L ${profitPoints[0].cx},${baseline} Z`

  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => ({
    y:     PAD.top + chartH - f * chartH,
    label: f === 0 ? '0' : `${Math.round(maxVal * f / 1000)}K`,
  }))

  const hoverRev  = hoverIdx !== null ? revPoints[hoverIdx]    : null
  const hoverProf = hoverIdx !== null ? profitPoints[hoverIdx] : null

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', overflow: 'visible' }}>
        <defs>
          <linearGradient id="rptAreaGradRev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor="#16a34a" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#16a34a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="rptAreaGradProfit" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor="#10b981" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
          </linearGradient>
        </defs>

        {ticks.map(t => (
          <g key={t.y}>
            <line x1={PAD.left} y1={t.y} x2={W - PAD.right} y2={t.y} stroke="#f1f5f9" strokeWidth="1" />
            <text x={PAD.left - 8} y={t.y + 4} textAnchor="end" fontSize="10" fill="#94a3b8">{t.label}</text>
          </g>
        ))}

        {/* Hover crosshair */}
        {hoverRev && (
          <line x1={hoverRev.cx} y1={PAD.top} x2={hoverRev.cx} y2={baseline} stroke="#cbd5e1" strokeWidth="1" strokeDasharray="4 3" />
        )}

        <path d={revAreaPath} fill="url(#rptAreaGradRev)" />
        <path d={profitAreaPath} fill="url(#rptAreaGradProfit)" />

        {/* Revenue line — straight segments */}
        <path d={revPath} fill="none" stroke="#16a34a" strokeWidth="2.5" strokeLinejoin="round" />
        {/* Profit line — straight segments */}
        <path d={profitPath} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinejoin="round" strokeDasharray={profitEstimated ? '5 4' : undefined} />

        {/* Invisible hover targets — one per month, spans full chart height */}
        {revPoints.map((p, i) => (
          <rect key={`hz${i}`} x={p.cx - stepX / 2} y={PAD.top} width={stepX} height={chartH} fill="transparent"
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoverIdx(i)}
            onMouseLeave={() => setHoverIdx(null)}
          />
        ))}

        {revPoints.map(p => (
          <circle key={`r${p.i}`} cx={p.cx} cy={p.cy} r={hoverIdx === p.i ? 5.5 : 3.5} fill="#16a34a" stroke="#fff" strokeWidth="2" style={{ pointerEvents: 'none', transition: 'r .12s' }} />
        ))}
        {profitPoints.map(p => (
          <circle key={`p${p.i}`} cx={p.cx} cy={p.cy} r={hoverIdx === p.i ? 5.5 : 3.5} fill="#10b981" stroke="#fff" strokeWidth="2" style={{ pointerEvents: 'none', transition: 'r .12s' }} />
        ))}

        {MONTHS.map((m, i) => (
          <text key={m} x={PAD.left + i * stepX} y={H - 6} textAnchor="middle" fontSize="10.5" fill={hoverIdx === i ? '#1e293b' : '#94a3b8'} fontWeight={hoverIdx === i ? '700' : '400'}>{m}</text>
        ))}

        {hoverRev && hoverProf && (
          <g>
            {(() => {
              const tx = Math.min(Math.max(hoverRev.cx, PAD.left + 62), W - PAD.right - 62)
              const ty = Math.min(hoverRev.cy, hoverProf.cy) - 12
              return (
                <>
                  <rect x={tx - 62} y={ty - 46} width="124" height="44" rx="8" fill="#1e293b" />
                  <text x={tx} y={ty - 30} textAnchor="middle" fontSize="11.5" fill="#94a3b8" fontWeight="600">{MONTHS[hoverIdx]}</text>
                  <text x={tx} y={ty - 16} textAnchor="middle" fontSize="11" fill="#4ade80">Rev Rs {revenue[hoverIdx].toLocaleString()}</text>
                  <text x={tx} y={ty - 4} textAnchor="middle" fontSize="11" fill="#34d399">Profit Rs {profit[hoverIdx].toLocaleString()}</text>
                </>
              )
            })()}
          </g>
        )}
      </svg>
      {profitEstimated && (
        <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '6px', fontStyle: 'italic' }}>
          * Profit dotted line hai kyunke server abhi exact profit nahi bhejta — {(FALLBACK_PROFIT_MARGIN * 100).toFixed(0)}% estimated margin per month use ho raha hai. Actual profit ke liye backend se <code>monthlyProfit</code> array bhejwayein.
        </div>
      )}
    </div>
  )
}

/* ══════════════════════════════════════
   DONUT CHART (SVG)
══════════════════════════════════════ */
function DonutChart({ cityData }) {
  const [hovered, setHovered] = useState(null)

  const labels = cityData?.map(c => c.city) ?? []
  const values = cityData?.map(c => c.pct)  ?? []
  const colors = CHART_COLORS.slice(0, labels.length)

  if (!labels.length) {
    return (
      <div style={{ textAlign: 'center', color: '#94a3b8', padding: '40px 0', fontSize: '13px' }}>
        No order data yet
      </div>
    )
  }

  const cx = 90, cy = 90, r = 68, inner = 46
  const total = values.reduce((a, b) => a + b, 0) || 1

  let cumAngle = -90
  const slices = values.map((val, i) => {
    const startAngle = cumAngle
    const sweep      = (val / total) * 360
    cumAngle += sweep
    const s   = startAngle * Math.PI / 180
    const e   = (startAngle + sweep) * Math.PI / 180
    const x1  = cx + r     * Math.cos(s), y1  = cy + r     * Math.sin(s)
    const x2  = cx + r     * Math.cos(e), y2  = cy + r     * Math.sin(e)
    const ix1 = cx + inner * Math.cos(s), iy1 = cy + inner * Math.sin(s)
    const ix2 = cx + inner * Math.cos(e), iy2 = cy + inner * Math.sin(e)
    const large = sweep > 180 ? 1 : 0
    const path  = `M ${ix1} ${iy1} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${ix2} ${iy2} A ${inner} ${inner} 0 ${large} 0 ${ix1} ${iy1} Z`
    return { path, color: colors[i], val, label: labels[i] }
  })

  const hov = hovered !== null ? slices[hovered] : null

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <svg viewBox="0 0 180 180" style={{ width: '170px', height: '170px' }}>
          {slices.map((s, i) => {
            const midAngle = (-90 + (values.slice(0, i).reduce((a, b) => a + b, 0) + s.val / 2) / total * 360) * Math.PI / 180
            return (
              <path key={i} d={s.path} fill={s.color}
                transform={hovered === i ? `translate(${Math.cos(midAngle) * 4},${Math.sin(midAngle) * 4})` : ''}
                style={{ cursor: 'pointer', transition: 'all .2s', filter: hovered === i ? 'brightness(1.1)' : 'none' }}
                stroke="#fff" strokeWidth="2"
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
              />
            )
          })}
          <text x="90" y="85" textAnchor="middle" fontSize="13" fontWeight="800" fill="#1e293b" fontFamily="Plus Jakarta Sans,sans-serif">
            {hov ? `${hov.val}%` : 'Cities'}
          </text>
          <text x="90" y="101" textAnchor="middle" fontSize="10" fill="#94a3b8">
            {hov ? hov.label : 'Sales Split'}
          </text>
        </svg>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', marginTop: '10px' }}>
        {labels.map((lbl, i) => (
          <div key={lbl} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12.5px', cursor: 'default' }}
            onMouseEnter={() => setHovered(i)}
            onMouseLeave={() => setHovered(null)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <div style={{ width: '9px', height: '9px', borderRadius: '50%', background: colors[i], flexShrink: 0 }} />
              <span style={{ color: '#475569' }}>{lbl}</span>
            </div>
            <strong style={{ color: '#1e293b', fontFamily: "'Plus Jakarta Sans',sans-serif" }}>{values[i]}%</strong>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ══════════════════════════════════════
   SKELETON
══════════════════════════════════════ */
function Skeleton({ w = '100%', h = '18px', r = '8px' }) {
  return <div style={{ width: w, height: h, borderRadius: r, background: 'linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%)', backgroundSize: '200% 100%', animation: 'skeletonShimmer 1.4s infinite' }} />
}

/* ══════════════════════════════════════
   MAIN COMPONENT
══════════════════════════════════════ */
export default function Reports() {
  const today   = new Date().toISOString().split('T')[0]
  const yearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]

  const [dateFrom, setDateFrom] = useState(yearAgo)
  const [dateTo,   setDateTo]   = useState(today)
  const [range,    setRange]    = useState('1y')

  const { data, isLoading, isFetching } = useGetReportsQuery({ from: dateFrom, to: dateTo })

  const loading = isLoading || isFetching

  const [salesmenPage, setSalesmenPage] = useState(1)
  const [ordersPage, setOrdersPage] = useState(1)
  const [shopsPage, setShopsPage] = useState(1)
  useEffect(() => { setSalesmenPage(1); setOrdersPage(1); setShopsPage(1) }, [dateFrom, dateTo])

  const topSalesmenAll = data?.topSalesmen ?? []
  const recentOrdersAll = data?.recentOrders ?? []
  const topShopsAll = data?.topShops ?? []

  const salesmenTotalPages = Math.max(1, Math.ceil(topSalesmenAll.length / REPORTS_PAGE_SIZE))
  const pagedSalesmen = topSalesmenAll.slice((salesmenPage - 1) * REPORTS_PAGE_SIZE, salesmenPage * REPORTS_PAGE_SIZE)

  const ordersTotalPages = Math.max(1, Math.ceil(recentOrdersAll.length / REPORTS_PAGE_SIZE))
  const pagedOrders = recentOrdersAll.slice((ordersPage - 1) * REPORTS_PAGE_SIZE, ordersPage * REPORTS_PAGE_SIZE)

  const shopsTotalPages = Math.max(1, Math.ceil(topShopsAll.length / REPORTS_PAGE_SIZE))
  const pagedShops = topShopsAll.slice((shopsPage - 1) * REPORTS_PAGE_SIZE, shopsPage * REPORTS_PAGE_SIZE)

  function applyRange(r) {
    setRange(r)
    const now  = new Date()
    let   from = new Date()
    if      (r === '7d')  from.setDate(now.getDate() - 7)
    else if (r === '30d') from.setDate(now.getDate() - 30)
    else if (r === '3m')  from.setMonth(now.getMonth() - 3)
    else if (r === '1y')  from.setFullYear(now.getFullYear() - 1)
    else                  from = new Date('2020-01-01')
    setDateFrom(from.toISOString().split('T')[0])
    setDateTo(now.toISOString().split('T')[0])
  }

  function exportCSV() {
    const rev  = data?.monthlyRevenue ?? Array(12).fill(0)
    const ords = data?.monthlyOrders  ?? Array(12).fill(0)
    const { values: prof } = computeMonthlyProfit(rev, data?.monthlyProfit)
    let csv = 'Month,Revenue (Rs),Profit (Rs),Orders\n'
    MONTHS.forEach((m, i) => { csv += `${m},${rev[i]},${prof[i]},${ords[i]}\n` })
    const blob = new Blob([csv], { type: 'text/csv' })
    const a    = document.createElement('a')
    const url  = URL.createObjectURL(blob)
    a.href     = url
    a.download = 'wholesalepro_report.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const rangeBtns = [
    { key: '7d',  label: '7 Days'   },
    { key: '30d', label: '30 Days'  },
    { key: '3m',  label: '3 Months' },
    { key: '1y',  label: '1 Year'   },
    { key: 'all', label: 'All Time' },
  ]

  const statusStyle = {
    paid:      { bg: '#dcfce7', color: '#16a34a', icon: 'circle-check', label: 'Paid'      },
    pending:   { bg: '#fef9c3', color: '#b45309', icon: 'clock',        label: 'Pending'   },
    cancelled: { bg: '#fee2e2', color: '#dc2626', icon: 'xmark',        label: 'Cancelled' },
  }

  const rankStyle = i =>
    i === 0 ? { bg: '#fef9c3', color: '#b45309' } :
    i === 1 ? { bg: '#f1f5f9', color: '#475569' } :
    i === 2 ? { bg: '#fef3c7', color: '#92400e' } :
              { bg: '#f5f7fa', color: '#94a3b8'  }

  const stats         = data?.stats ?? {}
  const trendRevenue  = stats.revenueTrend
  const trendOrders   = stats.ordersTrend
  const trendProfit   = stats.profitTrend
  const totalProfit   = stats.totalProfit ?? Math.round((stats.totalRevenue ?? 0) * FALLBACK_PROFIT_MARGIN)

  // Expenses live in localStorage (Expenses page) — re-read whenever an
  // expense is added/edited/deleted anywhere in the app, or the date range changes.
  const [, forceRefresh] = useState(0)
  useEffect(() => {
    const sync = () => forceRefresh(t => t + 1)
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const totalExpense = totalExpenseInRange(dateFrom, dateTo)
  const netProfit     = totalProfit - totalExpense
  const isNetLoss     = netProfit < 0

  return (
    <div>
      <style>{`
        @keyframes skeletonShimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }
        @keyframes spin { to { transform: rotate(360deg) } }
        @media(max-width:1100px){
          .rpt-stats      { grid-template-columns: repeat(3,1fr) !important; }
        }
        @media(max-width:768px){
          .rpt-stats      { grid-template-columns: repeat(2,1fr) !important; }
          .rpt-charts-row { grid-template-columns: 1fr !important; }
          .rpt-bottom-row { grid-template-columns: 1fr !important; }
        }
      `}</style>

      {/* ── Page Header ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '22px', display: 'flex', alignItems: 'center', gap: '10px', color: '#1e293b' }}>
            <i className="fa-solid fa-chart-pie" style={{ color: '#16a34a' }} />
            Reports & Analytics
          </div>
          <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>Business performance overview — WholesalePro</div>
        </div>
        <div style={{ display: 'flex', gap: '9px', flexWrap: 'wrap', alignItems: 'center' }}>
          {loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#94a3b8' }}>
              <div style={{ width: '14px', height: '14px', border: '2px solid #e2e8f0', borderTopColor: '#16a34a', borderRadius: '50%', animation: 'spin .7s linear infinite' }} />
              Loading…
            </div>
          )}
          <button onClick={() => window.print()} style={{
            display: 'inline-flex', alignItems: 'center', gap: '7px',
            background: '#fff', color: '#475569', border: '1.5px solid #e2e8f0',
            padding: '9px 16px', borderRadius: '10px',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 600,
            cursor: 'pointer', transition: 'all .2s',
          }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = '#16a34a'; e.currentTarget.style.color = '#16a34a'; e.currentTarget.style.background = '#f0fdf4' }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.color = '#475569'; e.currentTarget.style.background = '#fff' }}
          >
            <i className="fa-solid fa-print" /> Print
          </button>
          <button onClick={exportCSV} style={{
            display: 'inline-flex', alignItems: 'center', gap: '7px',
            background: '#16a34a', color: '#fff', border: 'none',
            padding: '10px 18px', borderRadius: '10px',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 10px rgba(22,163,74,.3)', transition: 'all .2s',
          }}
            onMouseEnter={e => { e.currentTarget.style.background = '#15803d'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.background = '#16a34a'; e.currentTarget.style.transform = '' }}
          >
            <i className="fa-solid fa-file-arrow-down" /> Export CSV
          </button>
        </div>
      </div>

      {/* ── Date Filter Bar ── */}
      <div style={{
        background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px',
        padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '10px',
        flexWrap: 'wrap', marginBottom: '20px', boxShadow: CARD_SHADOW,
      }}>
        <i className="fa-regular fa-calendar-days" style={{ color: '#94a3b8', fontSize: '14px' }} />
        <label style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.4px' }}>From</label>
        <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setRange('') }} style={{
          padding: '8px 12px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
          fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
          background: '#f5f7fa', outline: 'none', cursor: 'pointer',
        }}
          onFocus={e => { e.target.style.borderColor = '#16a34a'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)' }}
          onBlur={e  => { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = 'none' }}
        />
        <label style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.4px' }}>To</label>
        <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setRange('') }} style={{
          padding: '8px 12px', border: '1.5px solid #e2e8f0', borderRadius: '9px',
          fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', color: '#1e293b',
          background: '#f5f7fa', outline: 'none', cursor: 'pointer',
        }}
          onFocus={e => { e.target.style.borderColor = '#16a34a'; e.target.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)' }}
          onBlur={e  => { e.target.style.borderColor = '#e2e8f0'; e.target.style.boxShadow = 'none' }}
        />
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginLeft: 'auto' }}>
          {rangeBtns.map(({ key, label }) => {
            const isAct = range === key
            return (
              <button key={key} onClick={() => applyRange(key)} style={{
                padding: '7px 13px', borderRadius: '8px',
                border:     `1px solid ${isAct ? '#16a34a' : '#e2e8f0'}`,
                background: isAct ? '#16a34a' : '#f5f7fa',
                color:      isAct ? '#fff'    : '#64748b',
                fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '12px',
                fontWeight: isAct ? 700 : 500, cursor: 'pointer', transition: 'all .18s',
              }}
                onMouseEnter={e => { if (!isAct) { e.currentTarget.style.borderColor = '#16a34a'; e.currentTarget.style.color = '#16a34a'; e.currentTarget.style.background = '#f0fdf4' } }}
                onMouseLeave={e => { if (!isAct) { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.color = '#64748b'; e.currentTarget.style.background = '#f5f7fa' } }}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Stat Cards ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: '14px', marginBottom: '22px' }} className="rpt-stats">
        <StatCard
          borderColor="#10b981" iconBg="#d1fae5" iconColor="#10b981"
          icon="sack-dollar" bgIcon="arrow-trend-up" bgIconColor="#10b981"
          label="Total Revenue"
          value={isLoading ? '—' : fmt(stats.totalRevenue ?? 0)}
          trendUp={trendRevenue != null ? trendRevenue >= 0 : undefined}
          trendText={trendRevenue != null ? `${trendRevenue >= 0 ? '+' : ''}${trendRevenue}%` : undefined}
        />
        <StatCard
          borderColor="#0d9488" iconBg="#ccfbf1" iconColor="#0d9488"
          icon="coins" bgIcon="chart-line" bgIconColor="#0d9488"
          label="Total Profit"
          value={isLoading ? '—' : fmt(totalProfit)}
          trendUp={trendProfit != null ? trendProfit >= 0 : undefined}
          trendText={trendProfit != null ? `${trendProfit >= 0 ? '+' : ''}${trendProfit}%` : undefined}
        />
        <StatCard
          borderColor="#dc2626" iconBg="#fee2e2" iconColor="#dc2626"
          icon="receipt" bgIcon="file-invoice-dollar" bgIconColor="#dc2626"
          label="Total Expense"
          value={isLoading ? '—' : fmt(totalExpense)}
          trendUp={undefined} trendText={undefined}
        />
        <StatCard
          borderColor={isNetLoss ? '#dc2626' : '#16a34a'} iconBg={isNetLoss ? '#fee2e2' : '#dcfce7'} iconColor={isNetLoss ? '#dc2626' : '#16a34a'}
          icon={isNetLoss ? 'arrow-trend-down' : 'chart-simple'} bgIcon="scale-balanced" bgIconColor={isNetLoss ? '#dc2626' : '#16a34a'}
          label="Net Profit"
          value={isLoading ? '—' : fmt(netProfit)}
          trendUp={undefined} trendText={undefined}
        />
        <StatCard
          borderColor="#16a34a" iconBg="#dcfce7" iconColor="#16a34a"
          icon="bag-shopping" bgIcon="layer-group" bgIconColor="#16a34a"
          label="Total Orders"
          value={isLoading ? '—' : (stats.totalOrders ?? 0).toLocaleString()}
          trendUp={trendOrders != null ? trendOrders >= 0 : undefined}
          trendText={trendOrders != null ? `${trendOrders >= 0 ? '+' : ''}${trendOrders}%` : undefined}
        />
        <StatCard
          borderColor="#6366f1" iconBg="#ede9fe" iconColor="#6366f1"
          icon="store" bgIcon="signal" bgIconColor="#6366f1"
          label="Active Shops"
          value={isLoading ? '—' : (stats.activeShops ?? 0).toString()}
          trendUp={undefined} trendText={undefined}
        />
        <StatCard
          borderColor="#f59e0b" iconBg="#fef3c7" iconColor="#f59e0b"
          icon="user-tie" bgIcon="users" bgIconColor="#f59e0b"
          label="Active Order Takers"
          value={isLoading ? '—' : (stats.activeSalesmen ?? 0).toString()}
          trendUp={undefined} trendText={undefined}
        />
      </div>

      {/* ── Charts Row ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px', marginBottom: '22px' }} className="rpt-charts-row">

        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', boxShadow: CARD_SHADOW }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', color: '#1e293b' }}>
                <i className="fa-solid fa-chart-line" style={{ color: '#16a34a', marginRight: '7px' }} />Monthly Sales Revenue
              </div>
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                January – December {new Date().getFullYear()}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              {[{ color: '#16a34a', label: 'Revenue' }, { color: '#10b981', label: 'Profit' }].map(({ color, label }) => (
                <div key={label} style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: '#64748b', fontWeight: 500 }}>
                  <div style={{ width: '9px', height: '9px', borderRadius: '50%', background: color }} />{label}
                </div>
              ))}
            </div>
          </div>
          {isLoading
            ? <Skeleton h="160px" r="10px" />
            : <SalesLineChart monthlyRevenue={data?.monthlyRevenue} monthlyProfit={data?.monthlyProfit} />
          }
        </div>

        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', boxShadow: CARD_SHADOW }}>
          <div style={{ marginBottom: '16px' }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', color: '#1e293b' }}>
              <i className="fa-solid fa-chart-pie" style={{ color: '#6366f1', marginRight: '7px' }} />Sales by City
            </div>
            <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>Top performing cities</div>
          </div>
          {isLoading
            ? <div style={{ display: 'flex', justifyContent: 'center', padding: '20px' }}><Skeleton w="150px" h="150px" r="50%" /></div>
            : <DonutChart cityData={data?.cityBreakdown} />
          }
        </div>
      </div>

      {/* ── Bottom Row: Tables ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '22px' }} className="rpt-bottom-row">

        {/* Top Order Takers */}
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', boxShadow: CARD_SHADOW, overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px' }}>
              <i className="fa-solid fa-trophy" style={{ color: '#f59e0b', marginRight: '7px' }} />Top Order Takers
            </div>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>By Revenue</span>
          </div>
          {isLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {Array(5).fill(0).map((_, i) => <Skeleton key={i} h="32px" />)}
            </div>
          ) : !data?.topSalesmen?.length ? (
            <div style={{ textAlign: 'center', color: '#94a3b8', padding: '30px 0', fontSize: '13px' }}>No sales data in this period</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['#', 'Name', 'Orders', 'Revenue'].map(h => (
                      <th key={h} style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', padding: '8px 10px', textAlign: 'left', borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedSalesmen.map((s, i) => {
                    const rs = rankStyle((salesmenPage - 1) * REPORTS_PAGE_SIZE + i)
                    return (
                      <tr key={s.name}
                        onMouseEnter={e => { Array.from(e.currentTarget.cells).forEach(c => c.style.background = '#f8fafc') }}
                        onMouseLeave={e => { Array.from(e.currentTarget.cells).forEach(c => c.style.background = '') }}
                      >
                        <td style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px', borderRadius: '6px', fontSize: '11px', fontWeight: 800, fontFamily: "'Plus Jakarta Sans',sans-serif", background: rs.bg, color: rs.color }}>{(salesmenPage - 1) * REPORTS_PAGE_SIZE + i + 1}</span>
                        </td>
                        <td style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9', fontWeight: 700, color: '#1e293b', fontSize: '13px' }}>
                          <i className="fa-solid fa-user-tie" style={{ color: '#94a3b8', fontSize: '11px', marginRight: '5px' }} />{s.name}
                        </td>
                        <td style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9', fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, color: '#6366f1', fontSize: '13px' }}>{s.orders}</td>
                        <td style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9', fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, color: '#10b981', fontSize: '13px' }}>Rs {s.revenue.toLocaleString()}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={salesmenPage} totalPages={salesmenTotalPages} total={topSalesmenAll.length} pageSize={REPORTS_PAGE_SIZE} onPageChange={setSalesmenPage} />
        </div>

        {/* Recent Orders */}
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', boxShadow: CARD_SHADOW, overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px' }}>
              <i className="fa-solid fa-clock-rotate-left" style={{ color: '#16a34a', marginRight: '7px' }} />Recent Orders
            </div>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Latest 8</span>
          </div>
          {isLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {Array(5).fill(0).map((_, i) => <Skeleton key={i} h="32px" />)}
            </div>
          ) : !data?.recentOrders?.length ? (
            <div style={{ textAlign: 'center', color: '#94a3b8', padding: '30px 0', fontSize: '13px' }}>No orders in this period</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['Order ID', 'Shop', 'Amount', 'Status'].map(h => (
                      <th key={h} style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', padding: '8px 10px', textAlign: 'left', borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedOrders.map(o => {
                    const st = statusStyle[o.status] ?? statusStyle.pending
                    return (
                      <tr key={o.id}
                        onMouseEnter={e => { Array.from(e.currentTarget.cells).forEach(c => c.style.background = '#f8fafc') }}
                        onMouseLeave={e => { Array.from(e.currentTarget.cells).forEach(c => c.style.background = '') }}
                      >
                        <td style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9', fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 700, color: '#16a34a', fontSize: '12.5px' }}>{o.id}</td>
                        <td style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9', fontWeight: 700, color: '#1e293b', fontSize: '13px' }}>{o.shop}</td>
                        <td style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9', fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, color: '#10b981', fontSize: '13px' }}>Rs {o.amount.toLocaleString()}</td>
                        <td style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9' }}>
                          <span style={{ padding: '2px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: st.bg, color: st.color }}>
                            <i className={`fa-solid fa-${st.icon}`} style={{ fontSize: '9px', marginRight: '3px' }} />{st.label}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={ordersPage} totalPages={ordersTotalPages} total={recentOrdersAll.length} pageSize={REPORTS_PAGE_SIZE} onPageChange={setOrdersPage} />
        </div>
      </div>

      {/* ── Shop Performance Ranking ── */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', boxShadow: CARD_SHADOW, marginBottom: '22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px' }}>
            <i className="fa-solid fa-ranking-star" style={{ color: '#6366f1', marginRight: '7px' }} />Shop Performance Ranking
          </div>
          <span style={{ fontSize: '12px', color: '#94a3b8' }}>By Orders Received</span>
        </div>

        {isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '12px' }}>
            {Array(5).fill(0).map((_, i) => <Skeleton key={i} h="40px" />)}
          </div>
        ) : !data?.topShops?.length ? (
          <div style={{ textAlign: 'center', color: '#94a3b8', padding: '30px 0', fontSize: '13px' }}>No shop data in this period</div>
        ) : (
          <>
          {pagedShops.map((s, i) => (
            <div key={s.name} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 0', borderBottom: i < pagedShops.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '13px', color: '#94a3b8', width: '20px', textAlign: 'center', flexShrink: 0 }}>{(shopsPage - 1) * REPORTS_PAGE_SIZE + i + 1}</div>
              <div style={{ width: '36px', height: '36px', borderRadius: '9px', background: 'linear-gradient(135deg,#dcfce7,#ede9fe)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', color: '#6366f1', flexShrink: 0 }}>
                <i className="fa-solid fa-store" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '13px', color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</div>
                {s.city && (
                  <div style={{ fontSize: '11.5px', color: '#94a3b8' }}>
                    <i className="fa-solid fa-location-dot" style={{ fontSize: '10px', marginRight: '3px' }} />{s.city}
                  </div>
                )}
              </div>
              <div style={{ width: '120px', flexShrink: 0 }}>
                <div style={{ height: '6px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${s.pct}%`, borderRadius: '999px', background: 'linear-gradient(90deg,#6366f1,#16a34a)', transition: 'width .6s ease' }} />
                </div>
              </div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '13px', color: '#6366f1', width: '70px', textAlign: 'right', flexShrink: 0 }}>{s.orders} orders</div>
            </div>
          ))}
          <Pagination page={shopsPage} totalPages={shopsTotalPages} total={topShopsAll.length} pageSize={REPORTS_PAGE_SIZE} onPageChange={setShopsPage} />
          </>
        )}
      </div>

      <div style={{ height: '10px' }} />
    </div>
  )
}
