import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'
import QrScanner from 'qr-scanner'
import { ErrorText } from '../ui'

type PackGuest = { id: string; name: string; grp: string; vip: boolean; pax_limit: number; rsvp: string; rsvp_pax: number; table: string; checked: boolean }
type Pack = { title: string; key: string; guests: PackGuest[]; at: string }
type Item = { client_id: string; guest_id?: string; walkin?: { name: string }; pax: number; practice: boolean; device: string; scanned_at: string }
type Store = { token: string; pack: Pack | null; queue: Item[]; checked: string[]; practiceChecked: string[]; practice: boolean; device: string }
type Result = { tone: 'ok' | 'warn' | 'bad'; title: string; detail?: string; guest?: PackGuest }

// localStorage is the offline database: a lost write would lose a check-in, so failures are surfaced.
const load = (key: string): Store | null => {
  try {
    const raw = localStorage.getItem('dtg_ck_' + key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const uuid = () => {
  if (crypto.randomUUID) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// verifyQR checks DTG1.<guest id>.<hmac> offline with the space key from the pack.
async function verifyQR(text: string, keyHex: string): Promise<string | null> {
  const m = /^DTG1\.([0-9a-f]{32})\.([A-Za-z0-9_-]{16})$/.exec(text.trim())
  if (!m) return null
  if (!crypto.subtle) return m[1] // insecure context (plain HTTP): fall back to guest-list lookup only
  const key = await crypto.subtle.importKey('raw', new Uint8Array(keyHex.match(/../g)!.map((h) => parseInt(h, 16))), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(m[1]))).slice(0, 16)
  return sig === m[2] ? m[1] : null
}

export function Checkin() {
  const { key = '' } = useParams()
  const [store, setStoreState] = useState<Store | null>(() => load(key))
  const [online, setOnline] = useState(navigator.onLine)
  const [storageError, setStorageError] = useState('')
  const storeRef = useRef(store)

  const setStore = useCallback((fn: (s: Store) => Store) => {
    const next = fn(storeRef.current!)
    storeRef.current = next
    setStoreState(next)
    try {
      localStorage.setItem('dtg_ck_' + key, JSON.stringify(next))
      setStorageError('')
    } catch {
      setStorageError('Penyimpanan HP penuh atau diblokir. Jangan tutup halaman ini sampai data terkirim.')
    }
  }, [key])

  useEffect(() => {
    navigator.serviceWorker?.register('/sw.js').catch(() => {})
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    addEventListener('online', on)
    addEventListener('offline', off)
    return () => { removeEventListener('online', on); removeEventListener('offline', off) }
  }, [])

  const fetchPack = useCallback(async (token: string) => {
    const r = await fetch(`/v1/checkin/${key}/pack`, { headers: { Authorization: 'Bearer ' + token } })
    if (r.status === 401) throw new Error('auth')
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Gagal memuat data')
    const pack: Pack = await r.json()
    setStore((s) => ({ ...s, pack, checked: [...new Set([...s.checked, ...pack.guests.filter((g) => g.checked).map((g) => g.id)])] }))
  }, [key, setStore])

  // Sync loop: push queued scans, pull who else checked in, refresh the guest list.
  useEffect(() => {
    if (!store?.token) return
    let stopped = false
    let lastPack = 0
    const tick = async () => {
      const s = storeRef.current
      if (!s || !navigator.onLine) return
      try {
        if (s.queue.length) {
          const batch = s.queue.slice(0, 200)
          const r = await fetch(`/v1/checkin/${key}/sync`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: JSON.stringify({ items: batch }),
          })
          if (r.status === 401) throw new Error('auth')
          if (r.ok) {
            const res: { checked: string[] } = await r.json()
            const sent = new Set(batch.map((i) => i.client_id))
            setStore((cur) => ({ ...cur, queue: cur.queue.filter((i) => !sent.has(i.client_id)), checked: [...new Set([...cur.checked, ...res.checked])] }))
          }
        }
        if (Date.now() - lastPack > 60000) {
          lastPack = Date.now()
          await fetchPack(s.token)
        }
      } catch (e) {
        if (e instanceof Error && e.message === 'auth') setStore((cur) => ({ ...cur, token: '' }))
      }
    }
    tick()
    const id = setInterval(() => !stopped && tick(), 5000)
    return () => { stopped = true; clearInterval(id) }
  }, [store?.token, key, fetchPack, setStore])

  if (!store?.token) {
    return <PinLogin checkinKey={key} hadQueue={!!store?.queue.length} onLogin={async (token) => {
      const base: Store = store ?? { token: '', pack: null, queue: [], checked: [], practiceChecked: [], practice: false, device: uuid().slice(0, 8) }
      storeRef.current = { ...base, token }
      setStore((s) => ({ ...s, token }))
      await fetchPack(token)
    }} />
  }
  if (!store.pack) return <p className="p-6 text-center">Memuat data tamu…</p>
  return <Scanner store={store} setStore={setStore} online={online} storageError={storageError} />
}

function PinLogin({ checkinKey, onLogin, hadQueue }: { checkinKey: string; onLogin: (token: string) => Promise<void>; hadQueue: boolean }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await fetch(`/v1/checkin/${checkinKey}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: new FormData(e.currentTarget).get('pin') }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error ?? 'Gagal masuk')
      await onLogin(j.token)
    } catch (err) {
      setError(navigator.onLine ? (err as Error).message : 'Perlu sinyal untuk masuk pertama kali.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid min-h-screen place-items-center bg-ink px-4 text-white">
      <form onSubmit={submit} className="w-full max-w-xs text-center">
        <h1 className="text-xl font-bold">Pemindai check-in</h1>
        <p className="mt-1 text-sm opacity-75">Masukkan PIN petugas dari penyelenggara.</p>
        {hadQueue && <p className="mt-3 rounded-lg bg-amber-500/20 p-2 text-sm">Ada pindaian yang belum terkirim. Masuk lagi untuk mengirimnya.</p>}
        <input name="pin" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} aria-label="PIN petugas" autoFocus
          className="mt-6 w-full rounded-lg bg-white/10 p-4 text-center text-3xl tracking-[.4em] outline-none focus:ring-2 focus:ring-brand" />
        {error && <p role="alert" className="mt-3 text-red-300">{error}</p>}
        <button className="btn mt-4 w-full" disabled={busy}>Masuk</button>
      </form>
    </div>
  )
}

function Scanner({ store, setStore, online, storageError }: { store: Store; setStore: (fn: (s: Store) => Store) => void; online: boolean; storageError: string }) {
  const pack = store.pack!
  const video = useRef<HTMLVideoElement>(null)
  const [mode, setMode] = useState<'scan' | 'search' | 'walkin'>('scan')
  // Stamped per scan so two identical results in a row still re-enter: staff must see that the new scan registered.
  const [result, setResultRaw] = useState<(Result & { at: number }) | null>(null)
  const setResult = (r: Result | null) => setResultRaw(r && { ...r, at: performance.now() })
  const [camError, setCamError] = useState('')
  const [q, setQ] = useState('')
  const last = useRef({ text: '', at: 0 })
  const storeRef = useRef(store)
  storeRef.current = store

  const byId = useRef(new Map<string, PackGuest>())
  byId.current = new Map(pack.guests.map((g) => [g.id, g])) // the pack refreshes while the camera keeps running
  const checkedSet = new Set(store.practice ? store.practiceChecked : store.checked)

  const record = useCallback((g: PackGuest | null, walkinName?: string, pax?: number) => {
    const s = storeRef.current
    const already = g ? new Set(s.practice ? s.practiceChecked : s.checked).has(g.id) : false
    const people = pax ?? (g ? (g.rsvp === 'yes' && g.rsvp_pax > 0 ? g.rsvp_pax : g.pax_limit) : 1)
    const item: Item = {
      client_id: uuid(), pax: people, practice: s.practice, device: s.device, scanned_at: new Date().toISOString(),
      ...(g ? { guest_id: g.id } : { walkin: { name: walkinName! } }),
    }
    setStore((cur) => ({
      ...cur,
      queue: [...cur.queue, item],
      ...(g ? (cur.practice ? { practiceChecked: [...cur.practiceChecked, g.id] } : { checked: [...cur.checked, g.id] }) : {}),
    }))
    if (navigator.vibrate) navigator.vibrate(already ? [80, 60, 80] : 60)
    setResult(already
      ? { tone: 'warn', title: 'SUDAH CHECK-IN', detail: `${g!.name} sudah tercatat sebelumnya. Pindaian ini tetap disimpan sebagai duplikat.`, guest: g! }
      : { tone: 'ok', title: g ? g.name : walkinName!, detail: `${people} orang${g?.table ? ' · Meja ' + g.table : ''}${g?.vip ? ' · VIP' : ''}${g ? '' : ' · didaftarkan di tempat'}`, guest: g ?? undefined })
  }, [setStore])

  useEffect(() => {
    if (mode !== 'scan' || !video.current) return
    const scanner = new QrScanner(video.current, async ({ data }) => {
      const now = Date.now()
      if (data === last.current.text && now - last.current.at < 3000) return
      last.current = { text: data, at: now }
      const id = await verifyQR(data, pack.key)
      const g = id ? byId.current.get(id) : undefined
      if (!g) {
        if (navigator.vibrate) navigator.vibrate([200])
        setResult({ tone: 'bad', title: 'QR tidak dikenal', detail: 'Bukan QR undangan acara ini. Cari nama tamu secara manual.' })
        return
      }
      record(g)
    }, { highlightScanRegion: true, maxScansPerSecond: 8, preferredCamera: 'environment' })
    scanner.start().catch(() => setCamError('Kamera tidak bisa dibuka. Izinkan akses kamera, atau gunakan pencarian nama.'))
    return () => scanner.destroy()
  }, [mode, pack.key])

  const matches = q.trim().length >= 2 ? pack.guests.filter((g) => g.name.toLowerCase().includes(q.toLowerCase())).slice(0, 30) : []
  const realCount = store.checked.length
  const tones = { ok: 'bg-accent', warn: 'bg-amber-500', bad: 'bg-red-600' }

  return (
    <div className="min-h-screen bg-ink text-white">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div>
          <h1 className="font-bold">{pack.title}</h1>
          <p className="text-xs opacity-75">
            {realCount}/{pack.guests.length} tamu hadir · {online ? 'online' : 'OFFLINE'} · {store.queue.length} belum terkirim
          </p>
        </div>
        <label className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm ${store.practice ? 'bg-amber-500 text-ink' : 'bg-white/10'}`}>
          <input type="checkbox" checked={store.practice} onChange={(e) => setStore((s) => ({ ...s, practice: e.target.checked }))} />
          Mode latihan
        </label>
      </header>
      {store.practice && <p className="bg-amber-500 px-4 py-1 text-center text-sm font-semibold text-ink">LATIHAN: data tidak masuk laporan</p>}
      {storageError && <p className="bg-red-600 px-4 py-2 text-sm">{storageError}</p>}
      <p className="px-4 text-xs opacity-60">Data siap offline · diperbarui {new Date(pack.at).toLocaleTimeString('id-ID')}</p>

      <nav className="mx-4 mt-3 grid grid-cols-3 gap-1 rounded-md bg-white/10 p-1 text-sm">
        {([['scan', 'Pindai'], ['search', 'Cari nama'], ['walkin', 'Daftar di tempat']] as const).map(([m, l]) => (
          <button key={m} onClick={() => { setMode(m); setResult(null) }} className={`rounded py-2 ${mode === m ? 'bg-brand font-semibold' : ''}`}>{l}</button>
        ))}
      </nav>

      {result && (
        <div key={result.at} className={`scan-result mx-4 mt-4 rounded-lg p-5 ${tones[result.tone]}`} role="status" aria-live="assertive">
          <p className="text-2xl font-extrabold">{result.title}</p>
          {result.detail && <p className="mt-1">{result.detail}</p>}
        </div>
      )}

      <div className="p-4">
        {mode === 'scan' && (
          <>
            <video ref={video} className="aspect-square w-full rounded-lg bg-black object-cover" muted playsInline />
            <ErrorText error={camError || null} />
          </>
        )}
        {mode === 'search' && (
          <>
            <input className="input text-ink" placeholder="Ketik minimal 2 huruf" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            <ul className="mt-3 space-y-2">
              {matches.map((g) => (
                <li key={g.id} className="flex items-center justify-between rounded-lg bg-white/10 p-3">
                  <span><b>{g.name}</b>{g.vip && ' · VIP'}<br /><span className="text-xs opacity-75">{g.grp} {g.table && '· meja ' + g.table} · {g.rsvp === 'yes' ? `RSVP ${g.rsvp_pax} org` : 'belum RSVP'}</span></span>
                  {checkedSet.has(g.id) ? <span className="text-sm text-amber-300">Sudah hadir</span> : <button className="btn btn-sm" onClick={() => record(g)}>Check-in</button>}
                </li>
              ))}
            </ul>
          </>
        )}
        {mode === 'walkin' && (
          <form onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            record(null, String(f.get('name')).trim(), Number(f.get('pax')))
            e.currentTarget.reset()
          }} className="space-y-3">
            <p className="text-sm opacity-75">Untuk tamu yang tidak ada di daftar. Tercatat sebagai tamu baru di laporan.</p>
            <input name="name" required maxLength={120} placeholder="Nama tamu" className="input text-ink" />
            <select name="pax" className="input text-ink" defaultValue="1">
              {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} orang</option>)}
            </select>
            <button className="btn w-full">Catat kehadiran</button>
          </form>
        )}
      </div>
    </div>
  )
}
