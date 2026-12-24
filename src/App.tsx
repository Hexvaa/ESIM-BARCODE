import { useState, useRef, useEffect } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { supabase, type Profile } from './lib/supabase'
import { readQrFromFile } from './lib/qrImage'
import { DATA_OPTIONS, DURATION_OPTIONS, REGION_OPTIONS } from './lib/regions'

// ── types ──────────────────────────────────────────────────────────────────
type ESim = { lpa: string; smdp: string; activationCode: string; iosUrl: string; androidUrl: string }
type ThemeMode = 'dark' | 'light'

const FONT = 'Plus Jakarta Sans, sans-serif'
const HEAD = 'Space Grotesk, sans-serif'
const MONO = 'JetBrains Mono, monospace'
const ADMIN_WA = '6283135085392'

// ── theme tokens (satu palet teal untuk seluruh UI) ────────────────────────
const DARK = {
  bg: '#0a0f0d',
  pageBg: 'radial-gradient(ellipse 80% 45% at 50% -8%, rgba(45,212,160,0.14), transparent 70%), #0a0f0d',
  glass: 'rgba(16,26,22,0.72)',
  glassBorder: 'rgba(45,212,160,0.16)',
  border: '#1f2e27',
  borderSub: 'rgba(255,255,255,0.06)',
  text: '#e8f0ec',
  muted: '#8aa597',
  dim: '#5b7468',
  teal: '#2dd4a0',
  tealGrad: 'linear-gradient(135deg,#2dd4a0,#14b88a)',
  onTeal: '#06241b',
  tealDim: 'rgba(45,212,160,0.14)',
  tealFaint: 'rgba(45,212,160,0.07)',
  error: '#f07171',
  shadow: '0 20px 60px rgba(0,0,0,0.45)',
  inputBg: 'rgba(0,0,0,0.32)',
  isDark: true,
}
const LIGHT: typeof DARK = {
  bg: '#eef6f4',
  pageBg: 'radial-gradient(ellipse 80% 45% at 50% -8%, rgba(13,148,136,0.16), transparent 70%), #eef6f4',
  glass: 'rgba(255,255,255,0.72)',
  glassBorder: 'rgba(13,148,136,0.2)',
  border: '#cfe3de',
  borderSub: 'rgba(15,118,110,0.12)',
  text: '#0f1f1b',
  muted: '#456059',
  dim: '#7a948b',
  teal: '#0f766e',
  tealGrad: 'linear-gradient(135deg,#14a89b,#0f766e)',
  onTeal: '#ffffff',
  tealDim: 'rgba(15,118,110,0.12)',
  tealFaint: 'rgba(15,118,110,0.06)',
  error: '#c2362f',
  shadow: '0 10px 40px rgba(15,118,110,0.12)',
  inputBg: 'rgba(255,255,255,0.8)',
  isDark: false,
}
type Theme = typeof DARK

const glass = (t: Theme): React.CSSProperties => ({
  background: t.glass,
  backdropFilter: 'blur(24px) saturate(140%)',
  WebkitBackdropFilter: 'blur(24px) saturate(140%)',
  border: `1px solid ${t.glassBorder}`,
  boxShadow: t.shadow,
})

// ── URL helpers ────────────────────────────────────────────────────────────
function regionToCode(region: string): string {
  const chars = [...region]
  const cp0 = chars[0]?.codePointAt(0) ?? 0
  const cp1 = chars[1]?.codePointAt(0) ?? 0
  if (cp0 >= 0x1f1e6 && cp0 <= 0x1f1ff && cp1 >= 0x1f1e6 && cp1 <= 0x1f1ff)
    return (String.fromCharCode(cp0 - 0x1f1a5) + String.fromCharCode(cp1 - 0x1f1a5)).toUpperCase()
  return encodeURIComponent(region)
}
function codeToRegion(code: string): string {
  if (/^[A-Z]{2}$/.test(code)) {
    const cp0 = code.charCodeAt(0) + 0x1f1a5
    const cp1 = code.charCodeAt(1) + 0x1f1a5
    const emoji = String.fromCodePoint(cp0) + String.fromCodePoint(cp1)
    const found = REGION_OPTIONS.find((r) => [...r][0]?.codePointAt(0) === cp0 && [...r][1]?.codePointAt(0) === cp1)
    return found || emoji + ' ' + code
  }
  return decodeURIComponent(code)
}
function encodeLogoForUrl(logo: string): string {
  const imgur = logo.match(/i\.imgur\.com\/([^/?#]+)/)
  if (imgur) return imgur[1]
  const ibb = logo.match(/i\.ibb\.co\/([^/?#]+\/[^/?#]+)/)
  if (ibb) return 'bb:' + ibb[1]
  return encodeURIComponent(logo)
}
function decodeLogoFromUrl(val: string): string {
  if (val.startsWith('bb:')) return `https://i.ibb.co/${val.slice(3)}`
  if (!val.startsWith('http')) return `https://i.imgur.com/${val}`
  return decodeURIComponent(val)
}
function buildShareUrl(lpa: string, customDomain?: string, pkg?: { data?: string; duration?: string; region?: string }, userId?: string, logoShareUrl?: string): string {
  const base = customDomain
    ? `https://${customDomain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`
    : window.location.origin + window.location.pathname
  let url = `${base}?lpa=${lpa.trim().replace(/ /g, '+')}`
  if (pkg?.data) url += `&d=${pkg.data.replace('GB', '')}`
  if (pkg?.duration) url += `&t=${pkg.duration.replace(/\s*Hari/i, '')}`
  if (pkg?.region) url += `&r=${regionToCode(pkg.region)}`
  if (userId) url += `&u=${userId.slice(0, 8)}`
  if (logoShareUrl) url += `&lg=${encodeLogoForUrl(logoShareUrl)}`
  return url
}
const qs = () => new URLSearchParams(window.location.search)
const getLPAFromUrl = () => qs().get('lpa')
function getLogoFromUrl(): string | null {
  const lg = qs().get('lg') || qs().get('logo')
  return lg ? decodeLogoFromUrl(lg) : null
}
function getThemeFromUrl(): ThemeMode | null {
  const v = qs().get('theme')
  return v === 'light' || v === 'dark' ? v : null
}
function getPkgFromUrl() {
  const d = qs().get('d') || ''
  const t = qs().get('t') || ''
  const r = qs().get('r') || ''
  return {
    data: d ? (/(GB|MB)$/i.test(d) ? d : d + 'GB') : '',
    duration: t ? (t.toLowerCase().includes('hari') ? t : t + ' Hari') : '',
    region: r ? codeToRegion(r) : '',
  }
}

// ── LPA parsing ────────────────────────────────────────────────────────────
function parseLPA(raw: string): ESim | null {
  let str = raw.trim()
  const carddata = str.match(/[?&]carddata=([^&]+)/i)
  if (carddata) str = decodeURIComponent(carddata[1])
  const inner = str.startsWith('LPA:1$') ? str.slice(6) : str
  const parts = inner.split('$')
  if (parts.length < 2 || !parts[0] || !parts[1]) return null
  const [smdp, activationCode] = parts
  return {
    lpa: `LPA:1$${smdp}$${activationCode}`,
    smdp,
    activationCode,
    iosUrl: `https://esimsetup.apple.com/esim_qrcode_provisioning?carddata=LPA:1$${smdp}$${activationCode}`,
    androidUrl: `https://esimsetup.android.com/esim_qrcode_provisioning?carddata=LPA:1$${smdp}$${activationCode}`,
  }
}
function extractLPAsFromText(text: string): string[] {
  const fromLPA = text.match(/LPA:1\$[^\s$]+\$[^\s]+/gi) || []
  const fromACS: string[] = []
  const fromURL: string[] = []
  let m
  const acs = /Activation Code String:\s*(LPA:1\$[^\s$]+\$[^\s]+)/gi
  while ((m = acs.exec(text)) !== null) fromACS.push(m[1])
  const url = /carddata=(LPA:1[^&\s]+)/gi
  while ((m = url.exec(text)) !== null) fromURL.push(decodeURIComponent(m[1]))
  const seen = new Set<string>()
  return [...fromLPA, ...fromACS, ...fromURL].filter((s) => {
    const k = s.toUpperCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
function parseAll(text: string): { results: ESim[]; skipped: number } {
  const embedded = extractLPAsFromText(text)
  if (embedded.length > 0) return { results: embedded.map(parseLPA).filter(Boolean) as ESim[], skipped: 0 }
  const results: ESim[] = []
  let skipped = 0
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const r = parseLPA(line)
    if (r) results.push(r)
    else skipped++
  }
  return { results, skipped }
}
const unwrapCarddata = (s: string) =>
  s.split('\n').map((line) => { const m = line.match(/[?&]carddata=([^&]+)/i); return m ? decodeURIComponent(m[1]) : line }).join('\n')

function copyText(text: string) {
  const fallback = () => {
    const el = document.createElement('textarea')
    el.value = text
    el.style.cssText = 'position:fixed;opacity:0;top:0;left:0'
    document.body.appendChild(el); el.focus(); el.select()
    document.execCommand('copy'); document.body.removeChild(el)
  }
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(fallback)
  else fallback()
}

function getFlagImg(option: string): { src: string; label: string } | null {
  const chars = [...option]
  const cp0 = chars[0]?.codePointAt(0) ?? 0
  const cp1 = chars[1]?.codePointAt(0) ?? 0
  if (cp0 < 0x1f1e6 || cp0 > 0x1f1ff || cp1 < 0x1f1e6 || cp1 > 0x1f1ff) return null
  const code = (String.fromCharCode(cp0 - 0x1f1a5) + String.fromCharCode(cp1 - 0x1f1a5)).toLowerCase()
  return { src: `https://flagcdn.com/w20/${code}.png`, label: chars.slice(2).join('').trim() }
}
const regionLabel = (r: string) => getFlagImg(r)?.label ?? r.replace(/^\S+\s*/, '')

function useWibClock() {
  const [clock, setClock] = useState('')
  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour12: false }))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])
  return clock
}

// ── small UI pieces ────────────────────────────────────────────────────────
const Svg = ({ children, size = 14, sw = 2.2 }: { children: React.ReactNode; size?: number; sw?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)
const CheckIcon = ({ size = 14 }: { size?: number }) => <Svg size={size} sw={3}><polyline points="20 6 9 17 4 12" /></Svg>
const CopyIcon = ({ size = 14 }: { size?: number }) => <Svg size={size}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" /></Svg>
const Chevron = ({ open, color }: { open: boolean; color: string }) => (
  <span style={{ color, display: 'inline-flex', transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }}><Svg size={14}><polyline points="6 9 12 15 18 9" /></Svg></span>
)

function HBtn({ style, hover, children, ...rest }: { style: React.CSSProperties; hover?: React.CSSProperties } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const [h, setH] = useState(false)
  return (
    <button {...rest} style={{ ...style, ...(h && !rest.disabled ? hover : null) }} onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}>
      {children}
    </button>
  )
}

// True on phone-width screens (CSS media queries cannot drive inline styles).
function usePhone() {
  const q = '(max-width: 640px)'
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setPhone(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return phone
}

function Title({ t, size = 28 }: { t: Theme; size?: number }) {
  return (
    <h1 style={{ fontFamily: HEAD, fontWeight: 700, fontSize: size, lineHeight: 1.3, letterSpacing: '0', margin: 0, paddingBottom: 2, color: t.text }}>
      <span style={{ color: t.teal }}>eSIM</span> Roaming Kamu
    </h1>
  )
}

function ClockPill({ clock, t }: { clock: string; t: Theme }) {
  if (!clock) return null
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: t.tealDim, border: `1px solid ${t.glassBorder}`, borderRadius: 999, padding: '4px 14px' }}>
      <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 500, color: t.teal, letterSpacing: '0.05em' }}>{clock} WIB</span>
    </div>
  )
}

