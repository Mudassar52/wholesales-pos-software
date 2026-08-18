// Global platform branding — controlled from the Super Admin panel and
// shown across the Super Admin, Salesman, and Admin panels.
// Stored in localStorage since this is a frontend-only concern (no
// dedicated global-settings backend endpoint exists yet).

const KEY = 'platform_branding_settings'

export const DEFAULT_PLATFORM_SETTINGS = {
  brandName: 'WholesalePro',
  logoSrc: null,       // data URL
  pageTitle: 'WholesalePro',
}

export function loadPlatformSettings() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_PLATFORM_SETTINGS }
    return { ...DEFAULT_PLATFORM_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return { ...DEFAULT_PLATFORM_SETTINGS }
  }
}

export function savePlatformSettings(settings) {
  const merged = { ...DEFAULT_PLATFORM_SETTINGS, ...settings }
  localStorage.setItem(KEY, JSON.stringify(merged))
  // Let every open tab/component react immediately, not just on reload.
  window.dispatchEvent(new CustomEvent('platform-settings-changed', { detail: merged }))
  applyDocumentTitle(merged.pageTitle)
  return merged
}

export function applyDocumentTitle(title) {
  if (title) document.title = title
}

// React hook-free subscription helper — components can use this with useEffect.
export function subscribeToPlatformSettings(cb) {
  const handler = e => cb(e.detail || loadPlatformSettings())
  window.addEventListener('platform-settings-changed', handler)
  return () => window.removeEventListener('platform-settings-changed', handler)
}
