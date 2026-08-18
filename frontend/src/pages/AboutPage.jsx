import { useNavigate } from 'react-router-dom'

const GRAD = 'linear-gradient(135deg,#16a34a 0%,#6366f1 100%)'
const WA = 'https://wa.me/923287458137?text=Assalam%20o%20Alaikum%2C%20I%20want%20to%20know%20more%20about%20TechRiwaayat.'

const SERVICES = [
  {
    icon: 'code',
    title: 'Web Development',
    desc: 'Custom, fast and modern websites — from marketing sites to full web apps — built to grow with your business.',
  },
  {
    icon: 'mobile-screen-button',
    title: 'Mobile App Development',
    desc: 'Android and iOS apps that put your business in your customers\u2019 (and your team\u2019s) pocket.',
  },
  {
    icon: 'robot',
    title: 'AI Automation & Agentic AI',
    desc: 'Smart automation and AI agents that handle repetitive work, so your team can focus on what matters.',
  },
  {
    icon: 'shop',
    title: 'Business & POS Software',
    desc: 'Complete business management and point-of-sale systems — like WholesalePro — built for real-world operations.',
  },
  {
    icon: 'wordpress',
    title: 'WordPress Development',
    desc: 'Elementor-based and custom WordPress builds, WooCommerce stores and complete theme customization.',
    brand: true,
  },
  {
    icon: 'magnifying-glass-chart',
    title: 'SEO Services',
    desc: 'On-page and technical SEO to help your website get found and rank where your customers are searching.',
  },
]

const WHY = [
  { icon: 'bolt', title: 'Built for real businesses', desc: 'Every product is shaped around how local businesses actually work — not generic templates.' },
  { icon: 'language', title: 'Urdu + English support', desc: 'Interfaces and support that speak your language, literally.' },
  { icon: 'headset', title: 'Ongoing support', desc: 'We don\u2019t disappear after launch — setup help and support are part of the deal.' },
]