function Brand({ t }: { t: Theme }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ width: 26, height: 26, borderRadius: 8, background: t.tealGrad, color: t.onTeal, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Svg size={15} sw={2.6}><path d="M5 20v-4M10 20v-8M15 20V8M20 20V4" /></Svg>
      </div>
      <span style={{ fontFamily: HEAD, fontWeight: 700, fontSize: 16, color: t.text }}>ToleeSim</span>
    </div>
  )
}

function ThemeToggle({ mode, setMode, t }: { mode: ThemeMode; setMode: (m: ThemeMode) => void; t: Theme }) {
  const icons: Record<ThemeMode, React.ReactNode> = {
    light: <Svg size={14}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Svg>,
    dark: <Svg size={14}><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" /></Svg>,
  }
  return (
    <div style={{ display: 'inline-flex', ...glass(t), borderRadius: 999, padding: 3, gap: 2, boxShadow: 'none' }}>
      {(['light', 'dark'] as const).map((m) => (
        <button key={m} onClick={() => setMode(m)} aria-label={m === 'light' ? 'Mode terang' : 'Mode gelap'}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 28, borderRadius: 999, border: 'none', background: mode === m ? t.teal : 'transparent', color: mode === m ? t.onTeal : t.muted, cursor: 'pointer', transition: 'all 0.2s' }}>
          {icons[m]}
        </button>
      ))}
    </div>
  )
}

function CopyButton({ text, t }: { text: string; t: Theme }) {
  const [copied, setCopied] = useState(false)
  return (
    <button onClick={() => { copyText(text); setCopied(true); setTimeout(() => setCopied(false), 1200) }}
      style={{ background: copied ? t.tealDim : 'transparent', border: 'none', borderLeft: `1px solid ${t.borderSub}`, color: copied ? t.teal : t.muted, padding: '0 14px', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, alignSelf: 'stretch', transition: 'all 0.15s' }}>
      {copied ? <><CheckIcon size={11} />Tersalin</> : <><CopyIcon size={11} />Salin</>}
    </button>
  )
}

function CopyAllButton({ esim, t, compact }: { esim: ESim; t: Theme; compact?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <HBtn onClick={() => { copyText(`SM-DP+ SERVER : ${esim.smdp}\nKODE AKTIVASI : ${esim.activationCode}`); setCopied(true); setTimeout(() => setCopied(false), 1200) }}
      style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: compact ? 9 : 12, background: copied ? t.teal : t.tealDim, border: `1.5px solid ${copied ? t.teal : t.teal + '55'}`, borderRadius: 12, color: copied ? t.onTeal : t.teal, fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s' }}
      hover={{ borderColor: t.teal }}>
      {copied ? <><CheckIcon />Semua detail tersalin</> : <><CopyIcon />Salin Semua Detail</>}
    </HBtn>
  )
}

function InfoRow({ label, value, t, compact }: { label: string; value: string; t: Theme; compact?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 3 : 6 }}>
      <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: t.muted, paddingLeft: 2 }}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', background: t.inputBg, borderRadius: 12, border: `1px solid ${t.borderSub}`, overflow: 'hidden' }}>
        <span style={{ fontFamily: MONO, fontSize: compact ? 11.5 : 12.5, color: t.text, wordBreak: 'break-all', flex: 1, padding: compact ? '7px 10px' : '10px 12px', lineHeight: 1.35 }}>{value}</span>
        <CopyButton text={value} t={t} />
      </div>
    </div>
  )
}

const AppleIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.8-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z" /></svg>
)
const AndroidIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M17.523 15.341a.95.95 0 01-.95.95.95.95 0 01-.95-.95.95.95 0 01.95-.95.95.95 0 01.95.95m-9.096 0a.95.95 0 01-.95.95.95.95 0 01-.95-.95.95.95 0 01.95-.95.95.95 0 01.95.95M17.78 10l1.745-3.022a.363.363 0 00-.133-.496.364.364 0 00-.496.133L17.1 9.67A10.81 10.81 0 0012 8.545c-1.832 0-3.56.455-5.1 1.124L5.104 6.615a.363.363 0 00-.496-.133.363.363 0 00-.133.496L6.22 10C3.845 11.348 2.25 13.788 2 16.636h20c-.25-2.848-1.845-5.288-4.22-6.636" /></svg>
)

function InstallButton({ platform, url, isIos, t, compact }: { platform: string; url: string; isIos: boolean; t: Theme; compact?: boolean }) {
  const [hov, setHov] = useState(false)
  return (
    <a href={url} target="_blank" rel="noopener noreferrer"
      onClick={(e) => { e.preventDefault(); window.open(url, '_blank', 'noopener,noreferrer') }}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{ display: 'flex', alignItems: 'center', gap: compact ? 9 : 14, flex: compact ? 1 : undefined, minWidth: 0, padding: compact ? '8px 10px' : '12px 16px', background: hov ? t.tealDim : t.tealFaint, border: `1.5px solid ${hov ? t.teal + '88' : t.teal + '33'}`, borderRadius: 14, textDecoration: 'none', color: t.text, transition: 'all 0.2s', cursor: 'pointer' }}>
      <div style={{ width: compact ? 30 : 40, height: compact ? 30 : 40, borderRadius: 10, background: t.tealDim, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: t.teal }}>
        {isIos ? <AppleIcon /> : <AndroidIcon />}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: compact ? 9.5 : 10.5, color: t.muted, fontWeight: 500 }}>Pasang di</span>
        <span style={{ fontSize: compact ? 13 : 14, fontWeight: 700, whiteSpace: 'nowrap' }}>{platform}</span>
      </div>
      {!compact && <span style={{ marginLeft: 'auto', color: t.teal, display: 'flex' }}><Svg size={16} sw={2.5}><path d="M5 12h14M12 5l7 7-7 7" /></Svg></span>}
    </a>
  )
}

function ExpandSection({ title, children, t }: { title: string; children: React.ReactNode; t: Theme }) {
  const [open, setOpen] = useState(false)
  return (
    <div style={{ border: `1px solid ${t.borderSub}`, borderRadius: 14, overflow: 'hidden', background: t.tealFaint }}>
      <button onClick={() => setOpen((v) => !v)}
        style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', background: 'transparent', border: 'none', cursor: 'pointer' }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: t.text }}>{title}</span>
        <Chevron open={open} color={t.teal} />
      </button>
      {open && <div style={{ padding: '2px 16px 16px', animation: 'fadeDown 0.2s ease' }}>{children}</div>}
    </div>
  )
}

function ActionBtn({ label, onClick, icon, t }: { label: string; onClick: () => void; icon: React.ReactNode; t: Theme }) {
  return (
    <HBtn onClick={onClick}
      style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 10, background: t.tealFaint, border: `1px solid ${t.teal}33`, borderRadius: 12, color: t.teal, fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s' }}
      hover={{ background: t.tealDim, borderColor: t.teal + '66' }}>
      {icon}{label}
    </HBtn>
  )
}

