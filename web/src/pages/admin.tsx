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

// Same title scale as the client's page band, without the band: the ink sidebar already frames the page.
function AdminHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="enter mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-3xl leading-[1.1] sm:text-[2.75rem]">{title}</h1>
        {sub && <p className="mt-2 max-w-prose text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

function useAdmin() {
  return useQuery({
    queryKey: ['admin-me'],
    queryFn: () => api<{ email: string }>('/v1/admin/me').catch((e) => (e instanceof ApiError && e.status === 401 ? null : Promise.reject(e))),
  })
}

// Grouped by how often an admin opens them: daily queues first, catalogue setup second.
const NAV: [string, [string, string][]][] = [
  ['Kerja harian', [['', 'Dashboard'], ['pesanan', 'Pesanan'], ['moderasi', 'Moderasi'], ['klien', 'Klien']]],
  ['Katalog', [['paket', 'Paket'], ['template', 'Template'], ['promo', 'Promo'], ['konten', 'Konten']]],
  ['Sistem', [['log', 'Log audit']]],
]

export function AdminPage() {
  const { page = '' } = useParams()
  const { data: me, isLoading } = useAdmin()
  const { data: dash } = useDash(!!me)
  const qc = useQueryClient()
  const nav = useNavigate()
  if (isLoading) return <Loading />
  if (!me) return <Navigate to="/admin/masuk" replace />
  // Ink sidebar marks the staff tool apart from the client app; the terracotta count appears only when a queue has work.
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-md px-3 text-sm transition-colors md:min-h-10 ${isActive ? 'bg-cream/10 font-semibold text-cream' : 'text-cream/75 hover:bg-cream/5 hover:text-cream'}`
  const counts: Record<string, number | undefined> = { pesanan: dash?.pending_orders, moderasi: dash?.open_reports }
  const pages: Record<string, ReactNode> = {
    '': <Dashboard />, klien: <Clients />, pesanan: <AdminOrders />, paket: <Packages />, template: <Templates />,
    promo: <Promos />, konten: <ContentAdmin />, moderasi: <Moderation />, log: <AuditLog />,
  }
  return (
    <div className="min-h-screen md:grid md:grid-cols-[232px_1fr]">
      <aside className="bg-ink p-4 text-cream md:sticky md:top-0 md:flex md:h-screen md:flex-col md:overflow-y-auto md:p-5">
        <Logo dark />
        <p className="mt-1 truncate text-xs text-cream/65">Admin · {me.email}</p>
        <nav className="mt-4 flex gap-1 overflow-x-auto md:mt-8 md:block md:space-y-6 md:overflow-visible">
          {NAV.map(([group, items]) => (
            <div key={group} className="contents md:block md:space-y-0.5">
              <p className="mb-1.5 hidden px-3 text-xs font-semibold text-cream/65 md:block">{group}</p>
              {items.map(([p, l]) => (
                <NavLink key={p} end to={`/admin${p ? '/' + p : ''}`} className={link}>
                  {l}
                  {!!counts[p] && <span className="rounded bg-brand px-1.5 py-0.5 text-xs leading-none font-semibold text-white tabular-nums">{counts[p]}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <button className="mt-4 min-h-11 px-3 text-left text-sm text-cream/75 underline-offset-4 hover:text-cream hover:underline md:mt-auto" onClick={async () => { await api('/v1/admin/auth/logout', { method: 'POST' }); qc.clear(); nav('/admin/masuk') }}>Keluar</button>
      </aside>
      <main className="min-w-0 px-4 py-6 md:px-10 md:py-10">{pages[page] ?? <p>Halaman tidak ditemukan.</p>}</main>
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
    // Same split as client sign-in, in the admin's ink so staff know which door they are at.
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="hidden flex-col justify-between bg-ink p-10 text-cream lg:flex xl:p-14">
        <Logo dark />
        <div>
          <p className="max-w-md font-display text-4xl leading-[1.1] font-semibold xl:text-[2.75rem]">Ruang kerja admin</p>
          <p className="mt-4 max-w-sm text-cream/75">Konfirmasi pembayaran, tinjau laporan, dan atur paket serta template yang dilihat klien.</p>
        </div>
        <p className="text-xs text-cream/65">Akses admin memakai 2FA dan tercatat di log audit.</p>
      </aside>
      <div className="grid place-items-center px-4 py-10">
      <form onSubmit={submit} className="enter w-full max-w-sm">
        <div className="mb-10 lg:hidden"><Logo /></div>
        <h1 className="text-3xl sm:text-4xl">Masuk admin</h1>
        <p className="mt-2 mb-8 text-muted">Gunakan email, kata sandi, dan kode dari aplikasi autentikator.</p>
        <Field label="Email"><input className="input" name="email" type="email" required autoComplete="username" /></Field>
        <Field label="Kata sandi"><input className="input" name="password" type="password" required autoComplete="current-password" /></Field>
        {enroll && (
          <div className="enter mb-4 rounded-lg bg-brand-soft p-3 text-sm">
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
    </div>
  )
}

type Dash = {
  revenue: number; revenue_30d: number; paid_orders: number; pending_orders: number; active_spaces: number; total_spaces: number
  clients: number; open_reports: number; by_package: Record<string, number> | null; upcoming: { name: string; starts_at: string; title: string; slug: string }[]
}

// Shared by the dashboard and the sidebar counts, so both read one cached request.
function useDash(enabled: boolean) {
  return useQuery({ queryKey: ['admin-dash'], queryFn: () => api<Dash>('/v1/admin/dashboard'), refetchInterval: 30000, enabled })
}

function Dashboard() {
  const { data: d } = useDash(true)
  if (!d) return <Loading />
  // The screen's job is clearing these two queues; the headline says how much is waiting.
  const queue: { n: number; what: string; why: string; to: string; cta: string; primary?: boolean }[] = []
  if (d.pending_orders > 0) queue.push({ n: d.pending_orders, what: 'Pesanan menunggu konfirmasi pembayaran', why: 'Space klien aktif setelah pembayarannya Anda konfirmasi.', to: '/admin/pesanan', cta: 'Konfirmasi pembayaran', primary: true })
  if (d.open_reports > 0) queue.push({ n: d.open_reports, what: 'Laporan penyalahgunaan belum ditangani', why: 'Tinjau undangan yang dilaporkan, lalu tangguhkan atau tandai selesai.', to: '/admin/moderasi', cta: 'Tinjau laporan' })
  const waiting = d.pending_orders + d.open_reports
  return (
    <div className="space-y-10">
      <header className="enter">
        <p className="text-sm text-muted">{new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <h1 className="mt-1 text-3xl leading-[1.1] sm:text-[2.75rem]">{waiting ? `${waiting} hal menunggu Anda` : 'Semua beres hari ini'}</h1>
        {!waiting && <p className="mt-2 text-muted">Tidak ada pesanan atau laporan yang menunggu tindakan.</p>}
      </header>
      {queue.length > 0 && (
        <section aria-label="Perlu tindakan" className="stagger divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
          {queue.map((q) => (
            <div key={q.to} className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
              <p className="w-14 font-display text-5xl leading-none font-semibold text-brand tabular-nums">{q.n}</p>
              <div className="min-w-0 flex-1 basis-64">
                <p className="font-semibold">{q.what}</p>
                <p className="mt-0.5 text-sm text-muted">{q.why}</p>
              </div>
              <Link className={q.primary ? 'btn' : 'btn-ghost'} to={q.to}>{q.cta}</Link>
            </div>
          ))}
        </section>
      )}
      <section aria-labelledby="angka">
        <h2 id="angka" className="h-section mb-3">Angka keseluruhan</h2>
        {/* One ledger, hairlines drawn by gap-px over the line colour. Four across only from xl: beside the sidebar, lg is too narrow for a rupiah total. */}
        <div className="stagger grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Pendapatan" value={rp(d.revenue)} sub={`${rp(d.revenue_30d)} dalam 30 hari`} />
          <Stat label="Pesanan lunas" value={d.paid_orders} sub={`${d.pending_orders} menunggu konfirmasi`} />
          <Stat label="Space terbit" value={d.active_spaces} sub={`dari ${d.total_spaces} space`} />
          <Stat label="Klien" value={d.clients} sub={`${d.open_reports} laporan terbuka`} />
        </div>
      </section>
      <div className="grid gap-10 lg:grid-cols-[1.6fr_1fr]">
        <section aria-labelledby="jadwal">
          <h2 id="jadwal" className="h-section mb-3">Acara 14 hari ke depan</h2>
          {d.upcoming.length === 0 ? <p className="border-t border-line pt-3 text-muted">Tidak ada acara terjadwal dalam 14 hari.</p> : (
            <ol className="border-t border-line">
              {d.upcoming.map((u, i) => {
                const t = new Date(u.starts_at)
                return (
                  <li key={i} className="flex items-center gap-4 border-b border-line py-3">
                    <div className="w-12 shrink-0 text-center">
                      <p className="font-display text-2xl leading-none font-semibold tabular-nums">{t.getDate()}</p>
                      <p className="mt-0.5 text-xs text-muted">{t.toLocaleDateString('id-ID', { month: 'short' })}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{u.title}</p>
                      <p className="text-sm text-muted">{u.name} · {t.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
        <section aria-labelledby="paket">
          <h2 id="paket" className="h-section mb-3">Space berbayar per paket</h2>
          {d.by_package ? (
            <dl className="border-t border-line">
              {Object.entries(d.by_package).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-line py-2.5"><dt>{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
              ))}
            </dl>
          ) : <p className="border-t border-line pt-3 text-muted">Belum ada space berbayar.</p>}
          <p className="mt-3 text-xs text-muted">Kuota WhatsApp tampil setelah WhatsApp Cloud API dihubungkan.</p>
        </section>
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
      <AdminHead title="Klien" sub="Akun yang mendaftar, acara yang mereka buat, dan total belanjanya." />
      <input className="input max-w-sm" placeholder="Cari email atau nama" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorText error={act.error} />
      {pw && <p role="status" className="enter rounded-lg bg-teal-50 p-3 text-sm">Kata sandi sementara: <code className="font-bold">{pw}</code>. Sampaikan ke klien dan minta segera menggantinya.</p>}
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Klien</th><th>Space</th><th>Belanja</th><th>Daftar</th><th>Status</th><th /></tr></thead>
          <tbody>
            <TableState data={data} error={error} cols={6} empty={q ? `Tidak ada klien yang cocok dengan "${q}".` : 'Belum ada klien yang mendaftar.'} />
            {data?.map((u) => (
              <tr key={u.id}>
                <td><button className="text-left" onClick={() => setOpen(open === u.id ? null : u.id)}><b>{u.name}</b><br /><span className="text-xs text-muted">{u.email}</span></button>
                  {open === u.id && detail && (
                    <div className="enter mt-2 text-xs">
                      {detail.spaces.map((s) => <p key={s.id}>• {s.title} (/{s.slug}) · {s.package_code} · {STATUS[s.status]}</p>)}
                      {detail.orders.map((o) => <p key={o.id}>• {o.number} · {rp(o.total)} · {STATUS[o.status]}</p>)}
                      {detail.spaces.length === 0 && detail.orders.length === 0 && <p className="text-muted">Belum membuat acara atau pesanan.</p>}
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
      <AdminHead title="Pesanan" sub="Konfirmasi transfer manual, batalkan pesanan, atau catat pengembalian dana." />
      {/* A segmented filter: one status at a time, so it reads as a switch rather than five equal buttons. */}
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Status pesanan" className="inline-flex max-w-full overflow-x-auto rounded-md border border-line bg-white p-1">
          {['pending', 'paid', 'cancelled', 'refunded', ''].map((s) => (
            <button key={s} onClick={() => setStatus(s)} aria-pressed={status === s}
              className={`press min-h-11 rounded px-3 text-sm whitespace-nowrap sm:min-h-9 ${status === s ? 'bg-ink font-semibold text-cream' : 'text-muted hover:text-ink'}`}>
              {s ? STATUS[s] : 'Semua'}
            </button>
          ))}
        </div>
        <input className="input max-w-xs" placeholder="Nomor atau email" aria-label="Cari pesanan" value={q} onChange={(e) => setQ(e.target.value)} />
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
function JsonCrud<T extends { id: string }>({ title, intro, path, fields, summary, blank, rowAction, expanded }: {
  title: string; intro?: ReactNode; path: string; fields: (keyof T)[]; summary: (row: T) => ReactNode; blank: Partial<T>
  rowAction?: (row: T) => ReactNode
  expanded?: (row: T) => ReactNode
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
      <AdminHead title={title} actions={<button className="btn" onClick={() => open()}>Tambah</button>} />
      {intro}
      {edit && (
        <div className="card enter">
          <textarea className="input font-mono text-sm" rows={14} value={edit.json} onChange={(e) => setEdit({ ...edit, json: e.target.value })} />
          <ErrorText error={act.error} />
          <div className="mt-2 flex gap-2"><button className="btn" disabled={act.busy} onClick={save}>Simpan</button><button className="btn-ghost" onClick={() => setEdit(null)}>Batal</button></div>
        </div>
      )}
      {error ? <ErrorText error={error} /> : !data ? <Loading /> : data.length === 0 ? (
        <p className="empty text-muted">Belum ada data. Klik "Tambah" untuk membuat yang pertama.</p>
      ) : (
        // One list with hairline rows, not a stack of cards: the rows are peers in one catalogue.
        <div className="stagger divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
          {data.map((row) => {
            const more = expanded?.(row)
            return (
              <div key={row.id}>
                <div className="flex items-start justify-between gap-3 p-4 sm:px-5">
                  <div className="min-w-0 flex-1">{summary(row)}</div>
                  <div className="flex shrink-0 gap-2">
                    {rowAction?.(row)}
                    <button className="btn-ghost btn-sm" onClick={() => open(row)}>Ubah</button>
                  </div>
                </div>
                {more && <div className="bg-cream p-4 sm:px-5">{more}</div>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

type PkgRow = { id: string; code: string; name: string; price: number; active_days: number; guest_limit: number | null; wa_quota: number; gallery_limit: number | null; features: Record<string, unknown>; status: string; sort: number; version: number }

function Packages() {
  return (
    <>
      <JsonCrud<PkgRow> title="Paket" path="packages" blank={{ status: 'draft', features: {}, wa_quota: 0, active_days: 365 }}
        intro={<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Perubahan paket menaikkan versi dan tidak mengubah pesanan atau space yang sudah dibeli. Fitur: coadmin, gift, pin, checkin, reminder, premium, tables; watermark: full/small/none.</p>}
        fields={['code', 'name', 'price', 'active_days', 'guest_limit', 'wa_quota', 'gallery_limit', 'features', 'status', 'sort']}
        summary={(p) => <><b>{p.name}</b> <Badge tone={p.status === 'active' ? 'green' : 'stone'}>{p.status}</Badge><p className="text-sm text-muted">{p.code} · {rp(p.price)} · {p.active_days} hari · v{p.version}</p></>} />
    </>
  )
}

type TplRow = { id: string; name: string; event_types: string[]; tier: string; theme: Record<string, string>; status: string }

function Templates() {
  const [assetId, setAssetId] = useState<string | null>(null)
  return (
    <>
      <JsonCrud<TplRow> title="Template" path="templates" blank={{ status: 'draft', tier: 'standard', event_types: ['pernikahan'], theme: { primary: '#C2410C', bg: '#FFF8F1', text: '#3B2A1A', font: 'Lora' } }}
        intro={<p className="rounded-lg bg-sand p-3 text-sm">Template draft tidak tampil ke klien. Tema: primary, bg, text (#RRGGBB) dan font (nama Google Font). Jenis acara: {Object.keys(EVENT_TYPES).join(', ')}.</p>}
        fields={['name', 'event_types', 'tier', 'theme', 'status']}
        summary={(t) => (
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-lg" style={{ background: t.theme.bg, color: t.theme.primary, fontFamily: t.theme.font }}>Aa</span>
            <div><b>{t.name}</b> <Badge tone={t.status === 'published' ? 'green' : 'stone'}>{t.status}</Badge> {t.tier === 'premium' && <Badge tone="brand">premium</Badge>}
              <p className="text-sm text-muted">{t.event_types.map((e) => EVENT_TYPES[e]).join(', ')} · <a className="text-brand" href={`/demo/${t.id}`} target="_blank" rel="noopener">pratinjau</a></p></div>
          </div>
        )}
        rowAction={(t) => (
          <button type="button" className="btn-ghost btn-sm" aria-expanded={assetId === t.id} onClick={() => setAssetId(assetId === t.id ? null : t.id)}>Aset</button>
        )}
        expanded={(t) => (assetId === t.id ? <TemplateAssetsPanel template={t} onClose={() => setAssetId(null)} /> : null)} />
    </>
  )
}

type TemplateAssetData = { html: string; css: string; js: string; updated_at: string | null }

const MAX_ASSET_BYTES = 128 * 1024

const assetKB = (n: number) => `${(n / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} KB`
const assetEncoder = new TextEncoder()

// "12,4 KB / 128 KB", plus the limit warning, so the counter alone is enough to act on.
function assetHint(n: number) {
  return `${assetKB(n)} / 128 KB${n > MAX_ASSET_BYTES ? ' · melebihi batas' : ''}`
}

// Example asset shipped with the editor: cover + countdown, scroll reveal, RSVP and wishes forms.
// It matches the runtime helpers the server injects (shown, idDate, idTime, calURL, pre, seq).
const STARTER_HTML = `<section class="t-cover" id="cover">
  <div class="t-cover-in">
    <p class="t-kicker">Undangan</p>
    <h1 class="t-title">{{.Title}}</h1>
    {{if not .FirstStart.IsZero}}<p class="t-date">{{idDate .FirstStart}}</p>
    <div class="t-cd" id="cd" aria-label="Hitung mundur"><div><b id="cd-d">-</b>hari</div><div><b id="cd-h">-</b>jam</div><div><b id="cd-m">-</b>menit</div></div>{{end}}
    {{if .Guest}}<p class="t-guest">Kepada Yth.<br><strong>{{.Guest.Name}}</strong></p>{{end}}
    <button class="t-btn" id="open" type="button">Buka Undangan</button>
  </div>
</section>
<main class="t-main">
  {{if shown .Shown "opening"}}{{if .C.Opening}}<section class="t-sec reveal"><p class="pre">{{.C.Opening}}</p></section>{{end}}{{end}}
  {{if shown .Shown "hosts"}}<section class="t-sec reveal">{{with .C.Hosts}}{{if index . "name1"}}<h2>{{index . "name1"}}</h2><p class="t-muted pre">{{index . "parents1"}}</p><p class="t-amp">&amp;</p><h2>{{index . "name2"}}</h2><p class="t-muted pre">{{index . "parents2"}}</p>{{else}}<h2>{{index . "name"}}</h2><p class="t-muted pre">{{index . "detail"}}</p>{{end}}{{end}}</section>{{end}}
  {{if shown .Shown "sessions"}}{{if .Sessions}}<section class="t-sec reveal"><h2>Waktu &amp; Tempat</h2>{{range .Sessions}}<article class="t-card"><h3>{{.Name}}</h3><p>{{idDate .StartsAt}} · {{idTime .StartsAt}}–{{idTime .EndsAt}}</p><p><strong>{{.Venue}}</strong><br><span class="pre">{{.Address}}</span></p><p>{{if .MapURL}}<a class="t-link" href="{{.MapURL}}" target="_blank" rel="noopener">Buka peta</a>{{end}} <a class="t-link" href="{{calURL $.Title .}}" target="_blank" rel="noopener">Simpan ke kalender</a></p></article>{{end}}</section>{{end}}{{end}}
  {{if shown .Shown "rsvp"}}<section class="t-sec reveal" id="rsvp"><h2>Konfirmasi Kehadiran</h2>
    {{if .Guest}}{{if eq .Guest.RSVP "yes"}}<div class="t-card"><p>Terima kasih, Anda akan hadir bersama <strong>{{.Guest.RSVPPax}} orang</strong>.</p></div>{{else if eq .Guest.RSVP "no"}}<p class="t-muted">Terima kasih atas konfirmasinya. Anda tercatat tidak hadir.</p>{{end}}{{end}}
    {{if .RSVPOpen}}<form class="t-card" id="rsvp-form">
      {{if not .Guest}}<label>Nama<input name="name" required maxlength="120" autocomplete="name"></label><label>Nomor WhatsApp<input name="phone" required inputmode="tel" maxlength="20" autocomplete="tel"></label><input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">{{end}}
      <div class="t-choice" role="radiogroup"><label><input type="radio" name="att" value="yes" checked> Hadir</label><label><input type="radio" name="att" value="virtual"> Hadir virtual</label><label><input type="radio" name="att" value="no"> Tidak hadir</label></div>
      <div id="att-fields"><label>Jumlah orang<select name="pax">{{range seq (or (and .Guest .Guest.PaxLimit) (or .C.PublicPaxLimit 1))}}<option value="{{.}}">{{.}} orang</option>{{end}}</select></label></div>
      <button class="t-btn" type="submit">Kirim konfirmasi</button><p class="msg" role="status"></p>
    </form>{{end}}</section>{{end}}
  {{if shown .Shown "wishes"}}<section class="t-sec reveal"><h2>Ucapan &amp; Doa</h2>
    {{if or .RSVPOpen (eq .Status "finished")}}{{if not .Demo}}<form class="t-card" id="wish-form">{{if not (and .Guest .Guest.Token)}}<label>Nama<input name="name" required maxlength="80"></label><input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">{{end}}<label>Ucapan<textarea name="message" required minlength="2" maxlength="500" rows="3"></textarea></label><button class="t-btn" type="submit">Kirim ucapan</button><p class="msg" role="status"></p></form>{{end}}{{end}}
    <div class="t-wishes">{{range .Wishes}}<div class="t-wish"><strong>{{.Name}}</strong><p class="pre">{{.Message}}</p></div>{{else}}<p class="t-muted">Jadilah yang pertama memberi ucapan.</p>{{end}}</div></section>{{end}}
  {{if shown .Shown "closing"}}{{if .C.Closing}}<section class="t-sec reveal"><p class="pre">{{.C.Closing}}</p><h2>{{.Title}}</h2></section>{{end}}{{end}}
</main>`

const STARTER_CSS = `body{margin:0;background:var(--bg);color:var(--t);font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
.t-cover{min-height:100svh;display:grid;place-items:center;text-align:center;padding:24px;position:relative;overflow:hidden;background:radial-gradient(120% 90% at 50% 0,color-mix(in srgb,var(--a) 22%,transparent),transparent 60%),var(--bg)}
.t-cover-in{display:grid;gap:12px;justify-items:center;animation:t-rise .9s cubic-bezier(.2,.8,.2,1) both}
.t-kicker{margin:0;font-size:.7rem;letter-spacing:.35em;text-transform:uppercase;color:var(--p)}
.t-title{margin:0;font-family:var(--f);font-size:clamp(2.6rem,10vw,4.6rem);line-height:1.02;color:var(--t)}
.t-date,.t-guest{margin:0;font-size:.95rem;color:var(--t);opacity:.8}
.t-cd{display:flex;gap:8px;margin:4px 0}
.t-cd div{min-width:58px;padding:8px 6px;border-radius:12px;background:var(--p);color:var(--on);font-size:.7rem}
.t-cd b{display:block;font:600 1.25rem/1.2 system-ui}
.t-btn{display:inline-block;min-height:44px;padding:12px 22px;border:0;border-radius:999px;background:var(--p);color:var(--on);font:600 1rem system-ui;cursor:pointer;transition:transform .18s ease,box-shadow .18s ease}
.t-btn:hover{transform:translateY(-2px)}
.t-btn:focus-visible{outline:3px solid color-mix(in srgb,var(--a) 70%,transparent);outline-offset:3px}
.t-main{max-width:640px;margin:0 auto;padding:0 16px 96px}
.t-sec{padding:44px 0;text-align:center;border-bottom:1px solid color-mix(in srgb,var(--t) 12%,transparent)}
.t-sec h2{margin:0 0 16px;font-family:var(--f);font-size:2rem;font-weight:400;color:var(--p)}
.t-sec h3{margin:0 0 6px;font-family:var(--f);font-size:1.25rem;font-weight:400}
.t-muted{color:var(--t);opacity:.7;font-size:.95rem}
.t-amp{font-family:var(--f);font-size:2rem;margin:8px 0}
.t-card{margin:12px 0;padding:18px;text-align:left;border:1px solid color-mix(in srgb,var(--t) 16%,transparent);border-radius:18px;background:color-mix(in srgb,var(--bg) 88%,var(--t) 4%)}
.t-card p{margin:0 0 6px}
.t-link{color:var(--p);font-weight:600}
.t-card label{margin:8px 0;font-size:.9rem;font-weight:600;text-align:left}
.t-card input,.t-card select,.t-card textarea{display:block;width:100%;padding:10px 12px;border:1px solid color-mix(in srgb,var(--t) 30%,transparent);border-radius:10px;background:var(--bg);color:var(--t);font:inherit}
.t-choice{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
.t-choice label{display:flex;align-items:center;gap:6px;margin:0;padding:10px;border:1px solid color-mix(in srgb,var(--t) 30%,transparent);border-radius:10px;font-weight:400}
.t-choice input{width:auto;margin:0}
.t-wishes{display:grid;gap:8px;text-align:left}
.t-wish{padding:10px 0;border-bottom:1px dashed color-mix(in srgb,var(--t) 20%,transparent)}
.t-wish p{margin:4px 0 0}
.msg{min-height:1.4em;font-weight:600}
.reveal{opacity:0;transform:translateY(22px);transition:opacity .65s ease,transform .65s ease}
.reveal.is-in{opacity:1;transform:none}
@keyframes t-rise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.t-cover-in{animation:none}.reveal{opacity:1;transform:none;transition:none}}`

const STARTER_JS = `(function () {
  var items = document.querySelectorAll('.reveal')
  if (!items.length) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    items.forEach(function (el) { el.classList.add('is-in') })
    return
  }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return
      entry.target.classList.add('is-in')
      io.unobserve(entry.target)
    })
  }, { threshold: 0.15 })
  items.forEach(function (el) { io.observe(el) })
})()`

/** Loads a template's custom assets, then hands them to the editor as its starting values. */
function TemplateAssetsPanel({ template, onClose }: { template: TplRow; onClose: () => void }) {
  const { data, error } = useQuery({
    queryKey: ['admin', 'templates', template.id, 'assets'],
    queryFn: () => api<TemplateAssetData>(`/v1/admin/templates/${template.id}/assets`),
  })
  if (!data) {
    return (
      <div className="card enter">
        {error ? <ErrorText error={error} /> : <Loading />}
        <button type="button" className="btn-ghost btn-sm" onClick={onClose}>Tutup</button>
      </div>
    )
  }
  return <TemplateAssetsEditor template={template} loaded={data} onClose={onClose} />
}

function TemplateAssetsEditor({ template, loaded, onClose }: { template: TplRow; loaded: TemplateAssetData; onClose: () => void }) {
  const qc = useQueryClient()
  const act = useAction()
  const [html, setHtml] = useState(loaded.html)
  const [css, setCss] = useState(loaded.css)
  const [js, setJs] = useState(loaded.js)
  const [saved, setSaved] = useState(false)
  const sizes = {
    html: assetEncoder.encode(html).length,
    css: assetEncoder.encode(css).length,
    js: assetEncoder.encode(js).length,
  }
  const oversized = [
    ...(sizes.html > MAX_ASSET_BYTES ? ['HTML'] : []),
    ...(sizes.css > MAX_ASSET_BYTES ? ['CSS'] : []),
    ...(sizes.js > MAX_ASSET_BYTES ? ['JS'] : []),
  ]
  const save = (payload: { html: string; css: string; js: string }) => {
    setSaved(false)
    return act.run(async () => {
      await api(`/v1/admin/templates/${template.id}/assets`, { method: 'PUT', body: payload })
      setSaved(true)
      qc.invalidateQueries({ queryKey: ['admin', 'templates', template.id, 'assets'] })
    })
  }
  const submit = () => { save({ html, css, js }) }
  const loadStarter = () => {
    if ((html || css || js) && !window.confirm('Ganti isi HTML, CSS, dan JS dengan contoh animasi? Perubahan yang belum disimpan akan hilang.')) return
    setHtml(STARTER_HTML); setCss(STARTER_CSS); setJs(STARTER_JS); setSaved(false)
  }
  const clear = () => {
    if (!window.confirm('Kosongkan HTML, CSS, dan JS template ini? Undangan kembali ke tampilan tema bawaan.')) return
    setHtml(''); setCss(''); setJs('')
    save({ html: '', css: '', js: '' })
  }
  return (
    <div className="card enter space-y-4">
      <div>
        <h2 className="h-section">Aset template — {template.name}</h2>
        <p className="mt-1 max-w-prose text-sm text-muted">
          HTML diisi isi <code>&lt;body&gt;</code> saja, tanpa <code>&lt;html&gt;</code>, <code>&lt;head&gt;</code>, atau <code>&lt;!doctype&gt;</code>. CSS dan JS diterapkan otomatis ke halaman undangan. Kosongkan HTML untuk kembali ke tampilan tema bawaan. Batas 128 KB per file.
        </p>
        <p className="mt-1 text-xs text-muted">{loaded.updated_at ? `Terakhir disimpan ${fmtDateTime(loaded.updated_at)}` : 'Belum pernah disimpan.'}</p>
      </div>
      <Field label="HTML" hint={assetHint(sizes.html)}>
        <textarea className="input font-mono text-sm leading-relaxed" rows={14} spellCheck={false} value={html} onChange={(e) => { setHtml(e.target.value); setSaved(false) }} />
      </Field>
      <Field label="CSS" hint={assetHint(sizes.css)}>
        <textarea className="input font-mono text-sm leading-relaxed" rows={10} spellCheck={false} value={css} onChange={(e) => { setCss(e.target.value); setSaved(false) }} />
      </Field>
      <Field label="JS" hint={assetHint(sizes.js)}>
        <textarea className="input font-mono text-sm leading-relaxed" rows={10} spellCheck={false} value={js} onChange={(e) => { setJs(e.target.value); setSaved(false) }} />
      </Field>
      <ErrorText error={act.error} />
      {oversized.length > 0 && <p className="text-sm font-semibold text-red-700">{oversized.join(' dan ')} melebihi batas 128 KB. Perkecil isinya sebelum menyimpan.</p>}
      {saved && <p role="status" className="text-sm font-semibold text-accent">Aset tersimpan</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={act.busy || oversized.length > 0} onClick={submit}>Simpan</button>
        <button type="button" className="btn-ghost" disabled={act.busy} onClick={onClose}>Batal</button>
        <button type="button" className="btn-ghost" disabled={act.busy} onClick={loadStarter}>Muat contoh animasi</button>
        <button type="button" className="btn-ghost text-red-700" disabled={act.busy} onClick={clear}>Kosongkan aset</button>
      </div>
    </div>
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
        <h2 className="h-section mb-3 text-xl">Halaman legal</h2>
        <ErrorText error={act.error} />
        {saved && <p role="status" className="enter mb-2 text-sm font-semibold text-accent">{saved}</p>}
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
      <AdminHead title="Moderasi" sub="Laporan penyalahgunaan dari tamu, dan semua space untuk ditangguhkan atau dipulihkan." />
      <ErrorText error={act.error} />
      <div className="card p-0">
        <h2 className="h-section border-b border-line p-4">Laporan penyalahgunaan</h2>
        {reports?.map((r) => (
          <div key={r.id} className={`flex flex-wrap items-start justify-between gap-2 border-b border-line/60 p-4 ${r.resolved_at ? 'opacity-50' : ''}`}>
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
      <AdminHead title="Log audit" sub="Log hanya bisa ditambah; database menolak perubahan dan penghapusan." />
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
                <td className="max-w-xs truncate font-mono text-xs" title={JSON.stringify(l.meta)}>{l.meta && Object.keys(l.meta).length ? JSON.stringify(l.meta) : <span className="font-sans text-muted">-</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Link to="/admin" className="text-sm text-brand">← Dashboard</Link>
    </div>
  )
}