export default function AboutPage() {
  const navigate = useNavigate()

  return (
    <div className="ab" style={{ fontFamily: "'Plus Jakarta Sans',sans-serif", color: 'var(--ink)', background: 'var(--bg)', minHeight: '100vh' }}>

      {/* NAV */}
      <header style={{ position: 'sticky', top: 0, zIndex: 100, padding: '14px 0' }}>
        <div style={{ maxWidth: '1180px', margin: '0 auto', padding: '0 22px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: '60px', padding: '0 10px 0 16px', borderRadius: '999px', background: 'var(--glass)', backdropFilter: 'blur(14px)', border: '1px solid var(--line)', boxShadow: '0 2px 10px rgba(2,8,23,.05)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '11px', cursor: 'pointer' }} onClick={() => navigate('/')}>
              <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: GRAD, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 900, fontSize: '20px', boxShadow: '0 6px 14px rgba(22,163,74,.4)' }}>W</div>
              <div>
                <div style={{ fontSize: '18px', fontWeight: 800, lineHeight: 1 }}>WholesalePro</div>
                <div style={{ fontSize: '9.5px', color: 'var(--muted)', letterSpacing: '1.5px', fontWeight: 600 }}>BY TECHRIWAAYAT</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
              <a href="#/" onClick={() => navigate('/')} style={{ fontWeight: 600, fontSize: '14px', color: 'var(--muted)', textDecoration: 'none', marginRight: '6px' }}>
                <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }} />Back to Home
              </a>
              <button onClick={() => navigate('/login')} style={{ display: 'inline-flex', alignItems: 'center', gap: '9px', fontWeight: 700, fontSize: '14px', border: 'none', borderRadius: '999px', padding: '11px 20px', cursor: 'pointer', background: GRAD, color: '#fff', boxShadow: '0 6px 18px rgba(22,163,74,.35)' }}>
                <i className="fa-solid fa-right-to-bracket" /> Login
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* HERO */}
      <section style={{ padding: '56px 22px 40px', maxWidth: '900px', margin: '0 auto', textAlign: 'center' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '13px', letterSpacing: '1px', textTransform: 'uppercase', color: '#15803d', background: 'var(--chip)', padding: '7px 15px', borderRadius: '999px', border: '1px solid var(--chip-bd)' }}>
          <i className="fa-solid fa-building" /> About Us
        </span>
        <h1 style={{ fontSize: '42px', lineHeight: 1.15, fontWeight: 900, letterSpacing: '-1px', margin: '20px 0 0' }}>
          We are <span style={{ background: GRAD, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>TechRiwaayat</span>
        </h1>
        <p style={{ fontSize: '17px', color: 'var(--muted)', margin: '18px auto 0', maxWidth: '640px' }}>
          A digital agency that builds practical, real-world software — websites, mobile apps, AI automation
          and complete business systems like WholesalePro — for businesses in Pakistan and beyond.
        </p>
      </section>

      {/* SERVICES */}
      <section style={{ padding: '20px 22px 60px', maxWidth: '1180px', margin: '0 auto' }}>
        <h2 style={{ fontSize: '26px', fontWeight: 800, textAlign: 'center', marginBottom: '8px' }}>What we do</h2>
        <p style={{ textAlign: 'center', color: 'var(--muted)', marginBottom: '30px' }}>End-to-end digital services under one roof.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: '16px' }} className="ab-services">
          {SERVICES.map(s => (
            <div key={s.title} style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: '16px', padding: '22px', boxShadow: 'var(--shadow)' }}>
              <div style={{ width: '46px', height: '46px', borderRadius: '12px', background: 'var(--chip)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#16a34a', fontSize: '19px', marginBottom: '14px' }}>
                <i className={`fa-${s.brand ? 'brands' : 'solid'} fa-${s.icon}`} />
              </div>
              <div style={{ fontWeight: 800, fontSize: '15.5px', marginBottom: '6px' }}>{s.title}</div>
              <div style={{ fontSize: '13.5px', color: 'var(--muted)', lineHeight: 1.6 }}>{s.desc}</div>
            </div>
          ))}
        </div>
      </section>

      {/* WHY */}
      <section style={{ padding: '0 22px 60px', maxWidth: '1180px', margin: '0 auto' }}>
        <div style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '20px', padding: '36px', display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: '24px' }} className="ab-why">
          {WHY.map(w => (
            <div key={w.title} style={{ textAlign: 'center' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: GRAD, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '18px', margin: '0 auto 12px' }}>
                <i className={`fa-solid fa-${w.icon}`} />
              </div>
              <div style={{ fontWeight: 800, fontSize: '15px', marginBottom: '6px' }}>{w.title}</div>
              <div style={{ fontSize: '13.5px', color: 'var(--muted)', lineHeight: 1.6 }}>{w.desc}</div>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section style={{ padding: '0 22px 70px', maxWidth: '900px', margin: '0 auto', textAlign: 'center' }}>
        <div style={{ background: GRAD, borderRadius: '24px', padding: '44px 30px', color: '#fff' }}>
          <h2 style={{ fontSize: '24px', fontWeight: 800, marginBottom: '10px' }}>Want to build something with us?</h2>
          <p style={{ opacity: .92, marginBottom: '22px', fontSize: '14.5px' }}>Tell us about your business and we'll get back to you.</p>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <a href={WA} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '9px', fontWeight: 700, fontSize: '14px', borderRadius: '999px', padding: '13px 24px', background: '#25D366', color: '#fff', textDecoration: 'none' }}>
              <i className="fa-brands fa-whatsapp" /> Chat on WhatsApp
            </a>
            <a href="tel:+923287458137" style={{ display: 'inline-flex', alignItems: 'center', gap: '9px', fontWeight: 700, fontSize: '14px', borderRadius: '999px', padding: '13px 24px', background: 'rgba(255,255,255,.18)', color: '#fff', textDecoration: 'none', border: '1.5px solid rgba(255,255,255,.4)' }}>
              <i className="fa-solid fa-phone" /> 0328 7458137
            </a>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer style={{ background: '#0b1220', padding: '30px 22px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
        © {new Date().getFullYear()} WholesalePro — by TechRiwaayat. All rights reserved.
      </footer>

      <style>{`
        .ab{
          --bg:#eef3f9;--panel:#ffffff;--card:#ffffff;--soft:#f4f7fb;
          --ink:#1e293b;--muted:#64748b;--line:#e2e8f0;
          --chip:#dcfce7;--chip-bd:#bbf7d0;
          --glass:rgba(255,255,255,.82);
          --shadow:0 1px 3px rgba(0,0,0,.07),0 10px 30px rgba(2,8,23,.06);
        }
        @media(max-width:860px){
          .ab-services{ grid-template-columns: repeat(2,1fr) !important; }
          .ab-why{ grid-template-columns: 1fr !important; gap: 20px !important; }
        }
        @media(max-width:560px){
          .ab-services{ grid-template-columns: 1fr !important; }
        }
      `}</style>
    </div>
  )
}