function Field({ t, style, ...rest }: { t: Theme } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input {...rest}
      style={{ background: t.inputBg, border: `1.5px solid ${t.border}`, borderRadius: 12, padding: '12px 14px', color: t.text, fontSize: 14, outline: 'none', width: '100%', transition: 'border-color 0.2s, box-shadow 0.2s', ...style }}
      onFocus={(e) => { e.currentTarget.style.borderColor = t.teal; e.currentTarget.style.boxShadow = `0 0 0 3px ${t.teal}22` }}
      onBlur={(e) => { e.currentTarget.style.borderColor = t.border; e.currentTarget.style.boxShadow = 'none' }} />
  )
}

const labelStyle = (t: Theme): React.CSSProperties => ({ fontSize: 11, fontWeight: 700, color: t.teal, letterSpacing: '0.1em', textTransform: 'uppercase' })

// ── eSIM card ──────────────────────────────────────────────────────────────
function PkgChip({ label, children, t }: { label: string; children: React.ReactNode; t: Theme }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, background: t.tealFaint, border: `1px solid ${t.glassBorder}`, borderRadius: 10, padding: '7px 14px' }}>
      <span style={{ fontSize: 9, fontWeight: 700, color: t.teal, letterSpacing: '0.12em', textTransform: 'uppercase', lineHeight: 1 }}>{label}</span>
      {children}
    </div>
  )
}

function ESIMCard({ esim, logoUrl, index, t, customDomain, userId, logoShareUrl, pkgData, pkgDuration, pkgRegion }: { esim: ESim; logoUrl: string | null; index: number; t: Theme; customDomain?: string; userId?: string; logoShareUrl?: string; pkgData?: string; pkgDuration?: string; pkgRegion?: string }) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copying' | 'done'>('idle')
  const [linkCopied, setLinkCopied] = useState(false)
  const canvasRef = useRef<HTMLDivElement>(null)
  const phone = usePhone()
  const [panel, setPanel] = useState<'steps' | 'devices' | null>(null)

  const handleCopyLink = () => {
    copyText(buildShareUrl(esim.lpa, customDomain, { data: pkgData, duration: pkgDuration, region: pkgRegion }, userId, logoShareUrl))
    setLinkCopied(true)
    setTimeout(() => setLinkCopied(false), 1200)
  }

  const getCanvas = () => canvasRef.current?.querySelector('canvas') as HTMLCanvasElement | null
  const buildOut = (canvas: HTMLCanvasElement) => {
    const pad = 28
    const out = document.createElement('canvas')
    out.width = canvas.width + pad * 2; out.height = canvas.height + pad * 2
    const ctx = out.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.roundRect(0, 0, out.width, out.height, 18); ctx.fill()
    ctx.drawImage(canvas, pad, pad)
    return out
  }
  const handleDownload = () => {
    const c = getCanvas(); if (!c) return
    const a = document.createElement('a')
    a.download = `esim-${index + 1}.png`; a.href = buildOut(c).toDataURL('image/png'); a.click()
  }
  const handleCopyImage = async () => {
    const c = getCanvas(); if (!c) return
    setCopyStatus('copying')
    const out = buildOut(c)
    try {
      await new Promise<void>((res, rej) => out.toBlob(async (blob) => {
        if (!blob) return rej()
        try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); res() } catch { rej() }
      }, 'image/png'))
    } catch {
      const a = document.createElement('a')
      a.download = `esim-${index + 1}.png`; a.href = out.toDataURL('image/png'); a.click()
    }
    setCopyStatus('done')
    setTimeout(() => setCopyStatus('idle'), 2000)
  }

  const flag = pkgRegion ? getFlagImg(pkgRegion) : null
  const valStyle: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: t.text, lineHeight: 1.2 }

  const stepsContent = (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              'Pastikan perangkat kamu support eSIM dan tidak di-lock carrier.',
              'Buka Pengaturan → Seluler / Mobile Data → Tambah Paket Data.',
              'Pilih "Scan QR Code" lalu scan barcode di atas, atau klik tombol Install langsung.',
              'Ikuti instruksi di layar. eSIM akan aktif dalam beberapa menit.',
              'Aktifkan roaming data jika dibutuhkan di pengaturan SIM.',
            ].map((text, i) => (
              <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <div style={{ flexShrink: 0, width: 24, height: 24, borderRadius: '50%', background: t.tealDim, border: `1px solid ${t.teal}44`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: t.teal }}>{i + 1}</div>
                <span style={{ fontSize: 12.5, color: t.muted, lineHeight: 1.6, paddingTop: 3 }}>{text}</span>
              </div>
            ))}
          </div>
  )
  const devicesContent = (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {[
              ['iPhone', 'iPhone XS, XS Max, XR · iPhone 11 series · iPhone 12 series · iPhone 13 series · iPhone 14 series · iPhone 15 series · iPhone 16 series'],
              ['Android', 'Samsung Galaxy S20+ ke atas · Google Pixel 3 ke atas · Huawei P40 series · Oppo Find X3+ · Sony Xperia 10 III+ · dan perangkat Android lain yang support eSIM'],
            ].map(([h, body]) => (
              <div key={h}>
                <div style={{ ...labelStyle(t), fontSize: 11, marginBottom: 6 }}>{h}</div>
                <div style={{ fontSize: 12, color: t.muted, lineHeight: 1.8 }}>{body}</div>
              </div>
            ))}
            <div style={{ fontSize: 11.5, color: t.dim, lineHeight: 1.6, borderTop: `1px solid ${t.border}`, paddingTop: 10 }}>
              Perangkat harus unlocked (tidak terkunci ke satu operator). Verifikasi kompatibilitas di website operator sebelum aktivasi.
            </div>
          </div>
  )

  return (
    <div style={{ ...glass(t), borderRadius: 24, overflow: 'hidden' }}>
      <div style={{ height: 3, background: t.tealGrad }} />

      <div style={{ display: 'flex', justifyContent: 'center', padding: phone ? '14px 20px 12px' : '30px 28px 22px', background: t.tealFaint }}>
        <div ref={canvasRef} style={{ background: '#fff', borderRadius: 18, padding: phone ? 10 : 14, boxShadow: `0 0 0 2px ${t.teal}55, 0 12px 32px rgba(0,0,0,${t.isDark ? 0.35 : 0.1})`, position: 'relative', display: 'inline-block' }}>
          <QRCodeCanvas value={esim.lpa} size={phone ? 144 : 180} level="H" />
          {logoUrl && (
            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: phone ? 42 : 52, height: phone ? 42 : 52, borderRadius: '50%', background: '#fff', boxShadow: '0 0 0 3px #fff, 0 2px 12px rgba(0,0,0,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', pointerEvents: 'none' }}>
              <img src={logoUrl} alt="logo" style={{ width: phone ? 35 : 44, height: phone ? 35 : 44, objectFit: 'cover', borderRadius: '50%' }} />
            </div>
          )}
        </div>
      </div>

      <div style={{ padding: phone ? '12px 18px 0' : '16px 24px 0' }}>
        <HBtn onClick={handleCopyLink}
          style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: phone ? 10 : 12, background: linkCopied ? t.teal : t.tealGrad, border: 'none', borderRadius: 12, color: t.onTeal, fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s' }}
          hover={{ filter: 'brightness(1.06)' }}>
          {linkCopied ? <><CheckIcon />Link tersalin</> : <><Svg size={14} sw={2.5}><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" /></Svg>Salin Link eSIM ini</>}
        </HBtn>
      </div>

      <div style={{ display: 'flex', gap: 8, padding: phone ? '8px 18px 0' : '10px 24px 0' }}>
        <ActionBtn t={t} label="Download" onClick={handleDownload} icon={<Svg size={13} sw={2.5}><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" /></Svg>} />
        <ActionBtn t={t} label={copyStatus === 'done' ? 'Tersalin' : copyStatus === 'copying' ? '...' : 'Copy Gambar'} onClick={handleCopyImage} icon={copyStatus === 'done' ? <CheckIcon size={13} /> : <CopyIcon size={13} />} />
      </div>

      <div style={{ padding: phone ? '12px 18px 16px' : '18px 24px 24px', display: 'flex', flexDirection: 'column', gap: phone ? 9 : 14 }}>
        {(pkgData || pkgDuration || pkgRegion) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
            {pkgData && <PkgChip label="Kuota" t={t}><span style={valStyle}>{pkgData}</span></PkgChip>}
            {pkgDuration && <PkgChip label="Durasi" t={t}><span style={valStyle}>{pkgDuration}</span></PkgChip>}
            {pkgRegion && (
              <PkgChip label="Region" t={t}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {flag && <img src={flag.src} alt="" style={{ width: 18, height: 13, objectFit: 'cover', borderRadius: 2 }} />}
                  <span style={valStyle}>{flag ? flag.label : pkgRegion}</span>
                </span>
              </PkgChip>
            )}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: phone ? 7 : 10 }}>
          <InfoRow label="SM-DP+ Server" value={esim.smdp} t={t} compact={phone} />
          <InfoRow label="Kode Aktivasi" value={esim.activationCode} t={t} compact={phone} />
        </div>
        <CopyAllButton esim={esim} t={t} compact={phone} />

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, height: 1, background: t.border }} />
          <span style={{ fontSize: 11, color: t.dim, fontWeight: 500 }}>atau pasang tanpa scan</span>
          <div style={{ flex: 1, height: 1, background: t.border }} />
        </div>
        <div style={{ display: 'flex', flexDirection: phone ? 'row' : 'column', gap: 8 }}>
          <InstallButton platform={phone ? 'iPhone' : 'iPhone / iPad'} url={esim.iosUrl} isIos t={t} compact={phone} />
          <InstallButton platform="Android" url={esim.androidUrl} isIos={false} t={t} compact={phone} />
        </div>

        {phone ? (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              {([['steps', 'Cara Aktivasi'], ['devices', 'Perangkat']] as const).map(([k, label]) => (
                <button key={k} onClick={() => setPanel((v) => (v === k ? null : k))}
                  style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px 8px', background: panel === k ? t.tealDim : t.tealFaint, border: `1px solid ${panel === k ? t.teal + '55' : t.borderSub}`, borderRadius: 12, color: t.text, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                  {label}<Chevron open={panel === k} color={t.teal} />
                </button>
              ))}
            </div>
            {panel && <div style={{ border: `1px solid ${t.borderSub}`, borderRadius: 12, background: t.tealFaint, padding: 12, maxHeight: 230, overflowY: 'auto', animation: 'fadeDown 0.2s ease' }}>{panel === 'steps' ? stepsContent : devicesContent}</div>}
          </>
        ) : (
          <>
            <ExpandSection title="Cara Aktivasi eSIM" t={t}>{stepsContent}</ExpandSection>
            <ExpandSection title="Perangkat Kompatibel" t={t}>{devicesContent}</ExpandSection>
          </>
        )}
      </div>
    </div>
  )
}

