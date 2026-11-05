import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Link, NavLink, useParams, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, fmtDateTime, rp, uploadFile, uploadImage, EVENT_TYPES, STATUS, type Pkg, type Template } from '../api'
import { Badge, CopyButton, ErrorText, Field, Loading, PageHead, statusTone, useAction } from '../ui'
import { AppLayout } from './client'

type Section = { key: string; visible: boolean }
type Content = {
  hosts: Record<string, string>
  opening: string
  closing: string
  cover?: string
  gallery: string[]
  music?: string
  story: { Title: string; Text: string }[]
  sections: Section[]
  colors?: { Primary?: string }
  font?: string
  wa_message: string
  public_pax_limit: number
}
type Space = {
  id: string; slug: string; slug_changed: boolean; event_type: string; title: string; status: string; paid: boolean
  active_until: string; template_id: string | null; content: Content; package: Pkg; has_pin: boolean; lock_device: boolean
  checkin_key: string; has_checkin_pin: boolean; suspended_reason: string | null; role: 'owner' | 'coadmin'; has_sent: boolean
}
type Session = { id: string; code: string; name: string; starts_at: string; ends_at: string; venue: string; address: string; map_url: string; capacity: number | null; sort: number }
type Guest = {
  id: string; name: string; phone: string; grp: string; category: string; vip: boolean; pax_limit: number; session_ids: string[]
  table_name: string; token: string; source: string; sent_at: string | null; opened_at: string | null; rsvp_status: string
  rsvp_pax: number; rsvp_virtual: boolean; checked_in: boolean
}

const SECTION_LABEL: Record<string, string> = {
  opening: 'Pembuka', hosts: 'Tuan rumah', sessions: 'Waktu & tempat', story: 'Cerita', gallery: 'Galeri',
  rsvp: 'RSVP', gift: 'Amplop digital', wishes: 'Ucapan', closing: 'Penutup',
}

function useSpace(id: string) {
  return useQuery({ queryKey: ['space', id], queryFn: () => api<Space>(`/v1/spaces/${id}`) })
}
function useSessions(id: string) {
  return useQuery({ queryKey: ['sessions', id], queryFn: () => api<Session[]>(`/v1/spaces/${id}/sessions`) })
}

const TABS: [string, string, boolean?][] = [
  ['', 'Ringkasan'], ['editor', 'Editor'], ['sesi', 'Sesi'], ['tamu', 'Tamu'], ['kirim', 'Kirim'],
  ['ucapan', 'Ucapan'], ['hadiah', 'Hadiah'], ['checkin', 'Check-in'], ['pengaturan', 'Pengaturan'],
]

export function SpacePage() {
  const { id = '', tab = '' } = useParams()
  const { data: s, error } = useSpace(id)
  if (error) return <AppLayout><ErrorText error={error} /></AppLayout>
  if (!s) return <AppLayout><Loading /></AppLayout>
  // Real tabs: the active one takes the page colour and opens into the content below the band.
  const link = ({ isActive }: { isActive: boolean }) =>
    `inline-flex min-h-11 items-center whitespace-nowrap rounded-t-md border border-b-0 px-3 text-sm font-medium transition-colors ${isActive ? 'border-line bg-cream text-ink' : 'border-transparent text-muted hover:text-ink'}`
  const head = (
    <PageHead
      kicker={<><Link to="/app" className="underline-offset-4 hover:text-ink hover:underline">Acara saya</Link> / Undangan {EVENT_TYPES[s.event_type]?.toLowerCase()}</>}
      title={s.title}
      sub={<>Paket {s.package.name} · aktif sampai {new Date(s.active_until).toLocaleDateString('id-ID')} · /u/{s.slug}</>}
      actions={<>
        <Badge tone={statusTone(s.status)}>{STATUS[s.status]}</Badge>
        <a className="btn-ghost btn-sm" href={`/u/${s.slug}?preview=1`} target="_blank" rel="noopener">Pratinjau</a>
      </>}
      tabs={TABS.map(([path, label]) => (
        <NavLink key={path} to={`/app/s/${id}${path ? '/' + path : ''}`} end className={link}>{label}</NavLink>
      ))}
    />
  )
  return (
    <AppLayout head={head}>
      {s.status === 'suspended' && <p className="mb-6 rounded-lg bg-red-50 p-3 text-sm text-red-800">Ditangguhkan admin: {s.suspended_reason}</p>}
      {/* Tabs are switched often: keyed so each one fades in, opacity only and short. */}
      <div key={tab} className="enter-fade">
        {tab === '' && <Overview s={s} />}
        {tab === 'editor' && <Editor s={s} />}
        {tab === 'sesi' && <Sessions s={s} />}
        {tab === 'tamu' && <Guests s={s} />}
        {tab === 'kirim' && <Send s={s} />}
        {tab === 'ucapan' && <Wishes s={s} />}
        {tab === 'hadiah' && <Gifts s={s} />}
        {tab === 'checkin' && <CheckinSettings s={s} />}
        {tab === 'pengaturan' && <Settings s={s} />}
      </div>
    </AppLayout>
  )
}

// ---- overview ----

type Report = {
  funnel: { guests: number; sent: number; opened: number; rsvp_yes: number; rsvp_no: number; pax_yes: number; attended: number; attended_pax: number }
  sessions: { id: string; name: string; starts_at: string; capacity: number | null; invited: number; rsvp_yes: number; pax_yes: number }[]
  wishes: number
  gifts: { count: number; amount: number }
}

