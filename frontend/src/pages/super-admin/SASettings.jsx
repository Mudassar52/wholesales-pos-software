import { useState, useRef, useEffect } from 'react'
import { toast } from 'react-toastify'
import { loadPlatformSettings, savePlatformSettings, DEFAULT_PLATFORM_SETTINGS } from '../../utils/platformSettings'

const ACCENT      = '#16a34a'
const SUCCESS     = '#10b981'
const CARD_SHADOW = '0 1px 3px rgba(0,0,0,.07),0 4px 16px rgba(0,0,0,.05)'

function FLabel({ icon, children }) {
  return (
    <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '5px', display: 'flex', alignItems: 'center', gap: '5px' }}>
      <i className={`fa-solid fa-${icon}`} style={{ fontSize: '10px' }} />{children}
    </div>
  )
}

function FInput({ value, onChange, placeholder, hint }) {
  const [focused, setFocused] = useState(false)
  return (
    <div>
      <input
        value={value} onChange={onChange} placeholder={placeholder}
        style={{
          width: '100%', padding: '10px 13px',
          border: `1.5px solid ${focused ? ACCENT : '#e2e8f0'}`,
          borderRadius: '9px',
          fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px',
          color: '#1e293b', background: focused ? '#fff' : '#f5f7fa',
          outline: 'none', transition: 'all .2s', boxSizing: 'border-box',
          boxShadow: focused ? '0 0 0 3px rgba(22,163,74,.1)' : 'none',
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {hint && <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '4px' }}>{hint}</div>}
    </div>
  )
}

function SCard({ iconBg, iconColor, icon, title, sub, children }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px 24px', boxShadow: CARD_SHADOW }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px', paddingBottom: '14px', borderBottom: '1px solid #e2e8f0' }}>
        <div style={{ width: '38px', height: '38px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', flexShrink: 0, background: iconBg, color: iconColor }}>
          <i className={`fa-solid fa-${icon}`} />
        </div>
        <div>
          <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '16px', color: '#1e293b' }}>{title}</div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>{sub}</div>
        </div>
      </div>
      {children}
    </div>
  )
}

