import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, NavLink, useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, fmtDate, fmtDateTime, rp, EVENT_TYPES, STATUS } from '../api'
import { Badge, ErrorText, Field, Loading, Logo, Stat, statusTone, useAction } from '../ui'

// Loading, error and empty rows for admin tables, so an empty list never reads as a broken page.
function TableState({ data, error, cols, empty }: { data: unknown[] | undefined; error: unknown; cols: number; empty: string }) {
  if (data?.length) return null
  const msg = error ? 'Gagal memuat data. Muat ulang halaman untuk mencoba lagi.' : !data ? 'Memuat…' : empty
  return <tr><td colSpan={cols} className={`py-10 text-center ${error ? 'text-red-700' : 'text-muted'}`}>{msg}</td></tr>
}

function useAdmin() {
  return useQuery({
    queryKey: ['admin-me'],
    queryFn: () => api<{ email: string }>('/v1/admin/me').catch((e) => (e instanceof ApiError && e.status === 401 ? null : Promise.reject(e))),
  })
}

const NAV = [
  ['', 'Dashboard'], ['klien', 'Klien'], ['pesanan', 'Pesanan'], ['paket', 'Paket'], ['template', 'Template'],
  ['promo', 'Promo'], ['konten', 'Konten'], ['moderasi', 'Moderasi'], ['log', 'Log'],
]

export function AdminPage() {
  const { page = '' } = useParams()
  const { data: me, isLoading } = useAdmin()
  const qc = useQueryClient()
  const nav = useNavigate()
  if (isLoading) return <Loading />
  if (!me) return <Navigate to="/admin/masuk" replace />
  const link = ({ isActive }: { isActive: boolean }) => `block rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-brand text-white' : 'hover:bg-stone-100'}`
  const pages: Record<string, ReactNode> = {
    '': <Dashboard />, klien: <Clients />, pesanan: <AdminOrders />, paket: <Packages />, template: <Templates />,
    promo: <Promos />, konten: <ContentAdmin />, moderasi: <Moderation />, log: <AuditLog />,
  }
  return (
    <div className="min-h-screen md:grid md:grid-cols-[220px_1fr]">
      <aside className="border-b border-stone-200 bg-white p-4 md:min-h-screen md:border-r md:border-b-0">
        <Logo />
        <p className="mt-1 mb-4 text-xs text-muted">Admin · {me.email}</p>
        <nav className="flex gap-1 overflow-x-auto md:block md:space-y-1">
          {NAV.map(([p, l]) => <NavLink key={p} end to={`/admin${p ? '/' + p : ''}`} className={link}>{l}</NavLink>)}
        </nav>
        <button className="mt-4 text-sm text-muted" onClick={async () => { await api('/v1/admin/auth/logout', { method: 'POST' }); qc.clear(); nav('/admin/masuk') }}>Keluar</button>
      </aside>
      <main className="min-w-0 p-4 md:p-6">{pages[page] ?? <p>Halaman tidak ditemukan.</p>}</main>
    </div>
  )
}

export function AdminLogin() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const [enroll, setEnroll] = useState<{ secret: string; qr: string } | null>(null)
  const { busy, error, run } = useAction()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    run(async () => {
      const res = await fetch('/v1/admin/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: f.get('email'), password: f.get('password'), code: f.get('code') ?? '' }),
      })
      const j = await res.json()
      if (res.status === 202) return setEnroll(j)
      if (!res.ok) throw new Error(j.error)
      await qc.invalidateQueries({ queryKey: ['admin-me'] })
      nav('/admin')
    })
  }
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <form onSubmit={submit} className="card w-full max-w-sm">
        <div className="mb-4"><Logo /></div>
        <h1 className="mb-4 text-xl font-bold">Masuk admin</h1>
        <Field label="Email"><input className="input" name="email" type="email" required autoComplete="username" /></Field>
        <Field label="Kata sandi"><input className="input" name="password" type="password" required autoComplete="current-password" /></Field>
        {enroll && (
          <div className="mb-4 rounded-xl bg-brand-soft p-3 text-sm">
            <p className="font-semibold">Aktifkan 2FA</p>
            <p>Pindai dengan Google Authenticator atau aplikasi sejenis, lalu masukkan kode 6 angka.</p>
            <img src={enroll.qr} alt="QR 2FA" className="mx-auto my-2 size-48" />
            <code className="block text-center break-all">{enroll.secret}</code>
          </div>
        )}
        <Field label="Kode 2FA"><input className="input" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" /></Field>
        <ErrorText error={error} />
        <button className="btn w-full" disabled={busy}>Masuk</button>
      </form>
    </div>
  )
}

