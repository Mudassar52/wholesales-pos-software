// Shared Product Category storage.
// Default categories ship with the app; users can add their own custom
// categories from Settings → Product Categories, and they show up
// everywhere a category dropdown is used (Product Management, etc).
// Persisted in localStorage since there is no backend endpoint for this yet.

export const DEFAULT_CATEGORIES = [
  // Food & Grocery
  'Grains', 'Flour & Atta', 'Rice', 'Pulses & Lentils', 'Spices', 'Salt & Sugar',
  'Oil & Ghee', 'Sauces & Condiments', 'Pickles & Chutneys',
  // Beverages
  'Beverages', 'Juices', 'Tea & Coffee', 'Water & Drinks',
  // Snacks & Sweets
  'Snacks', 'Biscuits & Cookies', 'Sweets', 'Chocolates & Candies', 'Dry Fruits & Nuts',
  // Dairy & Bakery
  'Dairy', 'Eggs', 'Bread & Bakery', 'Frozen',
  // Household
  'Cleaning', 'Detergent & Soap', 'Kitchen Supplies', 'Plastic & Bags',
  // Personal Care
  'Personal Care', 'Cosmetics', 'Health & Medicine',
  // Baby & Kids
  'Baby Products', 'Baby Food',
  // Packed & Instant
  'Packed Food', 'Instant Noodles', 'Canned Food',
  // Other
  'Stationery', 'Mobile Accessories', 'Other',
]

const STORAGE_KEY = 'wholesale_custom_categories'
const listeners = new Set()

function notify() {
  listeners.forEach(fn => fn())
}

export function subscribeCategories(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function getCustomCategories() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

export function getAllCategories() {
  const custom = getCustomCategories()
  const all = [...DEFAULT_CATEGORIES, ...custom]
  return [...new Set(all)]
}

export function addCustomCategory(name) {
  const clean = (name || '').trim()
  if (!clean) return { ok: false, error: 'Category name khali nahi ho sakta.' }
  const all = getAllCategories()
  if (all.some(c => c.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, error: 'Yeh category pehle se maujood hai.' }
  }
  const custom = getCustomCategories()
  custom.push(clean)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(custom))
  notify()
  return { ok: true }
}

export function deleteCustomCategory(name) {
  const custom = getCustomCategories().filter(c => c !== name)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(custom))
  notify()
}