export default function SASettings() {
  const [brandName,  setBrandName]  = useState(DEFAULT_PLATFORM_SETTINGS.brandName)
  const [pageTitle,  setPageTitle]  = useState(DEFAULT_PLATFORM_SETTINGS.pageTitle)
  const [logoSrc,    setLogoSrc]    = useState(null)
  const [saving,     setSaving]     = useState(false)
  const logoInputRef = useRef(null)

  useEffect(() => {
    const s = loadPlatformSettings()
    setBrandName(s.brandName)
    setPageTitle(s.pageTitle)
    setLogoSrc(s.logoSrc)
  }, [])

  function handleLogoUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Logo file must be smaller than 2MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = ev => setLogoSrc(ev.target.result)
    reader.readAsDataURL(file)
  }

  function removeLogo() {
    setLogoSrc(null)
    if (logoInputRef.current) logoInputRef.current.value = ''
  }

  function resetToDefault() {
    setBrandName(DEFAULT_PLATFORM_SETTINGS.brandName)
    setPageTitle(DEFAULT_PLATFORM_SETTINGS.pageTitle)
    removeLogo()
  }

  function handleSave() {
    setSaving(true)
    try {
      savePlatformSettings({ brandName: brandName.trim() || 'WholesalePro', pageTitle: pageTitle.trim() || 'WholesalePro', logoSrc: logoSrc || '' })
      toast.success('Platform branding saved — visible across all panels now.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      {/* Header */}
      <div style={{ marginBottom: '24px' }}>
        <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '9px' }}>
          <i className="fa-solid fa-gear" style={{ color: ACCENT }} /> Settings
        </h2>
        <p style={{ fontSize: '13px', color: '#94a3b8', marginTop: '3px' }}>
          Manage platform-wide branding shown across the Super Admin, Order Taker, and Admin panels
        </p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '640px' }}>
        <SCard iconBg="#dcfce7" iconColor={ACCENT} icon="swatchbook" title="Platform Branding" sub="This logo, name, and title appear everywhere in the app">

          {/* App / Brand Name */}
          <div style={{ marginBottom: '20px' }}>
            <FLabel icon="pen">App / Brand Name</FLabel>
            <FInput
              value={brandName}
              onChange={e => setBrandName(e.target.value)}
              placeholder="e.g. WholesalePro"
              hint="Shown in every sidebar — Super Admin, Order Taker, and Admin panels"
            />
          </div>

          {/* Page Title */}
          <div style={{ marginBottom: '20px' }}>
            <FLabel icon="window-maximize">Browser Tab Title</FLabel>
            <FInput
              value={pageTitle}
              onChange={e => setPageTitle(e.target.value)}
              placeholder="e.g. WholesalePro"
              hint="Shown in the browser tab / window title"
            />
          </div>

          {/* Logo Upload */}
          <FLabel icon="image">Platform Logo</FLabel>
          <div style={{ marginTop: '10px' }}>
            {!logoSrc && (
              <div
                onClick={() => logoInputRef.current?.click()}
                style={{ border: '2px dashed #e2e8f0', borderRadius: '12px', padding: '28px 20px', textAlign: 'center', cursor: 'pointer', background: '#f5f7fa', transition: 'all .2s' }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = ACCENT; e.currentTarget.style.background = '#f0fdf4' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.background = '#f5f7fa' }}
              >
                <i className="fa-solid fa-cloud-arrow-up" style={{ fontSize: '28px', color: '#94a3b8', marginBottom: '8px', display: 'block' }} />
                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#1e293b', marginBottom: '4px' }}>Click to upload logo</div>
                <div style={{ fontSize: '12px', color: '#94a3b8' }}>PNG, JPG, SVG · Max 2MB · Recommended: 64×64px</div>
              </div>
            )}

            {logoSrc && (
              <div style={{ marginTop: '4px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <i className="fa-solid fa-check-circle" style={{ color: SUCCESS }} /> Logo Uploaded
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ position: 'relative', display: 'inline-block' }}>
                    <img src={logoSrc} alt="logo" style={{ width: '64px', height: '64px', objectFit: 'cover', borderRadius: '12px', border: '1.5px solid #e2e8f0', display: 'block' }} />
                    <button onClick={removeLogo} title="Remove logo"
                      style={{ position: 'absolute', top: '-8px', right: '-8px', width: '22px', height: '22px', background: '#ef4444', color: '#fff', borderRadius: '50%', border: 'none', cursor: 'pointer', fontSize: '11px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <i className="fa-solid fa-xmark" />
                    </button>
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#94a3b8' }}>Logo ready · Will appear in every panel's sidebar</div>
                </div>
              </div>
            )}
            <input ref={logoInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleLogoUpload} />
          </div>

          {/* Live Preview */}
          <div style={{ background: '#f5f7fa', border: '1.5px solid #e2e8f0', borderRadius: '12px', padding: '16px 20px', marginTop: '20px' }}>
            <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <i className="fa-solid fa-eye" /> Live Preview — Sidebar
            </div>
            <div style={{ background: '#1e293b', borderRadius: '10px', padding: '12px 18px', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '9px', background: 'linear-gradient(135deg,#16a34a,#6366f1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '15px', color: '#fff', flexShrink: 0, overflow: 'hidden' }}>
                {logoSrc
                  ? <img src={logoSrc} alt="logo" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '9px' }} />
                  : <i className="fa-solid fa-store" />}
              </div>
              <div style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", fontWeight: 800, fontSize: '15px', color: '#fff', letterSpacing: '.3px' }}>
                {brandName || 'WholesalePro'}
              </div>
            </div>
          </div>
        </SCard>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'flex-end' }}>
          <button onClick={resetToDefault} style={{
            padding: '10px 18px', borderRadius: '9px', border: '1.5px solid #e2e8f0',
            background: '#f5f7fa', color: '#64748b',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 600, cursor: 'pointer',
          }}
            onMouseEnter={e => e.currentTarget.style.background = '#e2e8f0'}
            onMouseLeave={e => e.currentTarget.style.background = '#f5f7fa'}
          >Reset to Default</button>
          <button onClick={handleSave} style={{
            display: 'inline-flex', alignItems: 'center', gap: '7px',
            background: ACCENT, color: '#fff', border: 'none',
            padding: '10px 22px', borderRadius: '10px',
            fontFamily: "'Plus Jakarta Sans',sans-serif", fontSize: '13px', fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 10px rgba(22,163,74,.3)', transition: 'all .2s',
          }}
            onMouseEnter={e => { e.currentTarget.style.background = '#15803d'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.background = ACCENT; e.currentTarget.style.transform = '' }}
          >
            <i className="fa-solid fa-floppy-disk" /> {saving ? 'Saving...' : 'Save Branding'}
          </button>
        </div>
      </div>
    </div>
  )
}
