import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { api, rp, EVENT_TYPES, type Pkg, type Template } from '../api'
import { Badge, Loading, PublicLayout } from '../ui'

const STEPS = [
  ['Buat undangan', 'Pilih jenis acara dan template, isi nama, tanggal, dan lokasi. Pratinjau langsung di HP.'],
  ['Kirim ke tamu', 'Setiap tamu mendapat tautan pribadi berisi namanya. Kirim lewat WhatsApp sekali klik.'],
  ['Pantau yang datang', 'Lihat siapa yang sudah membuka, menjawab RSVP, dan berapa porsi yang perlu disiapkan.'],
  ['Check-in di hari H', 'Petugas memindai QR tamu dengan HP sendiri. Tetap jalan walau sinyal gedung hilang.'],
]

const BENEFITS = [
  ['Funnel tamu', 'Terkirim → dibuka → RSVP → hadir, per sesi acara. Anda tahu angkanya, bukan menebak.'],
  ['QR check-in tanpa sewa alat', 'Pemindai berjalan di HP petugas dan menyimpan data saat offline, lalu sinkron otomatis.'],
  ['Kunci tautan per tamu', 'PIN undangan dan kunci satu perangkat agar undangan tidak bocor ke grup lain.'],
  ['Amplop digital langsung ke Anda', 'Rekening atau QRIS milik Anda. datengin.id tidak pernah memegang dana tamu.'],
  ['Semua jenis acara', 'Pernikahan, aqiqah, khitanan, ulang tahun, wisuda, sampai gathering kantor.'],
  ['Harga jelas', 'Sekali bayar per acara. Fitur tercantum lengkap, tanpa biaya tersembunyi.'],
]