function Overview({ s }: { s: Space }) {
  const qc = useQueryClient()
  const { data: r, error: rErr } = useQuery({ queryKey: ['report', s.id], queryFn: () => api<Report>(`/v1/spaces/${s.id}/report`), refetchInterval: 15000 })
  const act = useAction()
  const toggle = (path: string) =>
    act.run(() => api(`/v1/spaces/${s.id}/${path}`, { method: 'POST' })).then((ok) => { if (ok) qc.invalidateQueries({ queryKey: ['space', s.id] }) })
  const f = r?.funnel
  const pct = (n: number) => (f && f.guests ? Math.round((n / f.guests) * 100) : 0)
  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        {s.status === 'draft' && !s.paid && (
          <>
            <p>Undangan masih <b>draf coba gratis</b>. Pilih paket untuk menerbitkannya.</p>
            {s.role === 'owner' && <Link className="btn" to={`/app/s/${s.id}/pengaturan#paket`}>Pilih paket</Link>}
          </>
        )}
        {s.status === 'draft' && s.paid && (
          <>
            <p>Paket aktif. Terbitkan agar tamu bisa membuka undangan.</p>
            <button className="btn" disabled={act.busy} onClick={() => toggle('publish')}>Terbitkan</button>
          </>
        )}
        {s.status === 'published' && (
          <>
            <p>Undangan <b>terbit</b> di <a className="text-brand" href={`/u/${s.slug}`} target="_blank" rel="noopener">/u/{s.slug}</a></p>
            <button className="btn-ghost" disabled={act.busy} onClick={() => toggle('unpublish')}>Kembalikan ke draf</button>
          </>
        )}
        {s.status === 'finished' && <p>Acara selesai. RSVP ditutup; ucapan dan laporan tetap tersedia.</p>}
        <ErrorText error={act.error} />
      </div>
      {rErr ? <ErrorText error={rErr} /> : !f ? <Loading /> : f.guests === 0 ? (
        <div className="card text-center">
          <h2 className="h-section">Belum ada tamu</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">Angka terkirim, dibuka, RSVP, dan hadir muncul di sini setelah Anda menambahkan tamu dan mengirim undangan.</p>
          <Link className="btn mt-4" to={`/app/s/${s.id}/tamu`}>Tambah tamu</Link>
        </div>
      ) : (
        <>
          {/* One row per funnel stage, in the order a guest moves through it; the last stage is the goal. */}
          <ol className="card stagger grid gap-x-6 gap-y-6 p-6 sm:grid-cols-2 lg:grid-cols-4">
            {([
              ['Terkirim', f.sent, f.guests - f.sent ? `${f.guests - f.sent} tamu belum dikirimi` : 'Semua tamu sudah dikirimi', f.guests - f.sent ? 'kirim' : null],
              ['Dibuka', f.opened, `${Math.max(0, f.sent - f.opened)} belum membuka`, null],
              ['RSVP', f.rsvp_yes + f.rsvp_no, `${f.pax_yes} orang hadir · ${f.rsvp_no} tidak · ${f.guests - f.rsvp_yes - f.rsvp_no} belum menjawab`, null],
              ['Hadir', f.attended, `${f.attended_pax} orang tercatat di pintu masuk`, null],
            ] as const).map(([label, n, note, tab], i, all) => {
              const last = i === all.length - 1
              return (
                <li key={label} className={`border-t-2 pt-3 ${last ? 'border-brand' : 'border-line'}`}>
                  <h2 className={`text-sm font-semibold ${last ? 'text-brand' : ''}`}>{label}</h2>
                  <p className="mt-1 font-display text-4xl font-semibold tabular-nums">
                    {n}<span className="ml-1 font-sans text-sm font-normal text-muted">dari {f.guests} tamu</span>
                  </p>
                  {/* Grows from zero on first paint, then glides to the new value when the report refetches. */}
                  <div className="mt-2 h-1.5 overflow-hidden bg-sand" aria-hidden="true">
                    <div className={`bar h-1.5 ${last ? 'bg-brand' : 'bg-ink/70'}`} style={{ '--fill': pct(n) / 100 } as CSSProperties} />
                  </div>
                  <p className="mt-2 text-sm text-muted">{note}</p>
                  {tab && <Link className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark underline underline-offset-4" to={`/app/s/${s.id}/${tab}`}>Kirim sekarang</Link>}
                </li>
              )
            })}
          </ol>
          <dl className="grid gap-x-8 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 border-t border-line">
              <dt className="text-muted">Ucapan masuk</dt>
              <dd><Link className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline" to={`/app/s/${s.id}/ucapan`}>{r.wishes}</Link></dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-line">
              <dt className="text-muted">Konfirmasi hadiah</dt>
              <dd><Link className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline" to={`/app/s/${s.id}/hadiah`}>{r.gifts.count}{r.gifts.amount ? ` · ${rp(r.gifts.amount)}` : ''}</Link></dd>
            </div>
          </dl>
          {r.sessions.length > 0 && (
            <div className="card overflow-x-auto p-0">
              <table className="table">
                <thead><tr><th>Sesi</th><th>Waktu</th><th>Diundang</th><th>RSVP hadir</th><th>Orang</th><th>Kuota</th></tr></thead>
                <tbody>
                  {r.sessions.map((x) => (
                    <tr key={x.id}><td>{x.name}</td><td>{fmtDateTime(x.starts_at)}</td><td>{x.invited}</td><td>{x.rsvp_yes}</td><td>{x.pax_yes}</td><td>{x.capacity ?? '-'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---- editor ----

function Editor({ s }: { s: Space }) {
  const qc = useQueryClient()
  const [c, setC] = useState<Content>(s.content)
  const [tpl, setTpl] = useState(s.template_id ?? '')
  const [state, setState] = useState<'saved' | 'dirty' | 'saving'>('saved')
  const [error, setError] = useState<unknown>(null)
  const [previewKey, setPreviewKey] = useState(0)
  const [uploading, setUploading] = useState(false)
  const { data: templates } = useQuery({ queryKey: ['templates', s.event_type], queryFn: () => api<Template[]>('/v1/public/templates?event_type=' + s.event_type) })
  const first = useRef(true)

  // Autosave, then reload the live preview (TPL-02).
  useEffect(() => {
    if (first.current) { first.current = false; return }
    setState('dirty')
    const id = setTimeout(async () => {
      setState('saving')
      try {
        await api(`/v1/spaces/${s.id}/content`, { method: 'PUT', body: { content: c, template_id: tpl } })
        setError(null)
        setState('saved')
        setPreviewKey((k) => k + 1)
        qc.invalidateQueries({ queryKey: ['space', s.id] })
      } catch (e) {
        setError(e)
        setState('dirty')
      }
    }, 800)
    return () => clearTimeout(id)
  }, [c, tpl])

  const set = <K extends keyof Content>(k: K, v: Content[K]) => setC({ ...c, [k]: v })
  const move = (i: number, d: number) => {
    const list = [...c.sections]
    const j = i + d
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    set('sections', list)
  }
  const upload = async (files: FileList | null, apply: (urls: string[]) => void) => {
    if (!files?.length) return
    setUploading(true)
    try {
      const urls: string[] = []
      for (const f of Array.from(files)) urls.push(await uploadImage(s.id, f))
      apply(urls)
    } catch (e) {
      setError(e)
    } finally {
      setUploading(false)
    }
  }
  const limit = s.package.gallery_limit
  const hostKeys = s.event_type === 'pernikahan' ? ['name1', 'parents1', 'name2', 'parents2'] : ['name', 'detail']
  const hostLabel: Record<string, string> = { name1: 'Nama 1', parents1: 'Keterangan 1', name2: 'Nama 2', parents2: 'Keterangan 2', name: 'Nama', detail: 'Keterangan' }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px] [&>*]:min-w-0">
      <div className="space-y-4">
        <p className="text-sm text-muted" role="status">
          {state === 'saved' ? 'Semua perubahan tersimpan' : state === 'saving' ? 'Menyimpan…' : 'Perubahan belum tersimpan'}
          {uploading && ' · mengunggah…'}
        </p>
        <ErrorText error={error} />
        <div className="card">
          <h2 className="h-section mb-3">Template dan tampilan</h2>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {templates?.map((t) => (
              <button key={t.id} type="button" onClick={() => setTpl(t.id)}
                aria-pressed={tpl === t.id}
                className={`press rounded-lg border-2 p-3 text-left ${tpl === t.id ? 'border-brand' : 'border-transparent'}`}
                style={{ background: t.theme.bg, color: t.theme.text }}>
                <span style={{ color: t.theme.primary, fontFamily: t.theme.font }}>{t.name}</span>
                {t.tier === 'premium' && <span className="block text-xs">Premium</span>}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Warna utama (opsional)">
              <input type="color" className="h-11 w-full rounded-lg" value={c.colors?.Primary || '#C2410C'} onChange={(e) => set('colors', { Primary: e.target.value.toUpperCase() })} />
            </Field>
            <Field label="Font judul">
              <select className="input" value={c.font ?? ''} onChange={(e) => set('font', e.target.value)}>
                <option value="">Ikuti template</option>
                {['Cormorant Garamond', 'Playfair Display', 'Lora', 'Cinzel', 'Montserrat', 'Fredoka', 'Great Vibes'].map((f) => <option key={f}>{f}</option>)}
              </select>
            </Field>
          </div>
        </div>
        <div className="card">
          <h2 className="h-section mb-3">Teks</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {hostKeys.map((k) => (
              <Field key={k} label={hostLabel[k]}>
                <input className="input" value={c.hosts?.[k] ?? ''} maxLength={200} onChange={(e) => set('hosts', { ...c.hosts, [k]: e.target.value })} />
              </Field>
            ))}
          </div>
          <Field label="Kalimat pembuka"><textarea className="input" rows={3} maxLength={1000} value={c.opening} onChange={(e) => set('opening', e.target.value)} /></Field>
          <Field label="Kalimat penutup"><textarea className="input" rows={2} maxLength={1000} value={c.closing} onChange={(e) => set('closing', e.target.value)} /></Field>
        </div>
        <div className="card">
          <h2 className="h-section mb-3">Foto dan musik</h2>
          <Field label="Foto sampul">
            {c.cover && <img src={c.cover} alt="" className="mb-2 h-32 rounded-lg object-cover" />}
            <input type="file" accept="image/*" onChange={(e) => upload(e.target.files, ([u]) => set('cover', u))} />
          </Field>
          <Field label={`Galeri (${c.gallery?.length ?? 0}${limit != null ? ' / ' + limit : ''})`}>
            <div className="mb-2 grid grid-cols-4 gap-2">
              {c.gallery?.map((g, i) => (
                <div key={g} className="relative">
                  <img src={g} alt="" className="aspect-square w-full rounded-lg object-cover" />
                  <button type="button" aria-label="Hapus foto" className="absolute top-1 right-1 rounded-full bg-white/90 px-2 text-sm"
                    onClick={() => set('gallery', c.gallery.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
            </div>
            <input type="file" accept="image/*" multiple disabled={limit != null && (c.gallery?.length ?? 0) >= limit}
              onChange={(e) => upload(e.target.files, (urls) => {
                const next = [...(c.gallery ?? []), ...urls]
                if (limit != null && next.length > limit) setError(new Error(`Paket ${s.package.name} maksimal ${limit} foto galeri`))
                set('gallery', limit != null ? next.slice(0, limit) : next)
              })} />
          </Field>
          <Field label="Musik latar (MP3, maks 8 MB)">
            {c.music && <audio controls src={c.music} className="mb-2 w-full" />}
            <div className="flex gap-2">
              <input type="file" accept="audio/mpeg,.mp3" onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                setUploading(true)
                try { set('music', await uploadFile(s.id, f, 'music')) } catch (err) { setError(err) } finally { setUploading(false) }
              }} />
              {c.music && <button type="button" className="btn-ghost btn-sm" onClick={() => set('music', '')}>Hapus</button>}
            </div>
          </Field>
        </div>
        <div className="card">
          <h2 className="h-section mb-3">Cerita</h2>
          {c.story?.map((st, i) => (
            <div key={i} className="mb-3 rounded-lg border border-line p-3">
              <input className="input mb-2" placeholder="Judul" value={st.Title} onChange={(e) => set('story', c.story.map((x, j) => (j === i ? { ...x, Title: e.target.value } : x)))} />
              <textarea className="input" rows={2} placeholder="Isi cerita" value={st.Text} onChange={(e) => set('story', c.story.map((x, j) => (j === i ? { ...x, Text: e.target.value } : x)))} />
              <button type="button" className="mt-1 text-sm text-red-700" onClick={() => set('story', c.story.filter((_, j) => j !== i))}>Hapus</button>
            </div>
          ))}
          <button type="button" className="btn-ghost btn-sm" onClick={() => set('story', [...(c.story ?? []), { Title: '', Text: '' }])}>+ Tambah cerita</button>
        </div>
        <div className="card">
          <h2 className="h-section mb-3">Urutan bagian</h2>
          {c.sections.map((sec, i) => (
            <div key={sec.key} className="flex items-center gap-2 border-b border-line/60 py-2">
              <label className="flex flex-1 items-center gap-2">
                <input type="checkbox" checked={sec.visible} onChange={(e) => set('sections', c.sections.map((x, j) => (j === i ? { ...x, visible: e.target.checked } : x)))} />
                {SECTION_LABEL[sec.key] ?? sec.key}
              </label>
              <button type="button" className="btn-ghost btn-sm" aria-label="Naik" onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="btn-ghost btn-sm" aria-label="Turun" onClick={() => move(i, 1)}>↓</button>
            </div>
          ))}
        </div>
      </div>
      <div className="lg:sticky lg:top-4 lg:self-start">
        <div className="mx-auto w-[360px] max-w-full overflow-hidden rounded-[2rem] border-8 border-ink bg-white shadow-xl">
          <iframe key={previewKey} title="Pratinjau undangan" src={`/u/${s.slug}?preview=1`} className="h-[640px] w-full" />
        </div>
      </div>
    </div>
  )
}

// ---- sessions ----

const toLocal = (iso: string) => {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function Sessions({ s }: { s: Space }) {
  const qc = useQueryClient()
  const { data } = useSessions(s.id)
  const [edit, setEdit] = useState<Partial<Session> | null>(null)
  const act = useAction()
  const [params] = useSearchParams()
  useEffect(() => { if (params.get('baru') && data?.length === 0) setEdit({}) }, [data])
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const body = {
      name: f.get('name'), venue: f.get('venue'), address: f.get('address'), map_url: f.get('map_url') || '',
      starts_at: new Date(String(f.get('starts_at'))).toISOString(), ends_at: new Date(String(f.get('ends_at'))).toISOString(),
      capacity: f.get('capacity') ? Number(f.get('capacity')) : null, sort: Number(f.get('sort') || 0),
    }
    act.run(() => api(`/v1/spaces/${s.id}/sessions${edit?.id ? '/' + edit.id : ''}`, { method: edit?.id ? 'PUT' : 'POST', body })).then((ok) => {
      if (ok) { setEdit(null); qc.invalidateQueries({ queryKey: ['sessions', s.id] }) }
    })
  }
  const del = (id: string) => confirm('Hapus sesi ini?') &&
    act.run(() => api(`/v1/spaces/${s.id}/sessions/${id}`, { method: 'DELETE' })).then(() => qc.invalidateQueries({ queryKey: ['sessions', s.id] }))
  const time = (iso: string) => new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString()
  return (
    <div className="space-y-6">
      {params.get('baru') && <p className="enter rounded-lg bg-brand-soft p-3 text-sm">Acara dibuat. Tambahkan sesi pertama (mis. akad, resepsi) dengan waktu dan lokasinya.</p>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="h-section">Jadwal acara</h2>
          <p className="text-sm text-muted">Setiap sesi punya tautan sendiri dan kuota opsional.</p>
        </div>
        {!!data?.length && <button className="btn" onClick={() => setEdit({})}>Tambah sesi</button>}
      </div>
      {edit && (
        <form className="card enter" onSubmit={save}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nama sesi"><input className="input" name="name" required maxLength={100} defaultValue={edit.name} placeholder="Resepsi" /></Field>
            <Field label="Kuota orang (opsional)"><input className="input" name="capacity" type="number" min={1} defaultValue={edit.capacity ?? ''} /></Field>
            <Field label="Mulai"><input className="input" name="starts_at" type="datetime-local" required defaultValue={edit.starts_at ? toLocal(edit.starts_at) : ''} /></Field>
            <Field label="Selesai"><input className="input" name="ends_at" type="datetime-local" required defaultValue={edit.ends_at ? toLocal(edit.ends_at) : ''} /></Field>
            <Field label="Nama tempat"><input className="input" name="venue" maxLength={200} defaultValue={edit.venue} /></Field>
            <Field label="Tautan Google Maps"><input className="input" name="map_url" type="url" defaultValue={edit.map_url} /></Field>
          </div>
          <Field label="Alamat"><textarea className="input" name="address" rows={2} maxLength={500} defaultValue={edit.address} /></Field>
          <input type="hidden" name="sort" defaultValue={edit.sort ?? data?.length ?? 0} />
          <ErrorText error={act.error} />
          <div className="flex gap-2"><button className="btn" disabled={act.busy}>Simpan</button><button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Batal</button></div>
        </form>
      )}
      {!data ? <Loading /> : data.length === 0 ? (!edit && (
        <div className="empty enter">
          <h3 className="h-section">Belum ada sesi</h3>
          <p className="mx-auto mt-1 max-w-md text-muted">Sesi adalah bagian acara dengan waktu dan tempatnya sendiri, mis. akad pukul 08.00 dan resepsi pukul 11.00. Tamu menjawab RSVP per sesi.</p>
          <button className="btn mt-5" onClick={() => setEdit({})}>Tambah sesi pertama</button>
        </div>
      )) : (
        // Read like a printed schedule: the date leads, then the session in the display serif.
        <ol className="stagger border-t border-line">
          {data.map((x) => {
            const t = new Date(x.starts_at)
            return (
              <li key={x.id} className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line py-4">
                <div className="w-14 shrink-0 text-center">
                  <p className="font-display text-3xl leading-none font-semibold tabular-nums">{t.getDate()}</p>
                  <p className="mt-1 text-xs text-muted">{t.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' })}</p>
                </div>
                <div className="min-w-0 flex-1 basis-56">
                  <h3 className="font-display text-xl font-semibold">{x.name}</h3>
                  <p className="text-sm text-muted">
                    {time(x.starts_at)}–{sameDay(x.starts_at, x.ends_at) ? time(x.ends_at) : fmtDateTime(x.ends_at)}{x.venue ? ` · ${x.venue}` : ''}{x.capacity ? ` · kuota ${x.capacity}` : ''}
                  </p>
                  <p className="mt-1 truncate text-xs text-muted">{location.origin}/u/{s.slug}?s={x.code}</p>
                </div>
                <div className="flex gap-2">
                  <button className="btn-ghost btn-sm" onClick={() => setEdit(x)}>Ubah</button>
                  <button className="btn-ghost btn-sm" onClick={() => del(x.id)}>Hapus</button>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

// ---- guests ----

const emptyGuest = { name: '', phone: '', grp: '', category: '', vip: false, pax_limit: 1, session_ids: [] as string[], table_name: '' }

function Guests({ s }: { s: Space }) {
  const qc = useQueryClient()
  const [filters, setFilters] = useState({ q: '', grp: '', rsvp: '', sent: '', session: '' })
  const qs = new URLSearchParams(filters).toString()
  const { data } = useQuery({ queryKey: ['guests', s.id, qs], queryFn: () => api<Guest[]>(`/v1/spaces/${s.id}/guests?${qs}`), refetchInterval: 20000 })
  const { data: sessions } = useSessions(s.id)
  const [edit, setEdit] = useState<(typeof emptyGuest & { id?: string }) | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [importRes, setImportRes] = useState<{ valid?: number; imported?: number; errors: { row: number; message: string }[] } | null>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const act = useAction()
  const refresh = () => qc.invalidateQueries({ queryKey: ['guests', s.id] })
  const groups = useMemo(() => [...new Set(data?.map((g) => g.grp).filter(Boolean))], [data])

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!edit) return
    const { id, ...body } = edit
    act.run(() => api(`/v1/spaces/${s.id}/guests${id ? '/' + id : ''}`, { method: id ? 'PUT' : 'POST', body })).then((ok) => { if (ok) { setEdit(null); refresh() } })
  }
  const runImport = (dry: boolean) => {
    if (!importFile) return
    const form = new FormData()
    form.append('file', importFile)
    act.run(async () => {
      const r = await api<NonNullable<typeof importRes>>(`/v1/spaces/${s.id}/guests/import${dry ? '?dry_run=1' : ''}`, { form })
      setImportRes(r)
      if (!dry) { setImportFile(null); refresh() }
    })
  }
  const bulk = (body: object) => act.run(() => api(`/v1/spaces/${s.id}/guests/bulk`, { body: { ids: [...selected], ...body } })).then((ok) => { if (ok) { setSelected(new Set()); refresh() } })
  const allChecked = !!data?.length && data.every((g) => selected.has(g.id))

  return (
    <div className="space-y-4">
      {/* Adding guests is the job here; export and QR files are occasional, so they step back to links. */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="h-section">Daftar tamu</h2>
          <p className="text-sm text-muted">{data ? `${data.length} tamu ditampilkan` : 'Memuat…'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <a className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark underline-offset-4 hover:underline" href={`/v1/spaces/${s.id}/guests.xlsx?${qs}`}>Ekspor Excel</a>
          <a className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark underline-offset-4 hover:underline" href={`/v1/spaces/${s.id}/guests-qr.zip?${qs}`}>Unduh file QR</a>
          <label className="btn-ghost cursor-pointer">
            Impor Excel/CSV
            <input type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { setImportFile(e.target.files?.[0] ?? null); setImportRes(null) }} />
          </label>
          <button className="btn" onClick={() => setEdit({ ...emptyGuest })}>Tambah tamu</button>
        </div>
      </div>

      {importFile && (
        <div className="card enter">
          <p className="font-semibold">Impor {importFile.name}</p>
          <p className="text-sm text-muted">Baris pertama berisi judul kolom: nama, nomor, grup, kategori, vip, pax, sesi, meja.</p>
          {importRes && (
            <div className="mt-3 text-sm">
              <p>{importRes.imported != null ? `${importRes.imported} tamu diimpor.` : `${importRes.valid} baris siap diimpor.`}</p>
              {importRes.errors.length > 0 && (
                <ul className="mt-2 max-h-48 overflow-auto rounded-lg bg-amber-50 p-3 text-amber-900">
                  {importRes.errors.map((er, i) => <li key={i}>{er.row ? `Baris ${er.row}: ` : ''}{er.message}</li>)}
                </ul>
              )}
            </div>
          )}
          <ErrorText error={act.error} />
          <div className="mt-3 flex gap-2">
            <button className="btn-ghost" disabled={act.busy} onClick={() => runImport(true)}>Periksa</button>
            <button className="btn" disabled={act.busy || !importRes || importRes.imported != null} onClick={() => runImport(false)}>Impor</button>
          </div>
        </div>
      )}

      {edit && (
        <form className="card enter" onSubmit={save}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nama"><input className="input" required maxLength={120} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Nomor WhatsApp"><input className="input" inputMode="tel" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
            <Field label="Grup"><input className="input" list="groups" maxLength={60} value={edit.grp} onChange={(e) => setEdit({ ...edit, grp: e.target.value })} /></Field>
            <Field label="Kategori"><input className="input" maxLength={60} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} /></Field>
            <Field label="Batas orang"><input className="input" type="number" min={1} max={20} value={edit.pax_limit} onChange={(e) => setEdit({ ...edit, pax_limit: Number(e.target.value) })} /></Field>
            <Field label="Meja"><input className="input" maxLength={40} value={edit.table_name} onChange={(e) => setEdit({ ...edit, table_name: e.target.value })} /></Field>
          </div>
          <datalist id="groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
          <label className="mb-3 flex items-center gap-2"><input type="checkbox" checked={edit.vip} onChange={(e) => setEdit({ ...edit, vip: e.target.checked })} /> VIP</label>
          {!!sessions?.length && (
            <fieldset className="mb-3">
              <legend className="label">Diundang ke sesi (kosong = semua)</legend>
              {sessions.map((x) => (
                <label key={x.id} className="mr-4 inline-flex items-center gap-1">
                  <input type="checkbox" checked={edit.session_ids.includes(x.id)}
                    onChange={(e) => setEdit({ ...edit, session_ids: e.target.checked ? [...edit.session_ids, x.id] : edit.session_ids.filter((y) => y !== x.id) })} />
                  {x.name}
                </label>
              ))}
            </fieldset>
          )}
          <ErrorText error={act.error} />
          <div className="flex gap-2"><button className="btn" disabled={act.busy}>Simpan</button><button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Batal</button></div>
        </form>
      )}

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <input className="input" placeholder="Cari nama" aria-label="Cari nama" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
        <select className="input" aria-label="Grup" value={filters.grp} onChange={(e) => setFilters({ ...filters, grp: e.target.value })}>
          <option value="">Semua grup</option>{groups.map((g) => <option key={g}>{g}</option>)}
        </select>
        <select className="input" aria-label="RSVP" value={filters.rsvp} onChange={(e) => setFilters({ ...filters, rsvp: e.target.value })}>
          <option value="">Semua RSVP</option><option value="pending">Belum menjawab</option><option value="yes">Hadir</option><option value="no">Tidak hadir</option>
        </select>
        <select className="input" aria-label="Pengiriman" value={filters.sent} onChange={(e) => setFilters({ ...filters, sent: e.target.value })}>
          <option value="">Terkirim & belum</option><option value="yes">Sudah dikirim</option><option value="no">Belum dikirim</option>
        </select>
        <select className="input" aria-label="Sesi" value={filters.session} onChange={(e) => setFilters({ ...filters, session: e.target.value })}>
          <option value="">Semua sesi</option>{sessions?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </div>

      {selected.size > 0 && (
        <div className="card flex flex-wrap items-center gap-2 bg-brand-soft">
          <b>{selected.size} dipilih</b>
          <button className="btn-ghost btn-sm" onClick={() => { const g = prompt('Pindahkan ke grup:'); if (g !== null) bulk({ set: { grp: g } }) }}>Ubah grup</button>
          <button className="btn-ghost btn-sm" onClick={() => { const n = Number(prompt('Batas orang (1-20):')); if (n >= 1 && n <= 20) bulk({ set: { pax_limit: n } }) }}>Ubah batas orang</button>
          <button className="btn-ghost btn-sm" onClick={() => bulk({ set: { vip: true } })}>Jadikan VIP</button>
          <button className="btn-ghost btn-sm" onClick={() => { const t = prompt('Meja:'); if (t !== null) bulk({ set: { table_name: t } }) }}>Atur meja</button>
          <button className="btn-ghost btn-sm text-red-700" onClick={() => confirm(`Hapus ${selected.size} tamu?`) && bulk({ delete: true })}>Hapus</button>
        </div>
      )}

      {!data ? <Loading /> : (
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead>
              <tr>
                <th><input type="checkbox" aria-label="Pilih semua" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(data.map((g) => g.id)))} /></th>
                <th>Nama</th><th>Grup</th><th>Pax</th><th>Status</th><th>RSVP</th><th />
              </tr>
            </thead>
            <tbody>
              {data.map((g) => (
                <tr key={g.id}>
                  <td><input type="checkbox" aria-label={`Pilih ${g.name}`} checked={selected.has(g.id)} onChange={() => { const n = new Set(selected); n.has(g.id) ? n.delete(g.id) : n.add(g.id); setSelected(n) }} /></td>
                  <td><b>{g.name}</b> {g.vip && <Badge tone="brand">VIP</Badge>}<br /><span className="text-xs text-muted">{g.phone || '-'}{g.table_name ? ` · meja ${g.table_name}` : ''}</span></td>
                  <td>{g.grp}</td>
                  <td>{g.pax_limit}</td>
                  <td className="text-xs">
                    {g.checked_in ? <Badge tone="green">Hadir</Badge> : g.opened_at ? <Badge>Dibuka</Badge> : g.sent_at ? <Badge>Terkirim</Badge> : <span className="text-muted">Belum dikirim</span>}
                  </td>
                  <td>{g.rsvp_status === 'yes' ? <Badge tone="green">{g.rsvp_virtual ? 'Virtual' : `${g.rsvp_pax} org`}</Badge> : g.rsvp_status === 'no' ? <Badge tone="red">Tidak</Badge> : <span className="text-muted">-</span>}</td>
                  <td className="whitespace-nowrap">
                    <button className="text-sm text-brand" onClick={() => setEdit({ id: g.id, name: g.name, phone: g.phone, grp: g.grp, category: g.category, vip: g.vip, pax_limit: g.pax_limit, session_ids: g.session_ids, table_name: g.table_name })}>Ubah</button>
                    {' · '}
                    <a className="text-sm text-brand" href={`/v1/spaces/${s.id}/guests/${g.id}/qr.png`} download={`qr-${g.name}.png`}>QR</a>
                  </td>
                </tr>
              ))}
              {data.length === 0 && (
                <tr><td colSpan={7} className="py-10 text-center">
                  <p className="font-semibold">Belum ada tamu</p>
                  <p className="mx-auto mt-1 max-w-sm text-muted">Tambahkan satu per satu, atau impor daftar dari Excel/CSV sekaligus. Tiap tamu mendapat tautan dan QR pribadi.</p>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---- send (MSG-01: manual WhatsApp, free and unlimited) ----

function Send({ s }: { s: Space }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['guests', s.id, 'send'], queryFn: () => api<Guest[]>(`/v1/spaces/${s.id}/guests`) })
  const [msg, setMsg] = useState(s.content.wa_message)
  const [onlyUnsent, setOnlyUnsent] = useState(true)
  const saveMsg = useAction()
  const link = (g: Guest) => `${location.origin}/u/${s.slug}?t=${g.token}`
  const text = (g: Guest) => msg.replaceAll('{nama}', g.name).replaceAll('{link}', link(g))
  const open = async (g: Guest) => {
    window.open(`https://wa.me/${g.phone}?text=${encodeURIComponent(text(g))}`, '_blank', 'noopener')
    await api(`/v1/spaces/${s.id}/guests/${g.id}/sent`, { method: 'POST' })
    qc.invalidateQueries({ queryKey: ['guests', s.id] })
  }
  const list = data?.filter((g) => !onlyUnsent || !g.sent_at) ?? []
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
      <div className="card self-start">
        <h2 className="h-section mb-2">Pesan WhatsApp</h2>
        <p className="mb-2 text-sm text-muted">Gunakan {'{nama}'} dan {'{link}'}. Setiap tamu mendapat tautan pribadinya.</p>
        <textarea className="input" rows={8} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} />
        <ErrorText error={saveMsg.error} />
        <button className="btn-ghost btn-sm mt-2" disabled={saveMsg.busy}
          onClick={() => saveMsg.run(() => api(`/v1/spaces/${s.id}/content`, { method: 'PUT', body: { content: { ...s.content, wa_message: msg }, template_id: s.template_id } }))
            .then((ok) => { if (ok) qc.invalidateQueries({ queryKey: ['space', s.id] }) })}>
          Simpan pesan
        </button>
        {s.status !== 'published' && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Undangan belum terbit; tamu belum bisa membukanya.</p>}
        <p className="mt-4 text-sm text-muted">Tautan umum (tamu tanpa daftar): <br /><code className="break-all">{location.origin}/u/{s.slug}</code></p>
      </div>
      <div className="card p-0">
        <div className="flex items-center justify-between border-b border-line p-4">
          <b>{list.length} tamu</b>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyUnsent} onChange={(e) => setOnlyUnsent(e.target.checked)} /> Hanya yang belum dikirim</label>
        </div>
        <ul>
          {list.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-2 border-b border-line/60 px-4 py-3">
              <div><b>{g.name}</b><br /><span className="text-xs text-muted">{g.phone || 'tanpa nomor'}{g.sent_at ? ' · terkirim ' + fmtDateTime(g.sent_at) : ''}</span></div>
              {g.phone ? (
                <button className="btn btn-sm" onClick={() => open(g)}>{g.sent_at ? 'Kirim ulang' : 'Kirim WA'}</button>
              ) : (
                <CopyButton text={link(g)} />
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

// ---- wishes ----

function Wishes({ s }: { s: Space }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['wishes', s.id], queryFn: () => api<{ id: string; name: string; message: string; hidden: boolean; created_at: string }[]>(`/v1/spaces/${s.id}/wishes`), refetchInterval: 20000 })
  const toggle = async (id: string, hidden: boolean) => {
    await api(`/v1/spaces/${s.id}/wishes/${id}`, { method: 'PUT', body: { hidden } })
    qc.invalidateQueries({ queryKey: ['wishes', s.id] })
  }
  if (!data) return <Loading />
  return (
    <div>
      {data.length === 0 ? (
        <div className="empty enter">
          <h2 className="h-section">Belum ada ucapan</h2>
          <p className="mx-auto mt-1 max-w-md text-muted">Ucapan dan doa dari tamu masuk ke sini setelah undangan terbit. Anda bisa menyembunyikan ucapan yang tidak pantas.</p>
        </div>
      ) : (
        // A guestbook: the message leads in the display serif, the sender signs underneath.
        <div className="stagger grid gap-4 sm:grid-cols-2">
          {data.map((w) => (
            <figure key={w.id} className={`card flex flex-col transition-opacity ${w.hidden ? 'opacity-50' : ''}`}>
              <blockquote className="font-display text-lg leading-snug whitespace-pre-line">{w.message}</blockquote>
              <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <span className="text-sm"><b>{w.name}</b> <span className="text-muted">· {fmtDateTime(w.created_at)}</span>{w.hidden && <span className="text-muted"> · disembunyikan</span>}</span>
                <button className="btn-ghost btn-sm" onClick={() => toggle(w.id, !w.hidden)}>{w.hidden ? 'Tampilkan' : 'Sembunyikan'}</button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  )
}

// ---- gifts ----

type GiftCfg = { accounts?: { bank: string; number: string; holder: string }[]; qris_url?: string }

function Gifts({ s }: { s: Space }) {
  const { data } = useQuery({ queryKey: ['gifts', s.id], queryFn: () => api<{ id: string; name: string; method: string; amount: number | null; note: string; created_at: string }[]>(`/v1/spaces/${s.id}/gifts`) })
  if (!s.package.features.gift) return <Upsell s={s} title="Amplop digital" points={['Tamu mengirim hadiah langsung ke rekening atau QRIS milik Anda.', 'Setiap konfirmasi hadiah tercatat di sini, lengkap dengan nominal dan catatannya.', 'datengin.id tidak pernah memegang dana tamu.']} />
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {s.role === 'owner' ? <GiftAccounts s={s} /> : <p className="card text-sm text-muted">Hanya pemilik space yang dapat mengubah rekening penerima.</p>}
      <div className="card p-0">
        <div className="flex items-center justify-between border-b border-line p-4">
          <b>Konfirmasi hadiah dari tamu</b>
          <a className="btn-ghost btn-sm" href={`/v1/spaces/${s.id}/gifts.xlsx`}>Ekspor Excel</a>
        </div>
        <ul>
          {data?.map((g) => (
            <li key={g.id} className="border-b border-line/60 px-4 py-3">
              <b>{g.name}</b> · {g.method}{g.amount ? ` · ${rp(g.amount)}` : ''}<br />
              <span className="text-xs text-muted">{fmtDateTime(g.created_at)}{g.note ? ' · ' + g.note : ''}</span>
            </li>
          ))}
          {data?.length === 0 && <li className="p-4 text-muted">Belum ada konfirmasi. Tamu yang mengirim hadiah lewat undangan tercatat di sini.</li>}
        </ul>
      </div>
    </div>
  )
}

function GiftAccounts({ s }: { s: Space }) {
  const { data } = useQuery({ queryKey: ['gift-cfg', s.id], queryFn: () => api<{ gift: GiftCfg }>(`/v1/spaces/${s.id}/gift`) })
  const [accounts, setAccounts] = useState<NonNullable<GiftCfg['accounts']>>([])
  const [qris, setQris] = useState('')
  const [pw, setPw] = useState('')
  const [saved, setSaved] = useState(false)
  const act = useAction()
  useEffect(() => { if (data) { setAccounts(data.gift.accounts ?? []); setQris(data.gift.qris_url ?? '') } }, [data])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSaved(false)
    act.run(() => api(`/v1/spaces/${s.id}/gift`, { method: 'PUT', body: { accounts, qris_url: qris, password: pw } })).then((ok) => { if (ok) { setPw(''); setSaved(true) } })
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2 className="h-section">Rekening dan QRIS penerima</h2>
      <p className="mb-3 text-sm text-muted">Dana langsung masuk ke rekening Anda; datengin.id tidak memegang dana. Setiap perubahan dicatat.</p>
      {accounts.map((a, i) => (
        <div key={i} className="mb-3 grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-3">
          {(['bank', 'number', 'holder'] as const).map((k) => (
            <input key={k} className="input" required placeholder={{ bank: 'Bank', number: 'Nomor rekening', holder: 'Atas nama' }[k]} value={a[k]}
              onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
          ))}
          <button type="button" className="text-left text-sm text-red-700" onClick={() => setAccounts(accounts.filter((_, j) => j !== i))}>Hapus</button>
        </div>
      ))}
      {accounts.length < 5 && <button type="button" className="btn-ghost btn-sm mb-4" onClick={() => setAccounts([...accounts, { bank: '', number: '', holder: '' }])}>+ Rekening</button>}
      <Field label="Gambar QRIS (opsional)">
        {qris && <img src={qris} alt="QRIS" className="mb-2 h-40 rounded-lg" />}
        <input type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) act.run(async () => setQris(await uploadImage(s.id, f, 1000))) }} />
      </Field>
      <Field label="Kata sandi akun Anda" hint="Diperlukan untuk mengubah tujuan dana.">
        <input className="input" type="password" required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
      </Field>
      <ErrorText error={act.error} />
      {saved && <p role="status" className="enter mb-2 text-sm font-semibold text-accent">Tersimpan.</p>}
      <button className="btn" disabled={act.busy}>Simpan</button>
    </form>
  )
}

// ---- check-in settings ----

function CheckinSettings({ s }: { s: Space }) {
  const qc = useQueryClient()
  const act = useAction()
  const [done, setDone] = useState(false)
  if (!s.package.features.checkin) return <Upsell s={s} title="Check-in QR di pintu masuk" points={['Petugas memindai QR tamu dengan HP sendiri, cukup tautan dan PIN, tanpa aplikasi.', 'Tetap jalan saat sinyal hilang, lalu sinkron otomatis begitu sinyal kembali.', 'Mode latihan untuk mencoba alurnya bersama petugas sebelum hari H.']} />
  const url = `${location.origin}/checkin/${s.checkin_key}`
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="card">
        <h2 className="h-section">Tautan pemindai petugas</h2>
        <p className="mt-1 text-sm text-muted">Bagikan tautan dan PIN kepada petugas. Pemindai berjalan di HP mana pun dan tetap bekerja saat sinyal hilang.</p>
        <code className="mt-3 block rounded-lg bg-sand p-3 text-sm break-all">{url}</code>
        <CopyButton text={url} className="btn-ghost btn-sm mt-2" />
        <form className="mt-6" onSubmit={(e) => {
          e.preventDefault()
          const pin = String(new FormData(e.currentTarget).get('pin'))
          act.run(() => api(`/v1/spaces/${s.id}/checkin-pin`, { method: 'PUT', body: { pin } })).then((ok) => {
            if (ok) { setDone(true); qc.invalidateQueries({ queryKey: ['space', s.id] }) }
          })
        }}>
          <Field label={s.has_checkin_pin ? 'Ganti PIN petugas' : 'Atur PIN petugas'} hint="6 angka. Mengganti PIN mengeluarkan semua perangkat petugas.">
            <input className="input" name="pin" required pattern="[0-9]{6}" inputMode="numeric" maxLength={6} />
          </Field>
          <ErrorText error={act.error} />
          {done && <p role="status" className="enter mb-2 text-sm font-semibold text-accent">PIN disimpan.</p>}
          <button className="btn" disabled={act.busy}>Simpan PIN</button>
        </form>
      </div>
      <div className="card">
        <h2 className="h-section">Panduan hari acara</h2>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm">
          <li>Sehari sebelumnya, buka tautan di HP petugas saat masih ada sinyal, masukkan PIN, dan tunggu "Data siap offline".</li>
          <li>Aktifkan <b>Mode latihan</b> dan coba pindai beberapa QR. Data latihan tidak masuk laporan.</li>
          <li>Di hari acara, matikan mode latihan. Pindai QR tamu; nama, jumlah orang, dan meja langsung tampil.</li>
          <li>Tamu lupa QR? Cari namanya. Tamu tanpa undangan? Gunakan "Daftarkan di tempat".</li>
          <li>Jika sinyal hilang, pemindaian tetap tersimpan di HP dan dikirim otomatis saat online.</li>
        </ol>
      </div>
    </div>
  )
}

// A locked feature is shown as the ticket it would add, so the client sees what they would get, not just a price wall.
function Upsell({ s, title, points }: { s: Space; title: string; points: string[] }) {
  return (
    <div className="card enter max-w-xl px-6 pt-6 pb-5 [--stub-pad:1.5rem]">
      <p className="text-xs font-semibold text-muted">Tersedia di paket Hadir ke atas</p>
      <h2 className="mt-2 font-display text-2xl font-semibold">{title}</h2>
      <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm marker:text-muted">
        {points.map((p) => <li key={p}>{p}</li>)}
      </ul>
      <div className="stub mt-6 flex flex-wrap items-center justify-between gap-3 pt-5">
        <p className="text-sm text-muted">Paket sekarang: {s.package.name}</p>
        {s.role === 'owner' ? <Link className="btn btn-sm" to={`/app/s/${s.id}/pengaturan#paket`}>Lihat paket</Link> : <p className="text-sm text-muted">Pemilik acara dapat menaikkan paket.</p>}
      </div>
    </div>
  )
}

// ---- settings, co-admins, billing ----

function Settings({ s }: { s: Space }) {
  const qc = useQueryClient()
  const general = useAction()
  const slugAct = useAction()
  const [saved, setSaved] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['space', s.id] })
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form className="card" onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const pinMode = String(f.get('pin_mode'))
        const body = { title: f.get('title'), lock_device: f.get('lock_device') === 'on', pin: pinMode === 'keep' ? null : pinMode === 'off' ? '' : f.get('pin') }
        general.run(() => api(`/v1/spaces/${s.id}/settings`, { method: 'PUT', body })).then((ok) => { if (ok) { setSaved('Pengaturan disimpan'); refresh() } })
      }}>
        <h2 className="h-section mb-3">Umum dan keamanan</h2>
        <Field label="Judul undangan"><input className="input" name="title" defaultValue={s.title} required minLength={2} maxLength={120} /></Field>
        <Field label="PIN undangan" hint={s.package.features.pin ? 'Tamu harus memasukkan PIN sebelum membuka undangan.' : 'Tersedia di paket Hadir ke atas.'}>
          <select className="input mb-2" name="pin_mode" defaultValue="keep" disabled={!s.package.features.pin}>
            <option value="keep">{s.has_pin ? 'Tetap pakai PIN saat ini' : 'Tanpa PIN'}</option>
            <option value="set">Atur PIN baru</option>
            {s.has_pin && <option value="off">Matikan PIN</option>}
          </select>
          <input className="input" name="pin" inputMode="numeric" pattern="[0-9]{4,8}" placeholder="4–8 angka" disabled={!s.package.features.pin} />
        </Field>
        <label className="mb-4 flex items-start gap-2 text-sm">
          <input type="checkbox" name="lock_device" defaultChecked={s.lock_device} disabled={!s.package.features.pin} className="mt-1" />
          <span><b>Kunci satu perangkat</b><br /><span className="text-muted">Tautan pribadi hanya menampilkan nama dan QR tamu di perangkat pertama yang membukanya.</span></span>
        </label>
        <ErrorText error={general.error} />
        {saved && <p role="status" className="enter mb-2 text-sm font-semibold text-accent">{saved}</p>}
        <button className="btn" disabled={general.busy}>Simpan</button>
      </form>

      <form className="card self-start" onSubmit={(e) => {
        e.preventDefault()
        const slug = String(new FormData(e.currentTarget).get('slug'))
        slugAct.run(() => api(`/v1/spaces/${s.id}/slug`, { method: 'PUT', body: { slug } })).then((ok) => { if (ok) { setSaved('Alamat diganti'); refresh() } })
      }}>
        <h2 className="h-section mb-3">Alamat undangan</h2>
        <Field label="Alamat" hint={s.slug_changed || s.has_sent ? 'Alamat sudah dikunci (sudah diganti sekali atau undangan sudah dikirim).' : 'Hanya bisa diganti sekali, sebelum undangan dikirim.'}>
          <input className="input" name="slug" defaultValue={s.slug} required pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]" disabled={s.slug_changed || s.has_sent} />
        </Field>
        <ErrorText error={slugAct.error} />
        <button className="btn-ghost" disabled={slugAct.busy || s.slug_changed || s.has_sent}>Ganti alamat</button>
      </form>

      <Members s={s} />
      {s.role === 'owner' && <Billing s={s} />}
    </div>
  )
}

function Members({ s }: { s: Space }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['members', s.id], queryFn: () => api<{ id: string; name: string; email: string; role: string }[]>(`/v1/spaces/${s.id}/members`) })
  const [link, setLink] = useState('')
  const act = useAction()
  return (
    <div className="card self-start">
      <h2 className="h-section mb-1">Co-admin</h2>
      <p className="mb-3 text-sm text-muted">Maksimal 2 co-admin. Co-admin mengelola isi dan tamu, tetapi tidak melihat pembayaran.</p>
      <ul className="mb-3">
        {data?.map((m) => (
          <li key={m.id} className="flex items-center justify-between border-b border-line/60 py-2 text-sm">
            <span><b>{m.name}</b> · {m.email} {m.role === 'owner' && <Badge>Pemilik</Badge>}</span>
            {s.role === 'owner' && m.role === 'coadmin' && (
              <button className="text-red-700" onClick={() => confirm('Hapus co-admin ini?') &&
                act.run(() => api(`/v1/spaces/${s.id}/members/${m.id}`, { method: 'DELETE' })).then(() => qc.invalidateQueries({ queryKey: ['members', s.id] }))}>Hapus</button>
            )}
          </li>
        ))}
      </ul>
      {s.role === 'owner' && (
        <>
          <button className="btn-ghost btn-sm" disabled={act.busy} onClick={() => act.run(async () => setLink((await api<{ link: string }>(`/v1/spaces/${s.id}/invites`, { method: 'POST' })).link))}>
            Buat tautan undangan co-admin
          </button>
          {link && <p className="mt-2 text-sm">Kirim tautan ini (berlaku 7 hari, sekali pakai):<br /><code className="break-all">{link}</code></p>}
        </>
      )}
      <ErrorText error={act.error} />
    </div>
  )
}

function Billing({ s }: { s: Space }) {
  const { data: pkgs } = useQuery({ queryKey: ['packages'], queryFn: () => api<Pkg[]>('/v1/public/packages') })
  const [code, setCode] = useState('')
  const [promo, setPromo] = useState('')
  const [quote, setQuote] = useState<{ subtotal: number; discount: number; total: number; kind: string } | null>(null)
  const act = useAction()
  const [order, setOrder] = useState<{ id: string; number: string } | null>(null)
  const options = pkgs?.filter((p) => p.price > s.package.price && p.price > 0) ?? []
  useEffect(() => {
    if (!code) return setQuote(null)
    act.run(async () => setQuote(await api(`/v1/spaces/${s.id}/orders/quote`, { body: { package_code: code, promo_code: promo } })))
  }, [code])
  return (
    <div id="paket" className="card self-start">
      <h2 className="h-section mb-1">{s.paid ? 'Naik paket' : 'Pilih paket'}</h2>
      <p className="mb-3 text-sm text-muted">Paket saat ini: <b>{s.package.name}</b>{s.paid ? '. Naik paket cukup membayar selisihnya; data tetap utuh.' : ''}</p>
      {options.length === 0 ? <p className="text-sm">Anda sudah di paket tertinggi yang tersedia.</p> : (
        <>
          <div className="mb-3 grid gap-2">
            {options.map((p) => (
              <label key={p.code} className={`flex cursor-pointer items-center justify-between rounded-lg border-2 p-3 transition-colors ${code === p.code ? 'border-brand' : 'border-line hover:border-ink/40'}`}>
                <span><input type="radio" name="pkg" className="mr-2" checked={code === p.code} onChange={() => setCode(p.code)} /><b>{p.name}</b></span>
                <span>{rp(p.price)}</span>
              </label>
            ))}
          </div>
          <div className="mb-3 flex gap-2">
            <input className="input" placeholder="Kode promo" value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} />
            <button className="btn-ghost" type="button" disabled={!code}
              onClick={() => act.run(async () => setQuote(await api(`/v1/spaces/${s.id}/orders/quote`, { body: { package_code: code, promo_code: promo } })))}>Pakai</button>
          </div>
          {quote && (
            <table className="table mb-3">
              <tbody>
                <tr><td>{quote.kind === 'upgrade' ? 'Selisih naik paket' : 'Harga paket'}</td><td className="text-right">{rp(quote.subtotal)}</td></tr>
                {quote.discount > 0 && <tr><td>Diskon</td><td className="text-right">−{rp(quote.discount)}</td></tr>}
                <tr><td className="font-bold">Total</td><td className="text-right font-bold">{rp(quote.total)}</td></tr>
              </tbody>
            </table>
          )}
          <ErrorText error={act.error} />
          {order ? (
            <p className="rounded-lg bg-teal-50 p-3 text-sm">Pesanan <b>{order.number}</b> dibuat. <Link className="text-brand underline" to={`/app/pesanan/${order.id}`}>Lihat instruksi pembayaran</Link></p>
          ) : (
            <button className="btn w-full" disabled={!quote || act.busy}
              onClick={() => act.run(async () => setOrder(await api(`/v1/spaces/${s.id}/orders`, { body: { package_code: code, promo_code: promo } })))}>
              Buat pesanan
            </button>
          )}
        </>
      )}
    </div>
  )
}