function Dashboard() {
  const { data: d } = useQuery({
    queryKey: ['admin-dash'],
    queryFn: () => api<{ revenue: number; revenue_30d: number; paid_orders: number; pending_orders: number; active_spaces: number; total_spaces: number; clients: number; open_reports: number; by_package: Record<string, number> | null; upcoming: { name: string; starts_at: string; title: string; slug: string }[] }>('/v1/admin/dashboard'),
    refetchInterval: 30000,
  })
  if (!d) return <Loading />
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Dashboard</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Pendapatan" value={rp(d.revenue)} sub={`${rp(d.revenue_30d)} dalam 30 hari`} />
        <Stat label="Pesanan lunas" value={d.paid_orders} sub={`${d.pending_orders} menunggu konfirmasi`} />
        <Stat label="Space terbit" value={d.active_spaces} sub={`${d.total_spaces} total space`} />
        <Stat label="Klien" value={d.clients} sub={`${d.open_reports} laporan terbuka`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 font-semibold">Space berbayar per paket</h2>
          {Object.entries(d.by_package ?? {}).map(([k, v]) => <p key={k} className="flex justify-between border-b border-stone-100 py-1"><span>{k}</span><b>{v}</b></p>)}
          {!d.by_package && <p className="text-muted">Belum ada.</p>}
          <p className="mt-3 text-xs text-muted">Kuota WhatsApp tampil setelah WhatsApp Cloud API dihubungkan.</p>
        </div>
        <div className="card">
          <h2 className="mb-2 font-semibold">Acara 14 hari ke depan</h2>
          {d.upcoming.map((u, i) => <p key={i} className="border-b border-stone-100 py-1 text-sm"><b>{u.title}</b> · {u.name} · {fmtDateTime(u.starts_at)}</p>)}
          {d.upcoming.length === 0 && <p className="text-muted">Tidak ada.</p>}
        </div>
      </div>
    </div>
  )
}