export function Home() {
  return (
    <PublicLayout>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 md:grid-cols-2 md:py-20">
        <div>
          <Badge tone="brand">Undangan digital untuk semua acara</Badge>
          <h1 className="mt-4 text-4xl leading-tight font-extrabold md:text-5xl">
            Tamu yang diundang, <span className="text-brand">benar-benar datang.</span>
          </h1>
          <p className="mt-4 text-lg text-muted">
            Buat undangan, kirim ke tamu lewat WhatsApp, pantau RSVP, dan jalankan check-in QR dengan HP sendiri. Mulai Rp199.000 sekali bayar.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/daftar" className="btn">Coba gratis</Link>
            <Link to="/template" className="btn-ghost">Lihat template</Link>
          </div>
        </div>
        <div className="card mx-auto w-full max-w-sm">
          <p className="text-sm font-semibold text-muted">Contoh funnel tamu</p>
          {[
            ['Terkirim', 240, 100],
            ['Dibuka', 212, 88],
            ['Menjawab RSVP', 168, 70],
            ['Hadir', 151, 63],
          ].map(([l, n, p]) => (
            <div key={l} className="mt-4">
              <div className="flex justify-between text-sm">
                <span>{l}</span>
                <b>{n}</b>
              </div>
              <div className="mt-1 h-2.5 rounded-full bg-stone-100">
                <div className="h-2.5 rounded-full bg-brand" style={{ width: `${p}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white py-14">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-2xl font-bold">Cara kerja</h2>
          <ol className="mt-6 grid gap-4 md:grid-cols-4">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="rounded-2xl border border-stone-200 p-5">
                <span className="grid size-8 place-items-center rounded-full bg-brand-soft font-bold text-brand-dark">{i + 1}</span>
                <h3 className="mt-3 font-semibold">{t}</h3>
                <p className="mt-1 text-sm text-muted">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-2xl font-bold">Kenapa datengin.id</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {BENEFITS.map(([t, d]) => (
            <div key={t} className="card">
              <h3 className="font-semibold">{t}</h3>
              <p className="mt-1 text-sm text-muted">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 rounded-2xl bg-brand p-8 text-white">
          <h2 className="text-2xl font-bold">QR check-in mulai Rp399.000, tanpa menyewa alat.</h2>
          <p className="mt-2 opacity-90">Coba gratis 7 hari, terbitkan saat Anda siap.</p>
          <Link to="/daftar" className="mt-5 inline-flex min-h-11 items-center rounded-full bg-white px-5 font-semibold text-brand">
            Mulai sekarang
          </Link>
        </div>
      </section>
    </PublicLayout>
  )
}

export function Templates() {
  const [type, setType] = useState('')
  const { data } = useQuery({ queryKey: ['templates', type], queryFn: () => api<Template[]>('/v1/public/templates?event_type=' + type) })
  return (
    <PublicLayout>
      <section className="mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-bold">Template undangan</h1>
        <p className="mt-2 text-muted">Pratinjau langsung tanpa login. Semua template bisa diatur warna, font, dan urutan bagiannya.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {[['', 'Semua'], ...Object.entries(EVENT_TYPES)].map(([k, v]) => (
            <button key={k} onClick={() => setType(k)} className={k === type ? 'btn btn-sm' : 'btn-ghost btn-sm'}>
              {v}
            </button>
          ))}
        </div>
        {!data ? <Loading /> : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.map((t) => (
              <a key={t.id} href={`/demo/${t.id}`} target="_blank" rel="noopener" className="card block transition hover:border-brand">
                <div className="grid h-40 place-items-center rounded-xl" style={{ background: t.theme.bg, color: t.theme.text }}>
                  <span style={{ fontFamily: t.theme.font, color: t.theme.primary }} className="text-3xl">Rina &amp; Dimas</span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <h3 className="font-semibold">{t.name}</h3>
                  {t.tier === 'premium' && <Badge tone="brand">Premium</Badge>}
                </div>
                <p className="text-sm text-muted">{t.event_types.map((e) => EVENT_TYPES[e]).join(', ')}</p>
              </a>
            ))}
          </div>
        )}
      </section>
    </PublicLayout>
  )
}

const FEATURE_ROWS: [string, (p: Pkg) => string][] = [
  ['Masa aktif', (p) => (p.active_days >= 365 ? `${Math.round(p.active_days / 30.4)} bulan` : `${p.active_days} hari`)],
  ['Tamu dan kirim manual WA', (p) => (p.guest_limit ? `${p.guest_limit} tamu` : 'Tanpa batas')],
  ['Sesi acara, RSVP, nama tamu', () => 'Ya'],
  ['Foto galeri', (p) => (p.gallery_limit == null ? 'Tanpa batas' : String(p.gallery_limit))],
  ['Co-admin', (p) => (p.features.coadmin ? '2 akun' : '-')],
  ['Amplop digital dan PIN undangan', (p) => (p.features.gift ? 'Ya' : '-')],
  ['QR check-in offline', (p) => (p.features.checkin ? 'Ya' : '-')],
  ['Template premium', (p) => (p.features.premium ? 'Ya' : '-')],
  ['Tanda merek datengin.id', (p) => ({ full: 'Ada', small: 'Kecil', none: 'Dapat dihapus' } as Record<string, string>)[String(p.features.watermark)] ?? '-'],
]

export function Pricing() {
  const { data } = useQuery({ queryKey: ['packages'], queryFn: () => api<Pkg[]>('/v1/public/packages') })
  return (
    <PublicLayout>
      <section className="mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-bold">Harga sekali bayar per acara</h1>
        <p className="mt-2 text-muted">Satu invitation space = satu acara. Tanpa langganan, tanpa biaya tersembunyi untuk fitur dasar.</p>
        {!data ? <Loading /> : (
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {data.map((p) => (
              <div key={p.code} className={`card flex flex-col ${p.code === 'hadir' ? 'border-2 border-brand' : ''}`}>
                {p.code === 'hadir' && <Badge tone="brand">Paling banyak dipilih</Badge>}
                <h2 className="mt-2 text-xl font-bold">{p.name}</h2>
                <p className="mt-1 text-3xl font-extrabold">{p.price ? rp(p.price) : 'Gratis'}</p>
                <ul className="mt-4 flex-1 space-y-2 text-sm">
                  {FEATURE_ROWS.map(([label, fn]) => (
                    <li key={label} className="flex justify-between gap-2 border-b border-stone-100 pb-1">
                      <span className="text-muted">{label}</span>
                      <b className="text-right">{fn(p)}</b>
                    </li>
                  ))}
                </ul>
                <Link to="/daftar" className={p.code === 'hadir' ? 'btn mt-5' : 'btn-ghost mt-5'}>
                  {p.price ? 'Pilih ' + p.name : 'Coba gratis'}
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>
    </PublicLayout>
  )
}

export function FAQ() {
  const { data } = useQuery({ queryKey: ['faqs'], queryFn: () => api<{ id: string; question: string; answer: string }[]>('/v1/public/faqs') })
  return (
    <PublicLayout>
      <section className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-bold">Pertanyaan umum</h1>
        {!data ? <Loading /> : (
          <div className="mt-6 space-y-3">
            {data.map((f) => (
              <details key={f.id} className="card">
                <summary className="cursor-pointer font-semibold">{f.question}</summary>
                <p className="mt-2 whitespace-pre-line text-muted">{f.answer}</p>
              </details>
            ))}
          </div>
        )}
      </section>
    </PublicLayout>
  )
}

export function Legal() {
  const { slug } = useParams()
  const { data, error } = useQuery({ queryKey: ['page', slug], queryFn: () => api<{ title: string; body: string }>('/v1/public/pages/' + slug) })
  return (
    <PublicLayout>
      <section className="mx-auto max-w-3xl px-4 py-10">
        {error ? <p>Halaman tidak ditemukan.</p> : !data ? <Loading /> : (
          <>
            <h1 className="text-3xl font-bold">{data.title}</h1>
            <div className="mt-6 whitespace-pre-line">{data.body}</div>
          </>
        )}
      </section>
    </PublicLayout>
  )
}

export function Contact() {
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: () => api<{ contact_wa: string }>('/v1/public/config') })
  return (
    <PublicLayout>
      <section className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-bold">Kontak</h1>
        <p className="mt-4 text-muted">Tim kami membantu lewat chat WhatsApp pukul 09.00–21.00 WIB, dengan jalur darurat di hari acara.</p>
        {cfg?.contact_wa ? (
          <a className="btn mt-6" href={`https://wa.me/${cfg.contact_wa}`} target="_blank" rel="noopener">Chat WhatsApp</a>
        ) : (
          <p className="mt-6 text-muted">Nomor kontak belum diatur.</p>
        )}
      </section>
    </PublicLayout>
  )
}
