// Shared Expense storage + period helpers.
// Expenses are persisted in localStorage (no backend endpoint for this yet),
// same convention as Suppliers/Purchases. Dashboard & Reports read from here
// so the "Total Expense" / "Net Profit" stat cards always match the
// Expenses page.

const STORE_KEY = 'wholesale_expenses'

export function loadExpenses() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]') } catch { return [] }
}

export function saveExpenses(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list)) } catch {}
  // Same-tab listeners (Dashboard/Reports stat cards) rely on this to refresh
  // immediately — the native 'storage' event only fires in *other* tabs.
  window.dispatchEvent(new Event('storage'))
}

// Mirrors the date-range logic used on the Expenses page filter so all three
// screens (Expenses / Dashboard / Reports) agree on what "this week" etc. means.
export function isExpenseWithinPeriod(expense, period) {
  const d = new Date(expense.date)
  const now = new Date()
  if (period === 'daily' || period === 'today') {
    return d.toDateString() === now.toDateString()
  }
  if (period === 'weekly' || period === 'week') {
    const start = new Date(now)
    start.setDate(now.getDate() - now.getDay())
    start.setHours(0, 0, 0, 0)
    return d >= start
  }
  if (period === 'monthly' || period === 'month') {
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
  }
  if (period === 'yearly' || period === 'year') {
    return d.getFullYear() === now.getFullYear()
  }
  return true // 'all'
}

export function expensesForPeriod(period) {
  return loadExpenses().filter(e => isExpenseWithinPeriod(e, period))
}

export function totalExpenseForPeriod(period) {
  return expensesForPeriod(period).reduce((s, e) => s + (Number(e.amount) || 0), 0)
}

// For the Reports page, which filters by an explicit From/To date range
// rather than the Dashboard's daily/weekly/monthly buckets.
export function totalExpenseInRange(fromISO, toISO) {
  const from = fromISO ? new Date(fromISO) : null
  const to = toISO ? new Date(toISO) : null
  if (to) to.setHours(23, 59, 59, 999)
  return loadExpenses()
    .filter(e => {
      const d = new Date(e.date)
      if (from && d < from) return false
      if (to && d > to) return false
      return true
    })
    .reduce((s, e) => s + (Number(e.amount) || 0), 0)
}

// Dashboard's periodData ships pre-formatted lakh-style strings like
// '2,10,000' — strip everything but digits/sign/decimal so it can be used
// in arithmetic (e.g. Net Profit = Gross Profit − Expenses).
export function parseFormattedNumber(val) {
  if (typeof val === 'number') return val
  const n = Number(String(val ?? '0').replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

// Pakistani/Indian lakh-style grouping (e.g. 3600000 -> "36,00,000"),
// matching the formatting already used across the dashboard's period stats.
export function fmtLakh(n) {
  const num = Number(n) || 0
  const sign = num < 0 ? '-' : ''
  return sign + Math.abs(num).toLocaleString('en-IN')
}
