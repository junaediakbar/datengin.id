import { useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'

export function Logo() {
  return (
    <Link to="/" className="flex min-h-11 items-center gap-2 text-lg font-bold">
      <img src="/icon.svg" alt="" width={32} height={32} className="size-8" />
      <span>datengin<span className="text-brand">.id</span></span>
    </Link>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="mb-4 block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <p role="alert" className="enter my-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {error instanceof Error ? error.message : String(error)}
    </p>
  )
}

export function Loading() {
  return <p role="status" className="loading py-10 text-center text-muted">Memuat…</p>
}

export function Badge({ children, tone = 'stone' }: { children: ReactNode; tone?: 'stone' | 'green' | 'amber' | 'red' | 'brand' }) {
  const tones = {
    stone: 'bg-sand text-ink/80',
    green: 'bg-teal-50 text-accent',
    amber: 'bg-amber-50 text-amber-800',
    red: 'bg-red-50 text-red-700',
    brand: 'bg-brand-soft text-brand-dark',
  }
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>
}

export function statusTone(s: string) {
  return ({ published: 'green', paid: 'green', draft: 'stone', pending: 'amber', suspended: 'red', cancelled: 'red', refunded: 'red' } as const)[
    s as 'draft'
  ] ?? 'stone'
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="card">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold break-words tabular-nums xl:text-3xl">{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  )
}

/** CopyButton confirms the copy in its own label, so a silent click never leaves the user guessing. */
export function CopyButton({ text, className = 'btn-ghost btn-sm' }: { text: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle')
  const copy = () => {
    // Clipboard is refused on insecure origins or without permission; say so instead of failing silently.
    const p = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('clipboard unavailable'))
    p.then(() => setState('ok'), () => setState('fail')).finally(() => setTimeout(() => setState('idle'), 2000))
  }
  return (
    <button type="button" className={className} onClick={copy} aria-live="polite">
      {state === 'ok' ? 'Tersalin' : state === 'fail' ? 'Gagal menyalin, salin manual' : 'Salin tautan'}
    </button>
  )
}

/** useAction wraps a mutation with busy/error state for simple buttons and forms. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, setError }
}

export function PublicLayout({ children }: { children: ReactNode }) {
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: () => api<{ contact_wa: string }>('/v1/public/config') })
  const nav = ({ isActive }: { isActive: boolean }) =>
    `inline-flex min-h-11 min-w-11 items-center justify-center border-b-2 px-2 text-sm font-medium ${isActive ? 'border-brand text-ink' : 'border-transparent hover:border-line hover:text-brand'}`
  return (
    <div className="flex min-h-screen flex-col">
      <header className="top-0 z-10 border-b border-line bg-cream sm:sticky">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
          <Logo />
          <nav className="flex items-center gap-1 sm:gap-3">
            <NavLink to="/template" className={nav}>Template</NavLink>
            <NavLink to="/harga" className={nav}>Harga</NavLink>
            <NavLink to="/faq" className={nav}>FAQ</NavLink>
            <Link to="/app" className="btn-ghost btn-sm ml-1">Masuk</Link>
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="mt-20 border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs font-display text-lg leading-snug">Tamu yang diundang, benar-benar datang.</p>
          </div>
          <nav className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <Link className="inline-flex min-h-11 min-w-11 items-center underline-offset-4 hover:text-brand hover:underline" to="/legal/syarat">Syarat</Link>
            <Link className="inline-flex min-h-11 min-w-11 items-center underline-offset-4 hover:text-brand hover:underline" to="/legal/privasi">Privasi</Link>
            <Link className="inline-flex min-h-11 min-w-11 items-center underline-offset-4 hover:text-brand hover:underline" to="/kontak">Kontak</Link>
          </nav>
        </div>
        <p className="mx-auto max-w-6xl px-4 pb-24 text-xs text-muted">© {new Date().getFullYear()} datengin.id</p>
      </footer>
      {cfg?.contact_wa && (
        // Only shadowed element on public pages: it floats over content, so it needs elevation.
        <a
          href={`https://wa.me/${cfg.contact_wa}`}
          target="_blank"
          rel="noopener"
          className="fixed right-4 bottom-4 inline-flex min-h-11 items-center rounded-md bg-accent px-4 font-semibold text-white shadow-lg hover:bg-teal-800"
        >
          Chat WhatsApp
        </a>
      )}
    </div>
  )
}
