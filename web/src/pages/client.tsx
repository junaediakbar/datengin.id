import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, NavLink, useLocation, useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, fmtDate, fmtDateTime, rp, EVENT_TYPES, STATUS, type Template } from '../api'
import { Badge, ErrorText, Field, InviteSample, Loading, Logo, PageHead, statusTone, useAction } from '../ui'

export type Me = { id: string; email: string; name: string; phone: string }

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api<Me>('/v1/me').catch((e) => (e instanceof ApiError && e.status === 401 ? null : Promise.reject(e))),
  })
}

export function AppLayout({ head, children }: { head?: ReactNode; children: ReactNode }) {
  const { data: me, isLoading } = useMe()
  const loc = useLocation()
  const qc = useQueryClient()
  const nav = useNavigate()
  if (isLoading) return <Loading />
  if (!me) return <Navigate to={`/masuk?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  const logout = async () => {
    await api('/v1/auth/logout', { method: 'POST' })
    qc.clear()
    nav('/')
  }
  const link = ({ isActive }: { isActive: boolean }) => `inline-flex min-h-11 items-center border-b-2 px-1.5 text-sm font-medium ${isActive ? 'border-brand text-ink' : 'border-transparent hover:border-line hover:text-brand'}`
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-cream">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Logo />
          <nav className="flex flex-wrap items-center gap-1">
            <NavLink to="/app" end className={link}>Acara saya</NavLink>
            <NavLink to="/app/pesanan" className={link}>Pesanan</NavLink>
            <NavLink to="/app/profil" className={link}>Profil</NavLink>
            <button onClick={logout} className="min-h-11 px-3 text-sm text-muted underline-offset-4 hover:text-brand hover:underline">Keluar</button>
          </nav>
        </div>
      </header>
      {head}
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  )
}

// Sign-in sits beside the artefact the account produces: a personal invitation with its check-in stub.
function AuthCard({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="hidden flex-col justify-between border-r border-line bg-sand p-10 lg:flex xl:p-14">
        <Logo />
        <div>
          <p className="max-w-lg font-display text-4xl leading-[1.1] font-semibold xl:text-[2.75rem]">
            Tamu yang diundang, <span className="text-brand"><span className="whitespace-nowrap">benar-benar</span> datang.</span>
          </p>
          <div className="mt-12 max-w-sm"><InviteSample stubBg="var(--color-sand)" /></div>
        </div>
        <p className="text-xs text-muted">© {new Date().getFullYear()} datengin.id</p>
      </aside>
      <div className="grid place-items-center px-4 py-10">
        <div className="enter w-full max-w-sm">
          <div className="mb-10 lg:hidden"><Logo /></div>
          <h1 className="text-3xl sm:text-4xl">{title}</h1>
          <p className="mt-2 mb-8 text-muted">{sub}</p>
          {children}
        </div>
      </div>
    </div>
  )
}

export function Login() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const next = new URLSearchParams(useLocation().search).get('next') || '/app'
  const { busy, error, run } = useAction()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    run(() => api('/v1/auth/login', { body: { email: f.get('email'), password: f.get('password') } })).then((ok) => {
      if (!ok) return
      qc.invalidateQueries({ queryKey: ['me'] })
      nav(next.startsWith('/') ? next : '/app')
    })
  }
  return (
    <AuthCard title="Masuk" sub="Lanjutkan mengatur undangan dan daftar tamu Anda.">
      <form onSubmit={submit}>
        <Field label="Email"><input className="input" name="email" type="email" required autoComplete="email" /></Field>
        <Field label="Kata sandi"><input className="input" name="password" type="password" required minLength={8} autoComplete="current-password" /></Field>
        <ErrorText error={error} />
        <button className="btn w-full" disabled={busy}>Masuk</button>
      </form>
      <p className="mt-6 text-sm text-muted">
        Belum punya akun? <Link className="font-semibold text-brand" to={`/daftar?next=${encodeURIComponent(next)}`}>Daftar gratis</Link>
      </p>
    </AuthCard>
  )
}

export function Register() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const next = new URLSearchParams(useLocation().search).get('next') || '/app/baru'
  const { busy, error, run } = useAction()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    run(() => api('/v1/auth/register', { body: { name: f.get('name'), email: f.get('email'), password: f.get('password') } })).then((ok) => {
      if (!ok) return
      qc.invalidateQueries({ queryKey: ['me'] })
      nav(next.startsWith('/') ? next : '/app')
    })
  }
  return (
    <AuthCard title="Daftar gratis" sub="Coba 7 hari dalam mode draf. Bayar hanya saat undangan siap diterbitkan.">
      <form onSubmit={submit}>
        <Field label="Nama"><input className="input" name="name" required minLength={2} autoComplete="name" /></Field>
        <Field label="Email"><input className="input" name="email" type="email" required autoComplete="email" /></Field>
        <Field label="Kata sandi" hint="Minimal 8 karakter"><input className="input" name="password" type="password" required minLength={8} autoComplete="new-password" /></Field>
        <ErrorText error={error} />
        <button className="btn w-full" disabled={busy}>Buat akun</button>
        <p className="mt-3 text-xs text-muted">
          Dengan mendaftar Anda menyetujui <Link className="underline" to="/legal/syarat">syarat</Link> dan <Link className="underline" to="/legal/privasi">kebijakan privasi</Link>.
        </p>
      </form>
      <p className="mt-6 text-sm text-muted">Sudah punya akun? <Link className="font-semibold text-brand" to="/masuk">Masuk</Link></p>
    </AuthCard>
  )
}

type SpaceItem = { id: string; slug: string; title: string; event_type: string; status: string; package_name: string; role: string; starts_at: string | null; active_until: string }

export function SpaceList() {
  const { data } = useQuery({ queryKey: ['spaces'], queryFn: () => api<SpaceItem[]>('/v1/spaces') })
  return (
    <AppLayout head={<PageHead title="Acara saya" actions={<Link to="/app/baru" className="btn">Buat acara</Link>} />}>
      {!data ? <Loading /> : data.length === 0 ? (
        <div className="enter rounded-lg border-2 border-dashed border-line px-6 py-10 text-center">
          <h2 className="h-section">Belum ada acara</h2>
          <p className="mx-auto mt-1 max-w-md text-muted">Coba gratis 7 hari: buat undangan, atur tamu, dan lihat pratinjaunya sebelum memilih paket.</p>
          <Link to="/app/baru" className="btn mt-5">Buat acara pertama</Link>
        </div>
      ) : (
        // Each event is drawn as the invitation it produces: type, names, date, and a torn stub for its state.
        <div className="stagger grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((s) => (
            <Link key={s.id} to={`/app/s/${s.id}`} className="card press flex flex-col px-5 pt-5 pb-4 [--stub-pad:1.25rem] hover:border-brand">
              <p className="text-xs font-semibold text-muted">Undangan {EVENT_TYPES[s.event_type]?.toLowerCase()}</p>
              <h2 className="mt-2 font-display text-2xl leading-tight font-semibold break-words">{s.title}</h2>
              <p className="mt-1 text-sm text-muted">{s.starts_at ? fmtDate(s.starts_at) : 'Tanggal belum diatur'}</p>
              <p className="mt-4 mb-6 truncate text-sm text-muted">/u/{s.slug}</p>
              <div className="stub mt-auto flex items-center justify-between gap-2 pt-3.5">
                <Badge tone={statusTone(s.status)}>{STATUS[s.status]}</Badge>
                <span className="text-xs text-muted">Paket {s.package_name}{s.role === 'coadmin' ? ' · co-admin' : ''}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </AppLayout>
  )
}

// Fields that differ per event type (SPC-02).
const HOST_FIELDS: Record<string, [string, string][]> = {
  pernikahan: [['name1', 'Nama mempelai wanita'], ['parents1', 'Keterangan orang tua (opsional)'], ['name2', 'Nama mempelai pria'], ['parents2', 'Keterangan orang tua (opsional)']],
  aqiqah: [['name', 'Nama anak'], ['detail', 'Putra/putri dari (opsional)']],
  khitanan: [['name', 'Nama anak'], ['detail', 'Putra dari (opsional)']],
  ulang_tahun: [['name', 'Nama yang berulang tahun'], ['detail', 'Keterangan, mis. ulang tahun ke-17']],
  wisuda: [['name', 'Nama wisudawan'], ['detail', 'Program studi dan kampus']],
  gathering: [['name', 'Nama organisasi atau acara'], ['detail', 'Keterangan singkat']],
}

function StepTitle({ n, children }: { n: number; children: ReactNode }) {
  return (
    <h2 className="h-section mb-3 flex items-baseline gap-2">
      <span className="font-sans text-sm font-semibold text-muted tabular-nums">{n}</span>{children}
    </h2>
  )
}

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

export function NewSpace() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const params = new URLSearchParams(useLocation().search)
  const initialType = params.get('type') ?? ''
  const [type, setType] = useState(initialType in EVENT_TYPES ? initialType : '')
  const [hosts, setHosts] = useState<Record<string, string>>({})
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [tpl, setTpl] = useState(params.get('template') ?? '')
  const [slugState, setSlugState] = useState<{ valid: boolean; available: boolean } | null>(null)
  const { busy, error, run } = useAction()
  const { data: templates } = useQuery({
    queryKey: ['templates', type],
    queryFn: () => api<Template[]>('/v1/public/templates?event_type=' + type),
    enabled: !!type,
  })

  useEffect(() => {
    const t = type === 'pernikahan' ? [hosts.name1, hosts.name2].filter(Boolean).join(' & ') : hosts.name || ''
    setTitle(t)
    if (!slugTouched) setSlug(slugify(type === 'pernikahan' ? [hosts.name1, hosts.name2].filter(Boolean).map((n) => n.split(' ')[0]).join('-') : t))
  }, [hosts, type, slugTouched])

  useEffect(() => {
    if (slug.length < 3) return setSlugState(null)
    const id = setTimeout(() => api<{ valid: boolean; available: boolean }>('/v1/public/slug/' + slug).then(setSlugState).catch(() => setSlugState(null)), 300)
    return () => clearTimeout(id)
  }, [slug])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      const r = await api<{ id: string }>('/v1/spaces', { body: { event_type: type, title, slug, hosts, template_id: tpl || undefined } })
      qc.invalidateQueries({ queryKey: ['spaces'] })
      nav(`/app/s/${r.id}/sesi?baru=1`)
    })
  }

  return (
    <AppLayout head={<PageHead kicker={<Link to="/app" className="underline-offset-4 hover:underline">Acara saya</Link>} title="Buat acara" sub="Gratis 7 hari dalam mode draf. Terbitkan setelah memilih paket." />}>
      <div className="max-w-2xl">
        <form onSubmit={submit} className="card enter">
          <StepTitle n={1}>Jenis acara</StepTitle>
          <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Object.entries(EVENT_TYPES).map(([k, v]) => (
              <button type="button" key={k} onClick={() => { setType(k); setHosts({}); setTpl('') }} aria-pressed={k === type} className={k === type ? 'btn' : 'btn-ghost'}>
                {v}
              </button>
            ))}
          </div>
          {type && (
            // Keyed by type: the fields change with the event type, so they re-enter instead of swapping in place.
            <div key={type} className="enter">
              <StepTitle n={2}>Data acara</StepTitle>
              {HOST_FIELDS[type].map(([k, label]) => (
                <Field key={k} label={label}>
                  <input className="input" value={hosts[k] ?? ''} required={!label.includes('opsional')} maxLength={200}
                    onChange={(e) => setHosts({ ...hosts, [k]: e.target.value })} />
                </Field>
              ))}
              <Field label="Judul undangan"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={120} /></Field>
              <Field label="Alamat undangan" hint="Huruf kecil, angka, dan tanda hubung. Bisa diganti sekali sebelum undangan dikirim.">
                <div className="flex items-center gap-1">
                  <span className="text-sm text-muted">/u/</span>
                  <input className="input" value={slug} required pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
                    onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()) }} />
                </div>
                {slugState && (
                  <span key={String(slugState.valid && slugState.available)} className={`enter mt-1 block text-xs ${slugState.valid && slugState.available ? 'text-accent' : 'text-red-700'}`}>
                    {!slugState.valid ? 'Format alamat tidak valid' : slugState.available ? 'Alamat tersedia' : 'Alamat sudah dipakai'}
                  </span>
                )}
              </Field>
              <StepTitle n={3}>Template</StepTitle>
              <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {templates?.filter((t) => t.tier === 'standard').map((t) => (
                  <button type="button" key={t.id} onClick={() => setTpl(t.id)} aria-pressed={tpl === t.id}
                    className={`press min-h-14 rounded-md border-2 p-3 text-left ${tpl === t.id ? 'border-brand' : 'border-line hover:border-ink/40'}`}
                    style={{ background: t.theme.bg, color: t.theme.text }}>
                    <span style={{ color: t.theme.primary, fontFamily: t.theme.font }} className="text-lg">{t.name}</span>
                  </button>
                ))}
              </div>
              <ErrorText error={error} />
              <button className="btn w-full" disabled={busy || (slugState !== null && !(slugState.valid && slugState.available))}>Buat acara</button>
            </div>
          )}
        </form>
      </div>
    </AppLayout>
  )
}

export function Profile() {
  const { data: me } = useMe()
  const qc = useQueryClient()
  const profile = useAction()
  const pw = useAction()
  const [saved, setSaved] = useState('')
  if (!me) return <AppLayout><Loading /></AppLayout>
  return (
    <AppLayout head={<PageHead title="Profil" sub={me.email} />}>
      <div className="stagger grid max-w-3xl gap-6 md:grid-cols-2">
        <form className="card" onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          profile.run(() => api('/v1/me', { method: 'PUT', body: { name: f.get('name'), phone: f.get('phone') } })).then((ok) => {
            if (ok) { qc.invalidateQueries({ queryKey: ['me'] }); setSaved('Profil disimpan') }
          })
        }}>
          <h2 className="h-section mb-4">Profil</h2>
          <Field label="Email"><input className="input bg-sand/60" value={me.email} disabled /></Field>
          <Field label="Nama"><input className="input" name="name" defaultValue={me.name} required minLength={2} /></Field>
          <Field label="Nomor WhatsApp"><input className="input" name="phone" defaultValue={me.phone} inputMode="tel" /></Field>
          <ErrorText error={profile.error} />
          {saved && <p key={saved} role="status" className="enter mb-2 text-sm font-semibold text-accent">{saved}</p>}
          <button className="btn" disabled={profile.busy}>Simpan</button>
        </form>
        <form className="card" onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = new FormData(form)
          pw.run(() => api('/v1/me/password', { method: 'PUT', body: { old: f.get('old'), new: f.get('new') } })).then((ok) => {
            if (ok) { form.reset(); setSaved('Kata sandi diganti') }
          })
        }}>
          <h2 className="h-section mb-4">Kata sandi</h2>
          <Field label="Kata sandi lama"><input className="input" name="old" type="password" required autoComplete="current-password" /></Field>
          <Field label="Kata sandi baru"><input className="input" name="new" type="password" required minLength={8} autoComplete="new-password" /></Field>
          <ErrorText error={pw.error} />
          <button className="btn" disabled={pw.busy}>Ganti kata sandi</button>
        </form>
      </div>
    </AppLayout>
  )
}

type Order = { id: string; number: string; kind: string; package_name: string; total: number; status: string; created_at: string; paid_at: string | null; space_title: string }

export function Orders() {
  const { data } = useQuery({ queryKey: ['my-orders'], queryFn: () => api<Order[]>('/v1/me/orders') })
  return (
    <AppLayout head={<PageHead title="Pesanan" sub="Invoice setiap paket yang Anda pilih." />}>
      {!data ? <Loading /> : data.length === 0 ? (
        <div className="card enter">
          <h2 className="h-section">Belum ada pesanan</h2>
          <p className="mt-1 max-w-prose text-muted">Pesanan dan invoice muncul di sini setelah Anda memilih paket untuk salah satu acara. Selama masa coba, acara tetap bisa diatur tanpa membayar.</p>
          <Link to="/app" className="btn-ghost btn-sm mt-4">Ke acara saya</Link>
        </div>
      ) : (
        <div className="card enter overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th>Nomor</th><th>Acara</th><th>Paket</th><th>Total</th><th>Status</th><th>Tanggal</th><th /></tr></thead>
            <tbody>
              {data.map((o) => (
                <tr key={o.id}>
                  <td className="font-mono text-xs">{o.number}</td>
                  <td>{o.space_title}</td>
                  <td>{o.package_name}{o.kind === 'upgrade' ? ' (naik paket)' : ''}</td>
                  <td>{rp(o.total)}</td>
                  <td><Badge tone={statusTone(o.status)}>{STATUS[o.status]}</Badge></td>
                  <td>{fmtDate(o.created_at)}</td>
                  <td><Link className="text-brand" to={`/app/pesanan/${o.id}`}>Invoice</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppLayout>
  )
}

type OrderDetail = Order & { subtotal: number; discount: number; promo_code: string | null; user_name: string; user_email: string; payment_method: string | null; payment_ref: string | null; package: { name: string; active_days: number } }

/** Invoice page; "Unduh PDF" uses the browser's print-to-PDF (ACC-03). */
export function Invoice() {
  const { id } = useParams()
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: () => api<{ contact_wa: string }>('/v1/public/config') })
  const { data: o, error } = useQuery({ queryKey: ['order', id], queryFn: () => api<OrderDetail>('/v1/me/orders/' + id) })
  if (error) return <AppLayout><ErrorText error={error} /></AppLayout>
  if (!o) return <AppLayout><Loading /></AppLayout>
  return (
    <AppLayout>
      <div className="enter mx-auto max-w-2xl">
        <div className="mb-4 flex justify-end gap-2 print:hidden">
          <button className="btn-ghost btn-sm" onClick={() => window.print()}>Unduh PDF</button>
        </div>
        <div className="card print:border-0">
          <div className="flex items-start justify-between">
            <Logo />
            <div className="text-right">
              <p className="font-display text-2xl font-semibold">Invoice</p>
              <p className="font-mono text-sm">{o.number}</p>
              <Badge tone={statusTone(o.status)}>{STATUS[o.status]}</Badge>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
            <div><p className="text-muted">Ditagihkan kepada</p><p className="font-semibold">{o.user_name}</p><p>{o.user_email}</p></div>
            <div className="text-right"><p className="text-muted">Tanggal</p><p>{fmtDateTime(o.created_at)}</p>{o.paid_at && <p>Dibayar {fmtDateTime(o.paid_at)}</p>}</div>
          </div>
          <table className="table mt-6">
            <tbody>
              <tr><td>Paket {o.package.name} ({o.kind === 'upgrade' ? 'naik paket' : `${o.package.active_days} hari`}): {o.space_title}</td><td className="text-right">{rp(o.subtotal)}</td></tr>
              {o.discount > 0 && <tr><td>Diskon {o.promo_code}</td><td className="text-right">−{rp(o.discount)}</td></tr>}
              <tr><td className="font-bold">Total</td><td className="text-right font-bold">{rp(o.total)}</td></tr>
            </tbody>
          </table>
          {o.status === 'pending' && (
            <div className="mt-6 rounded-lg bg-amber-50 p-4 text-sm text-amber-900 print:hidden">
              <p className="font-semibold">Menunggu pembayaran</p>
              <p className="mt-1">Pembayaran online sedang disiapkan. Untuk sekarang, hubungi kami untuk instruksi transfer dan sebutkan nomor pesanan <b>{o.number}</b>. Space aktif otomatis setelah pembayaran dikonfirmasi.</p>
              {cfg?.contact_wa && (
                <a className="btn btn-sm mt-3" target="_blank" rel="noopener"
                  href={`https://wa.me/${cfg.contact_wa}?text=${encodeURIComponent(`Halo, saya ingin membayar pesanan ${o.number} (${rp(o.total)}).`)}`}>
                  Konfirmasi via WhatsApp
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  )
}

export function Join() {
  const { token } = useParams()
  const nav = useNavigate()
  const { busy, error, run } = useAction()
  return (
    <AppLayout>
      <div className="card enter mx-auto max-w-md text-center">
        <h1 className="text-2xl">Undangan menjadi co-admin</h1>
        <p className="mt-2 text-muted">Anda akan bisa mengelola isi undangan dan daftar tamu acara ini.</p>
        <ErrorText error={error} />
        <button className="btn mt-4" disabled={busy}
          onClick={() => run(async () => { const r = await api<{ space_id: string }>('/v1/join/' + token, { method: 'POST' }); nav('/app/s/' + r.space_id) })}>
          Terima
        </button>
      </div>
    </AppLayout>
  )
}