function PrimaryBtn({ t, disabled, onClick, children, style }: { t: Theme; disabled?: boolean; onClick: () => void; children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <HBtn onClick={onClick} disabled={disabled}
      style={{ padding: 14, background: disabled ? t.tealDim : t.tealGrad, color: disabled ? t.muted : t.onTeal, border: disabled ? `1px solid ${t.border}` : '1px solid transparent', borderRadius: 14, fontSize: 15, fontWeight: 700, cursor: disabled ? 'not-allowed' : 'pointer', transition: 'all 0.2s', boxShadow: disabled ? 'none' : `0 6px 20px ${t.teal}40`, ...style }}
      hover={{ filter: 'brightness(1.07)', transform: 'translateY(-1px)' }}>
      {children}
    </HBtn>
  )
}

function Page({ t, children, pad = '24px 16px' }: { t: Theme; children: React.ReactNode; pad?: string }) {
  return (
    <div style={{ minHeight: '100vh', background: t.pageBg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: pad, fontFamily: FONT, color: t.text, position: 'relative' }}>
      {children}
    </div>
  )
}

// ── Login ──────────────────────────────────────────────────────────────────
const WaIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" /></svg>
)

function LoginPage({ t, themeMode, setThemeMode, onLogin }: { t: Theme; themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void; onLogin: (p: Profile) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [registered, setRegistered] = useState('')

  const fakeEmail = (u: string) => `${u.toLowerCase().trim().replace(/[^a-z0-9]/g, '')}@esimapp.com`

  const handle = async () => {
    if (!username.trim() || !password) return
    setLoading(true); setError('')
    if (mode === 'register') {
      if (username.trim().length < 3) { setError('Username minimal 3 karakter'); setLoading(false); return }
      const { data, error: e } = await supabase.auth.signUp({ email: fakeEmail(username), password, options: { data: { username: username.trim() } } })
      if (e) { setError(e.message.includes('already') ? 'Username sudah dipakai' : e.message); setLoading(false); return }
      if (data.user) await supabase.from('profiles').update({ username: username.trim() }).eq('id', data.user.id)
      setRegistered(username.trim()); setLoading(false); return
    }
    const { data, error: e } = await supabase.auth.signInWithPassword({ email: fakeEmail(username), password })
    if (e) { setError('Username atau password salah'); setLoading(false); return }
    if (data.user) {
      const { data: profile, error: pe } = await supabase.from('profiles').select('*').eq('id', data.user.id).single()
      if (pe || !profile) {
        const { data: np } = await supabase.from('profiles').upsert({ id: data.user.id, email: data.user.email, role: 'member', is_premium: false }).select().single()
        if (np) { onLogin(np as Profile); setLoading(false); return }
        setError('Gagal memuat profil, coba lagi'); setLoading(false); return
      }
      onLogin(profile as Profile)
    }
    setLoading(false)
  }

  const waUrl = `https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(`Halo admin ToleeSim, saya sudah daftar dengan username: *${registered}*. Mohon konfirmasi akun saya. Terima kasih.`)}`
  const canSubmit = !loading && !!username.trim() && !!password

  return (
    <Page t={t}>
      <div style={{ position: 'absolute', top: 20, right: 20 }}><ThemeToggle mode={themeMode} setMode={setThemeMode} t={t} /></div>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div style={{ textAlign: 'center', marginBottom: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 64, height: 64, borderRadius: 20, background: t.tealGrad, color: t.onTeal, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 10px 30px ${t.teal}40` }}>
            <Svg size={30} sw={2.4}><path d="M5 20v-4M10 20v-8M15 20V8M20 20V4" /></Svg>
          </div>
          <div style={{ fontFamily: HEAD, fontWeight: 700, fontSize: 32, lineHeight: 1.3, color: t.text }}>ToleeSim</div>
          <span style={{ fontSize: 11, color: t.teal, fontWeight: 600, letterSpacing: '0.16em', textTransform: 'uppercase' }}>eSIM Roaming Generator</span>
        </div>

        <div style={{ ...glass(t), borderRadius: 24, padding: 28 }}>
          {!registered && (
            <div style={{ display: 'flex', gap: 4, marginBottom: 22, background: t.inputBg, borderRadius: 14, padding: 4 }}>
              {(['login', 'register'] as const).map((m) => (
                <button key={m} onClick={() => { setMode(m); setError('') }}
                  style={{ flex: 1, padding: 9, borderRadius: 10, border: 'none', background: mode === m ? t.teal : 'transparent', color: mode === m ? t.onTeal : t.muted, fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s' }}>
                  {m === 'login' ? 'Masuk' : 'Daftar'}
                </button>
              ))}
            </div>
          )}

          {registered ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18, textAlign: 'center' }}>
              <div style={{ width: 52, height: 52, margin: '0 auto', borderRadius: '50%', background: t.tealDim, color: t.teal, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CheckIcon size={24} /></div>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Akun <span style={{ color: t.teal }}>@{registered}</span> berhasil dibuat</div>
                <div style={{ fontSize: 12.5, color: t.muted, lineHeight: 1.7 }}>Konfirmasi ke admin via WhatsApp agar akunmu segera diaktifkan.</div>
              </div>
              <a href={waUrl} target="_blank" rel="noopener noreferrer"
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 14, background: 'linear-gradient(135deg,#25d366,#128c7e)', color: '#fff', borderRadius: 14, textDecoration: 'none', fontSize: 14, fontWeight: 700 }}>
                <WaIcon />Konfirmasi ke Admin WhatsApp
              </a>
              <button onClick={() => { setRegistered(''); setMode('login') }} style={{ background: 'none', border: 'none', color: t.muted, fontSize: 12, cursor: 'pointer' }}>Sudah konfirmasi? Masuk sekarang</button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <label style={labelStyle(t)}>Username</label>
                <Field t={t} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Masukkan username" autoComplete="off" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <label style={labelStyle(t)}>Password</label>
                <div style={{ position: 'relative' }}>
                  <Field t={t} value={password} onChange={(e) => setPassword(e.target.value)} type={showPw ? 'text' : 'password'} placeholder="Masukkan password" autoComplete="new-password" style={{ paddingRight: 46 }} onKeyDown={(e) => e.key === 'Enter' && handle()} />
                  <button type="button" onClick={() => setShowPw((v) => !v)} aria-label="Tampilkan password"
                    style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: t.muted, display: 'flex' }}>
                    {showPw
                      ? <Svg size={16}><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94" /><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" /><line x1="1" y1="1" x2="23" y2="23" /></Svg>
                      : <Svg size={16}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></Svg>}
                  </button>
                </div>
              </div>
              {error && <div style={{ fontSize: 12.5, color: t.error, background: `${t.error}14`, border: `1px solid ${t.error}40`, borderRadius: 12, padding: '10px 14px' }}>{error}</div>}
              {mode === 'register' && <div style={{ fontSize: 12, color: t.muted, background: t.tealFaint, border: `1px solid ${t.borderSub}`, borderRadius: 12, padding: '10px 14px', lineHeight: 1.7 }}>Setelah daftar, konfirmasi ke admin via WhatsApp untuk aktivasi akun.</div>}
              <PrimaryBtn t={t} onClick={handle} disabled={!canSubmit} style={{ marginTop: 4 }}>
                {loading ? 'Memproses...' : mode === 'login' ? 'Masuk Sekarang' : 'Buat Akun'}
              </PrimaryBtn>
            </div>
          )}
        </div>
        <div style={{ textAlign: 'center', marginTop: 20, fontSize: 11, color: t.dim, letterSpacing: '0.05em' }}>Powered by ToleeSim · eSIM Roaming</div>
      </div>
    </Page>
  )
}

// ── Package selector ───────────────────────────────────────────────────────
function ChipGroup({ label, options, value, onChange, t }: { label: string; options: string[]; value: string; onChange: (v: string) => void; t: Theme }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label style={{ ...labelStyle(t), display: 'flex', alignItems: 'center', gap: 6 }}>
        {label}<em style={{ fontWeight: 400, fontSize: 10, color: t.dim, letterSpacing: 0, textTransform: 'none' }}>opsional</em>
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {options.map((o) => {
          const on = value === o
          return (
            <button key={o} onClick={() => onChange(on ? '' : o)}
              style={{ padding: '6px 14px', borderRadius: 999, border: `1.5px solid ${on ? t.teal : t.border}`, background: on ? t.tealDim : 'transparent', color: on ? t.teal : t.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s', display: 'flex', alignItems: 'center', gap: 8 }}>
              {o}{on && <span style={{ fontSize: 10, lineHeight: 1 }}>✕</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function PackageSelector({ data, setData, duration, setDuration, region, setRegion, t }: {
  data: string; setData: (v: string) => void; duration: string; setDuration: (v: string) => void; region: string; setRegion: (v: string) => void; t: Theme
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const pick = (r: string) => { setRegion(r); setOpen(false); setSearch('') }
  const Flag = ({ r }: { r: string }) => { const f = getFlagImg(r); return f ? <img src={f.src} alt="" style={{ width: 20, height: 14, objectFit: 'cover', borderRadius: 2, flexShrink: 0 }} /> : <span style={{ fontSize: 16, lineHeight: 1 }}>{[...r][0]}</span> }
  const filtered = REGION_OPTIONS.filter((r) => regionLabel(r).toLowerCase().includes(search.toLowerCase()))
  const rowStyle = (active: boolean): React.CSSProperties => ({ width: '100%', padding: '9px 14px', background: active ? t.tealDim : 'none', border: 'none', textAlign: 'left', color: active ? t.teal : t.text, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 16, background: t.tealFaint, borderRadius: 16, border: `1px solid ${t.borderSub}` }}>
      <span style={labelStyle(t)}>Info Paket</span>
      <ChipGroup label="Kuota Data" options={DATA_OPTIONS} value={data} onChange={setData} t={t} />
      <ChipGroup label="Durasi" options={DURATION_OPTIONS} value={duration} onChange={setDuration} t={t} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <label style={{ ...labelStyle(t), display: 'flex', alignItems: 'center', gap: 6 }}>
          Region / Negara<em style={{ fontWeight: 400, fontSize: 10, color: t.dim, letterSpacing: 0, textTransform: 'none' }}>opsional</em>
        </label>
        <div style={{ position: 'relative' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" onClick={() => setOpen((v) => !v)}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: t.inputBg, border: `1.5px solid ${region ? t.teal + '66' : t.border}`, borderRadius: 12, padding: '10px 14px', color: region ? t.text : t.dim, fontSize: 13, cursor: 'pointer', textAlign: 'left' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{region && <Flag r={region} />}{region ? regionLabel(region) : 'Pilih region / negara'}</span>
              <Chevron open={open} color={t.dim} />
            </button>
            {region && (
              <button type="button" onClick={() => { setRegion(''); setSearch(''); setOpen(false) }} title="Hapus pilihan negara"
                style={{ flexShrink: 0, width: 40, background: `${t.error}14`, border: `1.5px solid ${t.error}55`, borderRadius: 12, color: t.error, fontSize: 14, cursor: 'pointer' }}>✕</button>
            )}
          </div>
          {open && (
            <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: region ? 46 : 0, background: t.isDark ? '#0f1a15' : '#fff', border: `1.5px solid ${t.border}`, borderRadius: 12, zIndex: 50, boxShadow: '0 12px 36px rgba(0,0,0,0.25)', overflow: 'hidden' }}>
              <div style={{ padding: '8px 10px', borderBottom: `1px solid ${t.border}` }}>
                <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari negara..."
                  style={{ width: '100%', background: t.inputBg, border: `1px solid ${t.border}`, borderRadius: 8, padding: '7px 10px', color: t.text, fontSize: 12, outline: 'none' }} />
              </div>
              <div style={{ maxHeight: 190, overflowY: 'auto' }}>
                {search === '' && <button type="button" onClick={() => pick('🇮🇩 Indonesia')} style={{ ...rowStyle(region === '🇮🇩 Indonesia'), borderBottom: `1px solid ${t.border}` }}><Flag r="🇮🇩" /><span>Indonesia</span></button>}
                {filtered.map((r) => <button key={r} type="button" onClick={() => pick(r)} style={rowStyle(region === r)}><Flag r={r} /><span>{regionLabel(r)}</span></button>)}
                {filtered.length === 0 && <div style={{ padding: 14, textAlign: 'center', color: t.dim, fontSize: 12 }}>Tidak ditemukan</div>}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Logo link saver ────────────────────────────────────────────────────────
function LogoLinkSaver({ logoShareUrl, setLogoShareUrl, setLogoUrl, userId, t }: { logoShareUrl: string; setLogoShareUrl: (v: string) => void; setLogoUrl: (v: string) => void; userId?: string; t: Theme }) {
  const [draft, setDraft] = useState(logoShareUrl)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => { setDraft(logoShareUrl) }, [logoShareUrl])

  const handleSave = async () => {
    if (!draft) return
    setSaving(true)
    setLogoShareUrl(draft); setLogoUrl(draft); localStorage.setItem('esim_logo_url', draft)
    if (userId) await supabase.from('profiles').update({ logo_url: draft }).eq('id', userId)
    setSaving(false); setSaved(true); setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 16px', background: t.tealFaint, border: `1.5px solid ${saved ? t.teal : t.borderSub}`, borderRadius: 14 }}>
      <label style={labelStyle(t)}>Link Logo Toko</label>
      <span style={{ fontSize: 11, color: t.muted, lineHeight: 1.5, marginTop: -4 }}>Dipakai di link share, jadi logo ikut tampil di HP pelanggan. Isi ini kalau link akan dibagikan.</span>
      {draft && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: t.inputBg, borderRadius: 10, border: `1px solid ${t.borderSub}` }}>
          <img src={draft} alt="preview" style={{ width: 36, height: 36, objectFit: 'contain', borderRadius: 6, background: '#fff' }} onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
          <span style={{ fontSize: 11, color: t.muted, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{draft}</span>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <Field t={t} value={draft} onChange={(e) => { setDraft(e.target.value); setSaved(false) }} placeholder="https://i.imgur.com/logomu.png" style={{ fontFamily: MONO, fontSize: 11.5, padding: '10px 14px' }} onKeyDown={(e) => e.key === 'Enter' && handleSave()} />
        <PrimaryBtn t={t} onClick={handleSave} disabled={!draft} style={{ padding: '10px 18px', fontSize: 12, borderRadius: 12, flexShrink: 0, boxShadow: 'none' }}>
          {saved ? 'Tersimpan' : saving ? '...' : 'Simpan'}
        </PrimaryBtn>
      </div>
      <span style={{ fontSize: 11, color: t.dim, lineHeight: 1.5 }}>Upload ke imgur.com atau imgbb.com, salin "Direct link", tempel di sini lalu klik Simpan.</span>
    </div>
  )
}

// ── Generator view (admin & member) ────────────────────────────────────────
// Touch devices have no Ctrl+V or drag and drop, so hints differ.
const COARSE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

function LPAInputView({ t, themeMode, setThemeMode, onLogout, username, userId, isAdmin = false, onSwitchToMembers }: {
  t: Theme; themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void; onLogout: () => void; username: string; userId?: string; isAdmin?: boolean; onSwitchToMembers?: () => void
}) {
  const [input, setInput] = useState('')
  const [esims, setEsims] = useState<ESim[]>([])
  const [skipped, setSkipped] = useState(0)
  const [error, setError] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [pkgData, setPkgData] = useState('')
  const [pkgDuration, setPkgDuration] = useState('')
  const [pkgRegion, setPkgRegion] = useState('')
  const [toast, setToast] = useState<{ msg: string; warn: boolean } | null>(null)
  const inputRef = useRef('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clock = useWibClock()
  const [logoUrl, setLogoUrl] = useState<string | null>(() => localStorage.getItem('esim_logo') || null)
  const [logoShareUrl, setLogoShareUrl] = useState<string>(() => localStorage.getItem('esim_logo_url') || '')
  const [customDomain, setCustomDomain] = useState<string>(() => localStorage.getItem('esim_domain') || '')
  const [showDomain, setShowDomain] = useState(false)
  const [showLogo, setShowLogo] = useState(() => localStorage.getItem('esim_show_logo') === '1')
  const toggleLogo = () => setShowLogo((v) => { localStorage.setItem('esim_show_logo', v ? '0' : '1'); return !v })
  const fileRef = useRef<HTMLInputElement>(null)
  const qrFilesRef = useRef<HTMLInputElement>(null)
  const [scanning, setScanning] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [scanReport, setScanReport] = useState('')

  // Read QR codes from many images and append every LPA found to the textarea.
  const handleQrImages = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (images.length === 0) return
    setScanning(true); setScanReport(''); setError('')
    const found: string[] = []
    let failed = 0
    for (const f of images) {
      try {
        const text = await readQrFromFile(f)
        const lpas = text ? extractLPAsFromText(text) : []
        if (lpas.length > 0) found.push(...lpas)
        else failed++
      } catch { failed++ }
    }
    addLpas(found, 'dari gambar')
    setScanReport(`${images.length} gambar dibaca: ${images.length - failed} berhasil${failed ? `, ${failed} tidak ada QR eSIM yang terbaca` : ''}`)
    setScanning(false)
  }

  useEffect(() => {
    if (!userId) return
    supabase.from('profiles').select('logo_url').eq('id', userId).single().then(({ data }) => {
      if (data?.logo_url) { setLogoShareUrl(data.logo_url); setLogoUrl(data.logo_url); localStorage.setItem('esim_logo_url', data.logo_url) }
    })
  }, [userId])

  inputRef.current = input

  const showToast = (msg: string, warn = false) => {
    setToast({ msg, warn })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), warn ? 3200 : 1800)
  }

  // Append new LPAs to the textarea, skipping ones already there, and report duplicates.
  const addLpas = (found: string[], source: string) => {
    const seen = new Set(extractLPAsFromText(inputRef.current).map((x) => x.toUpperCase()))
    const fresh: string[] = []
    let dupes = 0
    for (const x of found) {
      const k = x.toUpperCase()
      if (seen.has(k)) dupes++
      else { seen.add(k); fresh.push(x) }
    }
    if (fresh.length) {
      const base = inputRef.current.trim()
      setInput((base ? base + '\n' : '') + fresh.join('\n')); setError('')
    }
    if (dupes > 0) showToast(fresh.length ? `${dupes} duplikat dilewati, ${fresh.length} LPA ${source} ditambahkan` : `${dupes} LPA duplikat, sudah ada di daftar`, true)
    else if (fresh.length) showToast(`${fresh.length} LPA ${source} ditambahkan`)
  }

  const pasteText = (pasted: string) => {
    const found = extractLPAsFromText(pasted)
    if (found.length > 0) { addLpas(found, 'terdeteksi'); return }
    if (!pasted.trim()) { showToast('Clipboard kosong', true); return }
    const add = unwrapCarddata(pasted)
    const prev = inputRef.current.trim()
    setInput(prev ? prev + '\n' + add : add); setError('')
  }

  // One-tap paste for phones: reads images (QR screenshots) or text from the clipboard.
  const pasteFromClipboard = async () => {
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read()
        const imgs: File[] = []
        let text = ''
        for (const item of items) {
          for (const type of item.types) {
            if (type.startsWith('image/')) imgs.push(new File([await item.getType(type)], 'clipboard.png', { type }))
            else if (type === 'text/plain' && !text) text = await (await item.getType(type)).text()
          }
        }
        if (imgs.length > 0) { handleQrImages(imgs); return }
        pasteText(text)
      } else {
        pasteText(await navigator.clipboard.readText())
      }
    } catch {
      showToast('Izin clipboard ditolak. Tekan lama di kotak LPA lalu pilih Tempel', true)
    }
  }

  const removeLine = (idx: number) => setInput(input.split('\n').filter((_, i) => i !== idx).join('\n'))
  const lpaLines = input.split('\n').map((line, idx) => ({ idx, lpa: extractLPAsFromText(line)[0] })).filter((x) => x.lpa)

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => { const url = ev.target?.result as string; setLogoUrl(url); localStorage.setItem('esim_logo', url) }
    reader.readAsDataURL(file)
  }
  const handleRemoveLogo = (e: React.MouseEvent) => { e.stopPropagation(); setLogoUrl(null); localStorage.removeItem('esim_logo') }

  const handleGenerate = () => {
    const { results, skipped: sk } = parseAll(input)
    if (results.length === 0) { setError('Tidak ada LPA yang valid.'); return }
    setError(''); setSkipped(sk); setEsims(results); setActiveIndex(0)
  }
  const handleReset = () => { setEsims([]); setInput(''); setError(''); setSkipped(0); setActiveIndex(0) }
  const isResult = esims.length > 0
  const phone = usePhone()
  const saveTheme = (m: ThemeMode) => { setThemeMode(m); localStorage.setItem('esim_theme', m) }

  const navBtn = (disabled: boolean): React.CSSProperties => ({ flex: 1, padding: 10, background: 'transparent', border: `1px solid ${t.border}`, borderRadius: 12, color: disabled ? t.dim : t.muted, fontSize: 13, cursor: disabled ? 'not-allowed' : 'pointer' })

  return (
    <Page t={t} pad={isResult && phone ? `${isAdmin ? 100 : 62}px 12px 10px` : `${isAdmin ? 124 : 84}px 16px 32px`}>
      <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 20, background: t.isDark ? 'rgba(10,15,13,0.8)' : 'rgba(238,246,244,0.8)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', borderBottom: `1px solid ${t.glassBorder}` }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Brand t={t} />
            <span style={{ fontSize: 10, background: t.tealDim, border: `1px solid ${t.teal}44`, color: t.teal, padding: '2px 8px', borderRadius: 999, fontWeight: 700 }}>{isAdmin ? 'Admin' : 'Premium'}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ThemeToggle mode={themeMode} setMode={saveTheme} t={t} />
            <span className="hide-xs" style={{ fontSize: 11, color: t.muted }}>@{username}</span>
            <button onClick={onLogout} style={{ background: `${t.error}14`, border: `1px solid ${t.error}55`, borderRadius: 8, padding: '5px 10px', color: t.error, fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>Keluar</button>
          </div>
        </div>
        {isAdmin && onSwitchToMembers && (
          <div style={{ display: 'flex', borderTop: `1px solid ${t.border}` }}>
            <button style={{ flex: 1, padding: 8, background: 'transparent', border: 'none', borderBottom: `2px solid ${t.teal}`, color: t.teal, fontSize: 12, fontWeight: 700, cursor: 'default' }}>Generator</button>
            <button onClick={onSwitchToMembers} style={{ flex: 1, padding: 8, background: 'transparent', border: 'none', borderBottom: '2px solid transparent', color: t.muted, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Member</button>
          </div>
        )}
      </div>

      <div style={{ width: '100%', maxWidth: 460 }}>
        <div style={{ textAlign: 'center', marginBottom: isResult && phone ? 10 : 20, display: 'flex', flexDirection: isResult && phone ? 'row' : 'column', justifyContent: 'center', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <Title t={t} size={isResult ? (phone ? 21 : 26) : 30} />
          <ClockPill clock={clock} t={t} />
          {!isResult && <p style={{ fontSize: 13, color: t.muted, margin: 0 }}>Satu atau banyak sekaligus, satu LPA per baris</p>}
          {skipped > 0 && <p style={{ fontSize: 12, color: t.muted, margin: 0 }}>{skipped} baris dilewati</p>}
        </div>

        {!isResult ? (
          <div style={{ ...glass(t), borderRadius: 24, overflow: 'hidden' }}>
            <div style={{ height: 3, background: t.tealGrad }} />
            <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label style={labelStyle(t)}>String LPA</label>
                  <span style={{ fontSize: 10, color: t.muted, background: t.tealDim, padding: '2px 8px', borderRadius: 20 }}>satu per baris untuk bulk</span>
                </div>
                <div style={{ position: 'relative' }}>
                  <textarea value={input} rows={4}
                    onChange={(e) => { setInput(unwrapCarddata(e.target.value)); setError('') }}
                    onPaste={(e) => {
                      const imgs = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'))
                      if (imgs.length > 0) { e.preventDefault(); handleQrImages(imgs); return }
                      e.preventDefault()
                      pasteText(e.clipboardData.getData('text'))
                    }}
                    placeholder={'LPA:1$smdp.io$K2-33LG3J-Y9AJW\nLPA:1$smdp.io$K2-33LG3I-HYN5ZJ'}
                    style={{ background: t.inputBg, border: `1.5px solid ${error ? t.error : t.border}`, borderRadius: 14, padding: '14px 14px 14px 20px', color: t.text, fontFamily: MONO, fontSize: 11.5, resize: 'vertical', outline: 'none', width: '100%', lineHeight: 2, transition: 'border-color 0.2s' }}
                    onFocus={(e) => { e.currentTarget.style.borderColor = t.teal; e.currentTarget.style.boxShadow = `0 0 0 3px ${t.teal}22` }}
                    onBlur={(e) => { e.currentTarget.style.borderColor = error ? t.error : t.border; e.currentTarget.style.boxShadow = 'none' }} />
                  {input && (
                    <button type="button" title="Hapus semua" aria-label="Hapus semua LPA"
                      onClick={() => { setInput(''); setError(''); setScanReport('') }}
                      style={{ position: 'absolute', top: 8, right: 8, width: 26, height: 26, borderRadius: 8, border: `1px solid ${t.border}`, background: t.glass, color: t.muted, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}>
                      <Svg size={13} sw={2.6}><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></Svg>
                    </button>
                  )}
                  {toast && (
                    <div style={{ position: 'absolute', top: -14, left: '50%', transform: 'translateX(-50%)', zIndex: 20, display: 'flex', alignItems: 'center', gap: 8, padding: '9px 16px', background: toast.warn ? '#b45309' : t.tealGrad, color: toast.warn ? '#fff' : t.onTeal, borderRadius: 999, boxShadow: '0 8px 24px rgba(0,0,0,0.28)', pointerEvents: 'none', animation: 'toastPop 0.2s ease', whiteSpace: 'nowrap', maxWidth: '94%' }}>
                      {toast.warn ? <Svg size={14} sw={2.6}><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></Svg> : <CheckIcon size={13} />}
                      <span style={{ fontSize: 12.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>{toast.msg}</span>
                    </div>
                  )}
                </div>
                {error && <span style={{ fontSize: 12, color: t.error }}>{error}</span>}
                {lpaLines.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 170, overflowY: 'auto', padding: 8, border: `1px solid ${t.border}`, borderRadius: 12, background: t.tealFaint }}>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: t.muted, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '0 4px 2px' }}>{lpaLines.length} LPA siap dibuat</span>
                    {lpaLines.map(({ idx, lpa }, n) => (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 6px 5px 10px', background: t.inputBg, border: `1px solid ${t.borderSub}`, borderRadius: 8 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: t.teal, minWidth: 18 }}>{n + 1}</span>
                        <span style={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: 11, color: t.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lpa}</span>
                        <button type="button" title="Hapus LPA ini" aria-label={`Hapus LPA ${n + 1}`} onClick={() => removeLine(idx)}
                          style={{ width: 22, height: 22, borderRadius: 6, border: 'none', background: 'transparent', color: t.muted, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0, flexShrink: 0 }}>
                          <Svg size={12} sw={2.6}><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></Svg>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <HBtn type="button" onClick={pasteFromClipboard}
                    style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '11px 16px', border: `1.5px solid ${t.teal}55`, background: t.tealDim, color: t.teal, borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                    hover={{ borderColor: t.teal }}>
                    <Svg size={15}><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2" /></Svg>
                    Tempel
                  </HBtn>
                  <div
                    onClick={() => qrFilesRef.current?.click()}
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => { e.preventDefault(); setDragOver(false); handleQrImages(Array.from(e.dataTransfer.files)) }}
                    style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', border: `1.5px dashed ${dragOver ? t.teal : t.border}`, background: dragOver ? t.tealDim : t.tealFaint, borderRadius: 12, cursor: 'pointer', transition: 'all 0.2s' }}>
                    <div style={{ width: 30, height: 30, borderRadius: 8, background: t.tealDim, color: t.teal, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Svg size={16}><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20h1"/></Svg>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: t.text }}>{scanning ? 'Membaca QR...' : 'Gambar QR'}</div>
                      <div style={{ fontSize: 10.5, color: t.muted }}>{COARSE ? 'Pilih banyak gambar' : 'Pilih banyak atau seret ke sini'}</div>
                    </div>
                  </div>
                </div>
                <input ref={qrFilesRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                  onChange={(e) => { handleQrImages(Array.from(e.target.files || [])); e.target.value = '' }} />
                {scanReport && <span style={{ fontSize: 11.5, color: t.muted }}>{scanReport}</span>}
              </div>

              <PackageSelector data={pkgData} setData={setPkgData} duration={pkgDuration} setDuration={setPkgDuration} region={pkgRegion} setRegion={setPkgRegion} t={t} />

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button type="button" onClick={toggleLogo} aria-expanded={showLogo}
                  style={{ width: '100%', background: showLogo ? t.tealDim : t.tealFaint, border: `1.5px solid ${showLogo ? t.teal + '66' : t.border}`, padding: '10px 14px', borderRadius: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', color: t.text }}>
                  {logoUrl
                    ? <img src={logoUrl} alt="" style={{ width: 22, height: 22, objectFit: 'contain', borderRadius: 5, background: '#fff', flexShrink: 0 }} />
                    : <span style={{ color: t.teal, display: 'flex' }}><Svg size={16}><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="M21 15l-5-5L5 21" /></Svg></span>}
                  <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>Logo QR <span style={{ fontWeight: 400, fontSize: 11, color: t.muted }}>{logoUrl ? 'terpasang' : 'opsional'}</span></span>
                  <span style={{ fontSize: 11, color: t.teal, fontWeight: 600 }}>{showLogo ? 'Sembunyikan' : 'Tampilkan'}</span>
                  <Chevron open={showLogo} color={t.teal} />
                </button>
                {showLogo && <div style={{ display: 'flex', flexDirection: 'column', gap: 10, animation: 'fadeDown 0.2s ease' }}>
                <HBtn onClick={() => fileRef.current?.click()} type="button"
                  style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '13px 16px', background: t.inputBg, border: `1.5px dashed ${t.border}`, borderRadius: 14, cursor: 'pointer', textAlign: 'left', color: t.text, transition: 'all 0.2s' }}
                  hover={{ borderColor: t.teal, background: t.tealFaint }}>
                  {logoUrl ? (
                    <>
                      <div style={{ width: 40, height: 40, borderRadius: 10, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <img src={logoUrl} alt="logo" style={{ width: 32, height: 32, objectFit: 'contain' }} />
                      </div>
                      <span style={{ fontSize: 13, flex: 1, fontWeight: 500 }}>Logo terpilih, klik untuk ganti</span>
                      <span role="button" onClick={handleRemoveLogo} style={{ background: `${t.error}14`, border: `1px solid ${t.error}44`, color: t.error, fontSize: 12, fontWeight: 600, padding: '4px 10px', borderRadius: 8 }}>Hapus</span>
                    </>
                  ) : (
                    <>
                      <div style={{ width: 40, height: 40, borderRadius: 10, background: t.tealDim, color: t.teal, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <Svg size={20}><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="M21 15l-5-5L5 21" /></Svg>
                      </div>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 2 }}>Upload logo toko</div>
                        <div style={{ fontSize: 11, color: t.dim }}>PNG, JPG. Muncul di tengah QR. Hanya tersimpan di perangkat ini</div>
                      </div>
                    </>
                  )}
                </HBtn>
                <input ref={fileRef} type="file" accept="image/*" onChange={handleLogoUpload} style={{ display: 'none' }} />
                <LogoLinkSaver logoShareUrl={logoShareUrl} setLogoShareUrl={setLogoShareUrl} setLogoUrl={setLogoUrl} userId={userId} t={t} />
                </div>}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button type="button" onClick={() => setShowDomain((v) => !v)}
                  style={{ width: '100%', background: showDomain ? t.tealDim : t.tealFaint, border: `1.5px solid ${showDomain ? t.teal + '66' : t.border}`, padding: '11px 14px', borderRadius: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', color: t.text }}>
                  <span style={{ color: t.teal, display: 'flex' }}><Svg size={16}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" /></Svg></span>
                  <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>Domain share link <span style={{ fontWeight: 400, fontSize: 11, color: t.muted }}>opsional</span></span>
                  <Chevron open={showDomain} color={t.teal} />
                </button>
                {showDomain && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, animation: 'fadeDown 0.2s ease' }}>
                    <Field t={t} value={customDomain} onChange={(e) => { setCustomDomain(e.target.value); localStorage.setItem('esim_domain', e.target.value) }} placeholder="esimbarcode.netlify.app" style={{ fontFamily: MONO, fontSize: 12 }} />
                    <span style={{ fontSize: 11, color: t.dim }}>Tersimpan otomatis. Kosongkan untuk pakai URL saat ini.</span>
                  </div>
                )}
              </div>

              <PrimaryBtn t={t} onClick={handleGenerate} disabled={!input.trim()}>Buat Kartu eSIM →</PrimaryBtn>
            </div>
          </div>
        ) : (
          <>
            {esims.length > 1 && (
              <div style={{ display: 'flex', gap: 6, marginBottom: 14, overflowX: 'auto', paddingBottom: 4 }}>
                {esims.map((_, i) => (
                  <button key={i} onClick={() => setActiveIndex(i)}
                    style={{ flexShrink: 0, padding: '6px 14px', borderRadius: 999, border: `1px solid ${activeIndex === i ? t.teal + '88' : t.border}`, background: activeIndex === i ? t.tealDim : 'transparent', color: activeIndex === i ? t.teal : t.muted, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                    eSIM #{i + 1}
                  </button>
                ))}
              </div>
            )}
            <ESIMCard key={activeIndex} esim={esims[activeIndex]} logoUrl={logoUrl} index={activeIndex} t={t} customDomain={customDomain} userId={userId} logoShareUrl={logoShareUrl || undefined} pkgData={pkgData} pkgDuration={pkgDuration} pkgRegion={pkgRegion} />
            {esims.length > 1 && (
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                {(['← Sebelumnya', 'Berikutnya →'] as const).map((label, i) => {
                  const disabled = i === 0 ? activeIndex === 0 : activeIndex === esims.length - 1
                  return <button key={i} disabled={disabled} style={navBtn(disabled)} onClick={() => setActiveIndex((idx) => (i === 0 ? Math.max(0, idx - 1) : Math.min(esims.length - 1, idx + 1)))}>{label}</button>
                })}
              </div>
            )}
            <button onClick={handleReset} style={{ ...navBtn(false), width: '100%', marginTop: phone ? 8 : 10, padding: phone ? 8 : 10 }}>← Input eSIM baru</button>
          </>
        )}
      </div>
    </Page>
  )
}

// ── Admin panel ────────────────────────────────────────────────────────────
function AdminPanel({ t, profile, onLogout, themeMode, setThemeMode }: { t: Theme; profile: Profile; onLogout: () => void; themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void }) {
  const [tab, setTab] = useState<'generator' | 'members'>('generator')
  const [members, setMembers] = useState<Profile[]>([])
  const name = profile.username || profile.email.split('@')[0]

  const loadData = async () => {
    const { data } = await supabase.from('profiles').select('*').eq('role', 'member').order('created_at', { ascending: false })
    if (data) setMembers(data as Profile[])
  }
  useEffect(() => { loadData() }, [])

  const togglePremium = async (id: string, current: boolean) => { await supabase.from('profiles').update({ is_premium: !current }).eq('id', id); loadData() }
  const deleteMember = async (id: string) => {
    if (!confirm('Hapus member ini? Aksi ini tidak bisa dibatalkan.')) return
    await supabase.from('profiles').delete().eq('id', id)
    loadData()
  }

  if (tab === 'generator') {
    return <LPAInputView t={t} themeMode={themeMode} setThemeMode={setThemeMode} onLogout={onLogout} username={name} userId={profile.id} isAdmin onSwitchToMembers={() => setTab('members')} />
  }

  const pending = members.filter((m) => !m.is_premium)
  const premium = members.filter((m) => m.is_premium)
  const smallBtn = (c: string): React.CSSProperties => ({ background: `${c}18`, border: `1px solid ${c}55`, color: c, borderRadius: 10, padding: '7px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer' })
  const row = (m: Profile) => (
    <div key={m.id} style={{ background: t.tealFaint, border: `1px solid ${m.is_premium ? t.teal + '33' : t.borderSub}`, borderRadius: 14, padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 3 }}>@{m.username || m.email.split('@')[0]}</div>
        <div style={{ fontSize: 11, color: t.dim }}>Daftar: {new Date(m.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        {m.is_premium ? <button style={smallBtn(t.error)} onClick={() => togglePremium(m.id, true)}>Cabut</button> : <button style={smallBtn(t.teal)} onClick={() => togglePremium(m.id, false)}>ACC</button>}
        <button style={smallBtn(t.error)} onClick={() => deleteMember(m.id)}>Hapus</button>
      </div>
    </div>
  )
  const section = (title: string, list: Profile[], empty: string) => (
    <div style={{ ...glass(t), borderRadius: 20, padding: 20 }}>
      <h3 style={{ margin: '0 0 14px', fontSize: 13, fontWeight: 700, color: t.teal, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{title} ({list.length})</h3>
      {list.length === 0 ? <p style={{ color: t.dim, fontSize: 13, margin: 0 }}>{empty}</p> : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{list.map(row)}</div>}
    </div>
  )

  return (
    <div style={{ minHeight: '100vh', background: t.pageBg, fontFamily: FONT, color: t.text }}>
      <div style={{ borderBottom: `1px solid ${t.glassBorder}`, padding: '12px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: t.isDark ? 'rgba(10,15,13,0.8)' : 'rgba(238,246,244,0.8)', backdropFilter: 'blur(16px)', position: 'sticky', top: 0, zIndex: 10 }}>
        <Brand t={t} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ThemeToggle mode={themeMode} setMode={(m) => { setThemeMode(m); localStorage.setItem('esim_theme', m) }} t={t} />
          <span style={{ fontSize: 12, color: t.muted }}>{name}</span>
          <button onClick={onLogout} style={{ background: `${t.error}14`, border: `1px solid ${t.error}55`, borderRadius: 8, padding: '6px 12px', color: t.error, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>Keluar</button>
        </div>
      </div>
      <div style={{ maxWidth: 800, margin: '0 auto', padding: '24px 16px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', gap: 6, background: t.inputBg, borderRadius: 14, padding: 4 }}>
          {(['generator', 'members'] as const).map((tb) => (
            <button key={tb} onClick={() => setTab(tb)} style={{ flex: 1, padding: 9, borderRadius: 10, border: 'none', background: tab === tb ? t.teal : 'transparent', color: tab === tb ? t.onTeal : t.muted, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              {tb === 'generator' ? 'Generator' : 'Member'}
            </button>
          ))}
        </div>
        {section('Menunggu ACC', pending, 'Tidak ada yang menunggu.')}
        {section('Sudah Premium', premium, 'Belum ada member premium.')}
      </div>
    </div>
  )
}

// ── Member dashboard ───────────────────────────────────────────────────────
function MemberDashboard({ t, profile, onLogout, themeMode, setThemeMode }: { t: Theme; profile: Profile; onLogout: () => void; themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void }) {
  const name = profile.username || profile.email.split('@')[0]
  if (!profile.is_premium) {
    return (
      <Page t={t}>
        <div style={{ ...glass(t), textAlign: 'center', padding: '44px 32px', borderRadius: 24, maxWidth: 380 }}>
          <div style={{ width: 52, height: 52, margin: '0 auto 16px', borderRadius: '50%', background: t.tealDim, color: t.teal, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Svg size={24}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></Svg>
          </div>
          <h2 style={{ fontFamily: HEAD, fontSize: 21, fontWeight: 700, lineHeight: 1.3, margin: '0 0 10px' }}>Akses Premium Diperlukan</h2>
          <p style={{ fontSize: 13, color: t.muted, margin: '0 0 22px', lineHeight: 1.7 }}>Akunmu belum diaktifkan. Hubungi admin ToleeSim via WhatsApp.</p>
          <a href={`https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(`Halo admin, akun saya @${name} belum diaktifkan.`)}`} target="_blank" rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 20px', background: 'linear-gradient(135deg,#25d366,#128c7e)', color: '#fff', borderRadius: 12, textDecoration: 'none', fontSize: 13, fontWeight: 700 }}>
            <WaIcon />Hubungi Admin
          </a>
          <button onClick={onLogout} style={{ display: 'block', margin: '14px auto 0', background: 'none', border: 'none', color: t.muted, fontSize: 12, cursor: 'pointer' }}>Keluar</button>
        </div>
      </Page>
    )
  }
  return <LPAInputView t={t} themeMode={themeMode} setThemeMode={setThemeMode} onLogout={onLogout} username={name} userId={profile.id} />
}

// ── Main app ───────────────────────────────────────────────────────────────
export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [showLogin, setShowLogin] = useState(false)
  const clock = useWibClock()
  const phone = usePhone()

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session?.user) {
        const { data: p } = await supabase.from('profiles').select('*').eq('id', data.session.user.id).single()
        if (p) setProfile(p as Profile)
      }
      setAuthChecked(true)
    }).catch(() => setAuthChecked(true))
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_OUT') { setProfile(null); return }
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
        const { data: p } = await supabase.from('profiles').select('*').eq('id', session.user.id).single()
        if (p) setProfile(p as Profile)
      }
    })
    return () => subscription.unsubscribe()
  }, [])

  const handleLogout = async () => { await supabase.auth.signOut(); setProfile(null); setShowLogin(false) }

  const hasLpaInUrl = !!getLPAFromUrl()
  const esims: ESim[] = (() => { const lpa = getLPAFromUrl(); const r = lpa ? parseLPA(lpa) : null; return r ? [r] : [] })()
  const [logoUrl, setLogoUrl] = useState<string | null>(() => getLogoFromUrl())
  const [activeIndex] = useState(0)
  const urlPkg = getPkgFromUrl()
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    if (getLPAFromUrl()) return getThemeFromUrl() || 'light'
    return getThemeFromUrl() || (localStorage.getItem('esim_theme') as ThemeMode) || 'dark'
  })
  const t = themeMode === 'dark' ? DARK : LIGHT
  const saveTheme = (m: ThemeMode) => { setThemeMode(m); localStorage.setItem('esim_theme', m) }

  useEffect(() => {
    const uid = qs().get('u')
    if (!uid || logoUrl) return
    supabase.from('profiles').select('logo_url').filter('id::text', 'like', `${uid}%`).limit(1).then(({ data }) => {
      if (data?.[0]?.logo_url) setLogoUrl(data[0].logo_url)
    })
  }, [])

  useEffect(() => { document.body.style.background = t.bg }, [t])

  if (!authChecked) return <Page t={t}><span style={{ color: t.teal, fontSize: 14 }}>Memuat...</span></Page>

  if (!hasLpaInUrl) {
    if (profile?.role === 'admin') return <AdminPanel t={t} profile={profile} onLogout={handleLogout} themeMode={themeMode} setThemeMode={saveTheme} />
    if (profile?.role === 'member') return <MemberDashboard t={t} profile={profile} onLogout={handleLogout} themeMode={themeMode} setThemeMode={saveTheme} />
    return <LoginPage t={t} themeMode={themeMode} setThemeMode={saveTheme} onLogin={(p) => setProfile(p)} />
  }
  if (showLogin) return <LoginPage t={t} themeMode={themeMode} setThemeMode={saveTheme} onLogin={(p) => { setProfile(p); setShowLogin(false) }} />

  // Link publik (ada LPA di URL)
  return (
    <Page t={t} pad={phone ? '8px 12px 10px' : undefined}>
      <div style={{ position: 'fixed', top: phone ? 8 : 16, right: phone ? 10 : 16, zIndex: 10 }}><ThemeToggle mode={themeMode} setMode={saveTheme} t={t} /></div>
      <div style={{ width: '100%', maxWidth: 460, paddingTop: phone ? 36 : 24 }}>
        <div style={{ textAlign: 'center', marginBottom: phone ? 10 : 22, display: 'flex', flexDirection: phone ? 'row' : 'column', justifyContent: 'center', alignItems: 'center', gap: phone ? 10 : 10, flexWrap: 'wrap' }}>
          <Title t={t} size={phone ? 21 : 30} />
          <ClockPill clock={clock} t={t} />
        </div>
        {esims.length > 0 ? (
          <ESIMCard key={activeIndex} esim={esims[activeIndex]} logoUrl={logoUrl} index={activeIndex} t={t} pkgData={urlPkg.data} pkgDuration={urlPkg.duration} pkgRegion={urlPkg.region} />
        ) : (
          <div style={{ ...glass(t), borderRadius: 24, padding: 28, textAlign: 'center', color: t.muted, fontSize: 13, lineHeight: 1.7 }}>Link eSIM tidak valid. Minta link baru ke penjual kamu.</div>
        )}
        <button onClick={() => (profile ? (window.location.href = window.location.pathname) : setShowLogin(true))}
          style={{ width: '100%', marginTop: phone ? 8 : 12, padding: phone ? 8 : 10, background: 'transparent', border: `1px solid ${t.border}`, borderRadius: 12, color: t.muted, fontSize: 13, cursor: 'pointer' }}>
          ← Input eSIM baru
        </button>
        <p style={{ textAlign: 'center', fontSize: phone ? 10.5 : 12, color: t.dim, marginTop: phone ? 8 : 16, marginBottom: 0 }}>eSIM hanya bisa digunakan sekali. Jangan bagikan ke orang lain.</p>
      </div>
    </Page>
  )
}
