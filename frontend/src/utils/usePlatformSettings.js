import { useState, useEffect } from 'react'
import { loadPlatformSettings, subscribeToPlatformSettings, applyDocumentTitle } from './platformSettings'

// Gives any component live access to the platform-wide branding
// (logo, brand name, page title) set from the Super Admin panel.
export default function usePlatformSettings() {
  const [settings, setSettings] = useState(loadPlatformSettings)

  useEffect(() => {
    applyDocumentTitle(settings.pageTitle)
    const unsub = subscribeToPlatformSettings(setSettings)
    return unsub
  }, [])

  return settings
}