function Clients() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [pw, setPw] = useState('')
  const act = useAction()
  const { data, error } = useQuery({ queryKey: ['admin-clients', q], queryFn: () => api<{ id: string; email: string; name: string; disabled_at: string | null; created_at: string; spaces: number; spent: number }[]>('/v1/admin/clients?q=' + encodeURIComponent(q)) })
  const { data: detail } = useQuery({
    queryKey: ['admin-client', open], enabled: !!open,
    queryFn: () => api<{ spaces: { id: string; slug: string; title: string; status: string; package_code: string }[]; orders: { id: string; number: string; total: number; status: string }[] }>('/v1/admin/clients/' + open),
  })
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Klien</h1>
      <input className="input max-w-sm" placeholder="Cari email atau nama" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorText error={act.error} />
      {pw && <p className="rounded-xl bg-teal-50 p-3 text-sm">Kata sandi sementara: <code className="font-bold">{pw}</code>. Sampaikan ke klien dan minta segera menggantinya.</p>}
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Klien</th><th>Space</th><th>Belanja</th><th>Daftar</th><th>Status</th><th /></tr></thead>
          <tbody>
            <TableState data={data} error={error} cols={6} empty={q ? `Tidak ada klien yang cocok dengan "${q}".` : 'Belum ada klien yang mendaftar.'} />
            {data?.map((u) => (
              <tr key={u.id}>
                <td><button className="text-left" onClick={() => setOpen(open === u.id ? null : u.id)}><b>{u.name}</b><br /><span className="text-xs text-muted">{u.email}</span></button>
                  {open === u.id && detail && (
                    <div className="mt-2 text-xs">
                      {detail.spaces.map((s) => <p key={s.id}>• {s.title} (/{s.slug}) · {s.package_code} · {STATUS[s.status]}</p>)}
                      {detail.orders.map((o) => <p key={o.id}>• {o.number} · {rp(o.total)} · {STATUS[o.status]}</p>)}
                    </div>
                  )}
                </td>
                <td>{u.spaces}</td><td>{rp(u.spent)}</td><td>{fmtDate(u.created_at)}</td>
                <td>{u.disabled_at ? <Badge tone="red">Nonaktif</Badge> : <Badge tone="green">Aktif</Badge>}</td>
                <td className="space-x-2 whitespace-nowrap">
                  <button className="text-sm text-brand" onClick={() => act.run(() => api(`/v1/admin/clients/${u.id}/disable`, { body: { disabled: !u.disabled_at } })).then(() => qc.invalidateQueries({ queryKey: ['admin-clients'] }))}>
                    {u.disabled_at ? 'Aktifkan' : 'Nonaktifkan'}
                  </button>
                  <button className="text-sm text-brand" onClick={() => confirm(`Reset kata sandi ${u.email}?`) && act.run(async () => setPw((await api<{ password: string }>(`/v1/admin/clients/${u.id}/reset-password`, { method: 'POST' })).password))}>Reset akses</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

type AdminOrder = { id: string; number: string; kind: string; package_name: string; total: number; discount: number; promo_code: string | null; status: string; payment_method: string | null; payment_ref: string | null; created_at: string; email: string; name: string; space_title: string }

function AdminOrders() {
  const qc = useQueryClient()
  const [status, setStatus] = useState('pending')
  const [q, setQ] = useState('')
  const act = useAction()
  const { data, error } = useQuery({ queryKey: ['admin-orders', status, q], queryFn: () => api<AdminOrder[]>(`/v1/admin/orders?status=${status}&q=${encodeURIComponent(q)}`) })
  const done = () => qc.invalidateQueries({ queryKey: ['admin-orders'] })
  const confirmPay = (o: AdminOrder) => {
    const ref = prompt(`Konfirmasi pembayaran ${o.number} sebesar ${rp(o.total)}.\nReferensi transfer (opsional):`)
    if (ref === null) return
    act.run(() => api(`/v1/admin/orders/${o.id}/confirm`, { body: { method: 'transfer_manual', ref } })).then(done)
  }
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Pesanan</h1>
      <div className="flex flex-wrap gap-2">
        {['pending', 'paid', 'cancelled', 'refunded', ''].map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={status === s ? 'btn btn-sm' : 'btn-ghost btn-sm'}>{s ? STATUS[s] : 'Semua'}</button>
        ))}
        <input className="input max-w-xs" placeholder="Nomor atau email" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorText error={act.error} />
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Nomor</th><th>Klien</th><th>Paket</th><th>Total</th><th>Status</th><th>Dibuat</th><th /></tr></thead>
          <tbody>
            <TableState data={data} error={error} cols={7} empty={
              q ? 'Tidak ada pesanan yang cocok dengan pencarian.'
                : status === 'pending' ? 'Tidak ada pesanan yang menunggu konfirmasi pembayaran.'
                : status ? `Tidak ada pesanan berstatus ${STATUS[status].toLowerCase()}.` : 'Belum ada pesanan.'} />
            {data?.map((o) => (
              <tr key={o.id}>
                <td className="font-mono text-xs">{o.number}</td>
                <td>{o.name}<br /><span className="text-xs text-muted">{o.email} · {o.space_title}</span></td>
                <td>{o.package_name}{o.kind === 'upgrade' ? ' (naik)' : ''}{o.promo_code ? <span className="text-xs text-muted"><br />promo {o.promo_code}</span> : null}</td>
                <td>{rp(o.total)}</td>
                <td><Badge tone={statusTone(o.status)}>{STATUS[o.status]}</Badge>{o.payment_ref ? <span className="block text-xs text-muted">{o.payment_ref}</span> : null}</td>
                <td>{fmtDateTime(o.created_at)}</td>
                <td className="space-x-2 whitespace-nowrap">
                  {o.status === 'pending' && <>
                    <button className="btn btn-sm" disabled={act.busy} onClick={() => confirmPay(o)}>Konfirmasi lunas</button>
                    <button className="text-sm text-red-700" onClick={() => confirm('Batalkan pesanan?') && act.run(() => api(`/v1/admin/orders/${o.id}/cancel`, { method: 'POST' })).then(done)}>Batal</button>
                  </>}
                  {o.status === 'paid' && <button className="text-sm text-red-700" onClick={() => confirm('Tandai dikembalikan (refund)?') && act.run(() => api(`/v1/admin/orders/${o.id}/refund`, { method: 'POST' })).then(done)}>Refund</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** JsonCrud edits rows of a simple admin table as a JSON object per row. */
function JsonCrud<T extends { id: string }>({ title, path, fields, summary, blank }: {
  title: string; path: string; fields: (keyof T)[]; summary: (row: T) => ReactNode; blank: Partial<T>
}) {
  const qc = useQueryClient()
  const { data, error } = useQuery({ queryKey: ['admin', path], queryFn: () => api<T[]>('/v1/admin/' + path) })
  const [edit, setEdit] = useState<{ id?: string; json: string } | null>(null)
  const act = useAction()
  const open = (row?: T) => setEdit({ id: row?.id, json: JSON.stringify(Object.fromEntries(fields.map((f) => [f, (row ?? blank)[f] ?? null])), null, 2) })
  const save = () => act.run(async () => {
    let body: unknown
    try { body = JSON.parse(edit!.json) } catch { throw new Error('JSON tidak valid') }
    await api(`/v1/admin/${path}${edit!.id ? '/' + edit!.id : ''}`, { method: edit!.id ? 'PUT' : 'POST', body })
    setEdit(null)
    qc.invalidateQueries({ queryKey: ['admin', path] })
  })
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">{title}</h1><button className="btn" onClick={() => open()}>+ Tambah</button></div>
      {edit && (
        <div className="card">
          <textarea className="input font-mono text-sm" rows={14} value={edit.json} onChange={(e) => setEdit({ ...edit, json: e.target.value })} />
          <ErrorText error={act.error} />
          <div className="mt-2 flex gap-2"><button className="btn" disabled={act.busy} onClick={save}>Simpan</button><button className="btn-ghost" onClick={() => setEdit(null)}>Batal</button></div>
        </div>
      )}
      <div className="space-y-2">
        {error ? <ErrorText error={error} /> : !data ? <Loading /> : data.length === 0 && (
          <p className="card text-muted">Belum ada data. Klik "+ Tambah" untuk membuat yang pertama.</p>
        )}
        {data?.map((row) => (
          <div key={row.id} className="card flex items-start justify-between gap-3">
            <div className="min-w-0">{summary(row)}</div>
            <button className="btn-ghost btn-sm" onClick={() => open(row)}>Ubah</button>
          </div>
        ))}
      </div>
    </div>
  )
}

type PkgRow = { id: string; code: string; name: string; price: number; active_days: number; guest_limit: number | null; wa_quota: number; gallery_limit: number | null; features: Record<string, unknown>; status: string; sort: number; version: number }

function Packages() {
  return (
    <>
      <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Perubahan paket menaikkan versi dan tidak mengubah pesanan atau space yang sudah dibeli. Fitur: coadmin, gift, pin, checkin, reminder, premium, tables; watermark: full/small/none.</p>
      <JsonCrud<PkgRow> title="Paket" path="packages" blank={{ status: 'draft', features: {}, wa_quota: 0, active_days: 365 }}
        fields={['code', 'name', 'price', 'active_days', 'guest_limit', 'wa_quota', 'gallery_limit', 'features', 'status', 'sort']}
        summary={(p) => <><b>{p.name}</b> <Badge tone={p.status === 'active' ? 'green' : 'stone'}>{p.status}</Badge><p className="text-sm text-muted">{p.code} · {rp(p.price)} · {p.active_days} hari · v{p.version}</p></>} />
    </>
  )
}

type TplRow = { id: string; name: string; event_types: string[]; tier: string; theme: Record<string, string>; status: string }

function Templates() {
  return (
    <>
      <p className="mb-4 rounded-xl bg-stone-100 p-3 text-sm">Template draft tidak tampil ke klien. Tema: primary, bg, text (#RRGGBB) dan font (nama Google Font). Jenis acara: {Object.keys(EVENT_TYPES).join(', ')}.</p>
      <JsonCrud<TplRow> title="Template" path="templates" blank={{ status: 'draft', tier: 'standard', event_types: ['pernikahan'], theme: { primary: '#C2410C', bg: '#FFF8F1', text: '#3B2A1A', font: 'Lora' } }}
        fields={['name', 'event_types', 'tier', 'theme', 'status']}
        summary={(t) => (
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-lg" style={{ background: t.theme.bg, color: t.theme.primary, fontFamily: t.theme.font }}>Aa</span>
            <div><b>{t.name}</b> <Badge tone={t.status === 'published' ? 'green' : 'stone'}>{t.status}</Badge> {t.tier === 'premium' && <Badge tone="brand">premium</Badge>}
              <p className="text-sm text-muted">{t.event_types.map((e) => EVENT_TYPES[e]).join(', ')} · <a className="text-brand" href={`/demo/${t.id}`} target="_blank" rel="noopener">pratinjau</a></p></div>
          </div>
        )} />
    </>
  )
}

type PromoRow = { id: string; code: string; kind: string; value: number; max_uses: number | null; used: number; valid_until: string | null; active: boolean }

function Promos() {
  return (
    <JsonCrud<PromoRow> title="Promo dan referral" path="promos" blank={{ kind: 'percent', value: 25, active: true }}
      fields={['code', 'kind', 'value', 'max_uses', 'valid_until', 'active']}
      summary={(p) => <><b className="font-mono">{p.code}</b> {p.active ? <Badge tone="green">aktif</Badge> : <Badge>nonaktif</Badge>}
        <p className="text-sm text-muted">{p.kind === 'percent' ? `${p.value}%` : rp(p.value)} · dipakai {p.used}{p.max_uses ? '/' + p.max_uses : ''} · berlaku sampai {p.valid_until ? fmtDate(p.valid_until) : 'tanpa batas'}</p></>} />
  )
}

type FaqRow = { id: string; question: string; answer: string; sort: number; published: boolean }

function ContentAdmin() {
  const qc = useQueryClient()
  const { data: pages } = useQuery({ queryKey: ['admin-pages'], queryFn: () => api<{ slug: string; title: string; body: string }[]>('/v1/admin/pages') })
  const act = useAction()
  const [saved, setSaved] = useState('')
  return (
    <div className="space-y-8">
      <JsonCrud<FaqRow> title="FAQ" path="faqs" blank={{ published: true, sort: 10 }} fields={['question', 'answer', 'sort', 'published']}
        summary={(f) => <><b>{f.question}</b> {!f.published && <Badge>draft</Badge>}<p className="line-clamp-2 text-sm text-muted">{f.answer}</p></>} />
      <div>
        <h2 className="mb-3 text-xl font-bold">Halaman legal</h2>
        <ErrorText error={act.error} />
        {saved && <p className="mb-2 text-sm text-accent">{saved}</p>}
        {pages?.map((p) => (
          <form key={p.slug} className="card mb-3" onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            act.run(() => api('/v1/admin/pages/' + p.slug, { method: 'PUT', body: { title: f.get('title'), body: f.get('body') } }))
              .then((ok) => { if (ok) { setSaved(`/${p.slug} disimpan`); qc.invalidateQueries({ queryKey: ['admin-pages'] }) } })
          }}>
            <p className="mb-2 text-sm text-muted">/legal/{p.slug}</p>
            <input className="input mb-2" name="title" defaultValue={p.title} required />
            <textarea className="input" name="body" rows={8} defaultValue={p.body} required />
            <button className="btn btn-sm mt-2" disabled={act.busy}>Simpan</button>
          </form>
        ))}
      </div>
    </div>
  )
}

function Moderation() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const act = useAction()
  const { data: reports } = useQuery({ queryKey: ['admin-reports'], queryFn: () => api<{ id: string; reason: string; created_at: string; resolved_at: string | null; space_id: string; slug: string; title: string; status: string }[]>('/v1/admin/reports') })
  const { data: spaces, error: spacesError } = useQuery({ queryKey: ['admin-spaces', q], queryFn: () => api<{ id: string; slug: string; title: string; status: string; package_code: string; email: string; open_reports: number; suspended_reason: string | null }[]>('/v1/admin/spaces?q=' + encodeURIComponent(q)) })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['admin-spaces'] }); qc.invalidateQueries({ queryKey: ['admin-reports'] }) }
  const suspend = (id: string) => { const reason = prompt('Alasan penangguhan:'); if (reason) act.run(() => api(`/v1/admin/spaces/${id}/suspend`, { body: { reason } })).then(refresh) }
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Moderasi</h1>
      <ErrorText error={act.error} />
      <div className="card p-0">
        <h2 className="border-b border-stone-200 p-4 font-semibold">Laporan penyalahgunaan</h2>
        {reports?.map((r) => (
          <div key={r.id} className={`flex flex-wrap items-start justify-between gap-2 border-b border-stone-100 p-4 ${r.resolved_at ? 'opacity-50' : ''}`}>
            <div><b>{r.title}</b> <a className="text-sm text-brand" href={`/u/${r.slug}`} target="_blank" rel="noopener">/u/{r.slug}</a> <Badge tone={statusTone(r.status)}>{STATUS[r.status]}</Badge>
              <p className="text-sm">{r.reason}</p><p className="text-xs text-muted">{fmtDateTime(r.created_at)}</p></div>
            {!r.resolved_at && <div className="flex gap-2">
              {r.status !== 'suspended' && <button className="btn-ghost btn-sm" onClick={() => suspend(r.space_id)}>Tangguhkan</button>}
              <button className="btn-ghost btn-sm" onClick={() => act.run(() => api(`/v1/admin/reports/${r.id}/resolve`, { method: 'POST' })).then(refresh)}>Selesai</button>
            </div>}
          </div>
        ))}
        {reports?.length === 0 && <p className="p-4 text-muted">Tidak ada laporan.</p>}
      </div>
      <div>
        <input className="input mb-3 max-w-sm" placeholder="Cari space, slug, atau email" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th>Space</th><th>Pemilik</th><th>Paket</th><th>Status</th><th /></tr></thead>
            <tbody>
              <TableState data={spaces} error={spacesError} cols={5} empty={q ? 'Tidak ada space yang cocok dengan pencarian.' : 'Belum ada space.'} />
              {spaces?.map((s) => (
                <tr key={s.id}>
                  <td><b>{s.title}</b><br /><a className="text-xs text-brand" href={`/u/${s.slug}`} target="_blank" rel="noopener">/u/{s.slug}</a>{s.open_reports > 0 && <Badge tone="red">{s.open_reports} laporan</Badge>}</td>
                  <td>{s.email}</td><td>{s.package_code}</td>
                  <td><Badge tone={statusTone(s.status)}>{STATUS[s.status]}</Badge>{s.suspended_reason && <span className="block text-xs text-muted">{s.suspended_reason}</span>}</td>
                  <td>{s.status === 'suspended'
                    ? <button className="text-sm text-brand" onClick={() => act.run(() => api(`/v1/admin/spaces/${s.id}/unsuspend`, { method: 'POST' })).then(refresh)}>Pulihkan</button>
                    : s.status !== 'archived' && <button className="text-sm text-red-700" onClick={() => suspend(s.id)}>Tangguhkan</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function AuditLog() {
  const { data, error } = useQuery({ queryKey: ['admin-audit'], queryFn: () => api<{ id: number; actor_type: string; actor_email: string | null; action: string; target_type: string; target_id: string; meta: unknown; created_at: string }[]>('/v1/admin/audit') })
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Log audit</h1>
      <p className="text-sm text-muted">Log hanya bisa ditambah; database menolak perubahan dan penghapusan.</p>
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Target</th><th>Detail</th></tr></thead>
          <tbody>
            <TableState data={data} error={error} cols={5} empty="Belum ada aktivitas tercatat." />
            {data?.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap">{fmtDateTime(l.created_at)}</td>
                <td>{l.actor_email ?? l.actor_type}</td>
                <td className="font-mono text-xs">{l.action}</td>
                <td className="text-xs">{l.target_type} {l.target_id.slice(0, 8)}</td>
                <td className="max-w-xs truncate font-mono text-xs" title={JSON.stringify(l.meta)}>{JSON.stringify(l.meta)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Link to="/admin" className="text-sm text-brand">← Dashboard</Link>
    </div>
  )
}
