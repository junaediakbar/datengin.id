import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { api, rp, EVENT_TYPES, type Pkg, type Template } from '../api'
import { Badge, Loading, PublicLayout } from '../ui'

// The guest funnel is the product's own story, so the page is told in its four stages.
const STAGES = [
  ['Terkirim', 'Setiap tamu mendapat tautan pribadi berisi namanya. Kirim lewat WhatsApp sekali klik.'],
  ['Dibuka', 'Lihat siapa yang sudah membuka undangan dan siapa yang belum.'],
  ['RSVP', 'Tamu menjawab per sesi acara, lengkap dengan jumlah orang. Porsi yang perlu disiapkan jadi jelas.'],
  ['Hadir', 'Petugas memindai QR tamu di pintu masuk. Daftar hadir terisi sendiri.'],
]

const CHECKIN = [
  ['Tanpa sewa alat', 'Pemindai berjalan di browser HP petugas. Cukup tautan dan PIN, tanpa akun dan tanpa aplikasi.'],
  ['Tetap jalan saat sinyal hilang', 'Data tersimpan di HP selama offline, lalu sinkron otomatis begitu sinyal kembali.'],
  ['Mode latihan', 'Coba alurnya bersama petugas sebelum hari H. Data latihan tidak masuk laporan.'],
]

const MORE = [
  ['Kunci tautan per tamu', 'PIN undangan dan kunci satu perangkat agar undangan tidak bocor ke grup lain.'],
  ['Amplop digital langsung ke Anda', 'Rekening atau QRIS milik Anda. datengin.id tidak pernah memegang dana tamu.'],
  ['Semua jenis acara', 'Pernikahan, aqiqah, khitanan, ulang tahun, wisuda, sampai gathering kantor.'],
  ['Harga jelas', 'Sekali bayar per acara. Fitur tercantum lengkap, tanpa biaya tersembunyi.'],
]

// A schematic QR (finder corners only), drawn as an icon of the guest's pass, not a scannable code.
function QrMark() {
  return (
    <svg viewBox="0 0 28 28" width="64" height="64" aria-hidden="true" className="shrink-0 text-ink">
      {[[0, 0], [18, 0], [0, 18]].map(([x, y]) => (
        <g key={`${x}${y}`}>
          <rect x={x + 0.75} y={y + 0.75} width="8.5" height="8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <rect x={x + 3} y={y + 3} width="4" height="4" fill="currentColor" />
        </g>
      ))}
      <path d="M12 2h2v2h-2zM12 6h2v4h-2zM18 12h2v2h-2zM22 12h4v2h-4zM12 14h4v2h-4zM18 18h2v4h-2zM22 20h4v2h-4zM14 22h2v4h-2zM22 24h2v2h-2zM2 12h4v2H2z" fill="currentColor" />
    </svg>
  )
}

export function Home() {
  return (
    <PublicLayout>
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-12 pb-16 md:grid-cols-[1.15fr_1fr] md:pt-20 md:pb-24">
        <div>
          <h1 className="text-[2.6rem] leading-[1.05] sm:text-6xl">
            Tamu yang diundang, <span className="text-brand"><span className="whitespace-nowrap">benar-benar</span> datang.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg text-muted">
            Buat undangan, kirim tautan pribadi lewat WhatsApp, pantau RSVP, lalu jalankan check-in QR dengan HP sendiri. Mulai Rp199.000 sekali bayar per acara.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/daftar" className="btn">Coba gratis 7 hari</Link>
            <Link to="/template" className="btn-ghost">Lihat template</Link>
          </div>
        </div>

        <figure className="mx-auto w-full max-w-sm">
          <div className="card px-6 pt-6 pb-5 [--stub-pad:1.5rem] md:rotate-[1.5deg]">
            <p className="text-xs font-semibold text-muted">Undangan pernikahan</p>
            <p className="mt-2 font-display text-4xl leading-tight">Rina &amp; Dimas</p>
            <p className="mt-1 text-sm text-muted">Akad 08.00 · Resepsi 11.00</p>
            <p className="mt-6 text-sm text-muted">Kepada Yth.</p>
            <p className="text-lg font-semibold">Bapak/Ibu [Nama Tamu]</p>
            <div className="stub mt-6 flex items-center justify-between gap-4 pt-5">
              <div>
                <p className="font-semibold">QR check-in pribadi</p>
                <p className="mt-0.5 text-sm text-muted">Ditunjukkan di meja penerima tamu.</p>
              </div>
              <QrMark />
            </div>
          </div>
          <figcaption className="mt-4 text-center text-xs text-muted">Contoh tampilan. Setiap tamu menerima undangan atas namanya sendiri.</figcaption>
        </figure>
      </section>

      <section className="border-y border-line bg-white py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-4">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-semibold md:text-4xl">Dari terkirim sampai hadir</h2>
            <p className="mt-3 text-muted">
              Undangan biasa berhenti di terkirim. datengin.id mengikuti setiap tamu hingga ia tiba di meja penerima tamu, dan Anda melihat angkanya per sesi acara.
            </p>
          </div>
          <ol className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {STAGES.map(([t, d], i) => (
              <li key={t} className={`border-t-2 pt-4 ${i === STAGES.length - 1 ? 'border-brand' : 'border-line'}`}>
                <h3 className={`font-display text-2xl font-semibold ${i === STAGES.length - 1 ? 'text-brand' : ''}`}>{t}</h3>
                <p className="mt-2 text-sm text-muted">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-sand py-16 md:py-24">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 md:grid-cols-[1fr_1.1fr] md:gap-16">
          <div>
            <h2 className="font-display text-3xl font-semibold md:text-4xl">Hari H, meja penerima tamu cukup pakai HP.</h2>
            <p className="mt-4 text-muted">
              Petugas membuka tautan pemindai di HP masing-masing, memasukkan PIN, lalu memindai QR di undangan tamu. Anda melihat siapa yang sudah datang tanpa menghitung buku tamu.
            </p>
            <p className="mt-6 text-sm">
              Termasuk di paket Hadir.{' '}
              <Link to="/harga" className="font-semibold text-brand-dark underline underline-offset-4 hover:text-ink">Bandingkan paket</Link>
            </p>
          </div>
          <dl className="divide-y divide-line border-y border-line">
            {CHECKIN.map(([t, d]) => (
              <div key={t} className="py-5">
                <dt className="font-semibold">{t}</dt>
                <dd className="mt-1 text-sm text-muted">{d}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 md:py-20">
        <h2 className="font-display text-2xl font-semibold md:text-3xl">Yang juga Anda dapat</h2>
        <dl className="mt-8 grid gap-x-12 sm:grid-cols-2">
          {MORE.map(([t, d]) => (
            <div key={t} className="border-t border-line py-5">
              <dt className="font-semibold">{t}</dt>
              <dd className="mt-1 text-sm text-muted">{d}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="px-4">
        <div className="card mx-auto max-w-2xl px-6 pt-8 pb-6 text-center [--stub-pad:1.5rem] md:px-10 md:[--stub-pad:2.5rem]">
          <h2 className="font-display text-3xl font-semibold">Coba dulu, terbitkan saat siap.</h2>
          <p className="mx-auto mt-3 max-w-md text-muted">Buat undangan, atur tamu, dan lihat pratinjaunya selama 7 hari tanpa bayar.</p>
          <div className="stub mt-8 flex flex-wrap justify-center gap-3 pt-6">
            <Link to="/daftar" className="btn">Buat undangan gratis</Link>
            <Link to="/harga" className="btn-ghost">Lihat harga</Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  )
}

function LoadError({ what, retry }: { what: string; retry: () => void }) {
  return (
    <div role="alert" className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
      Gagal memuat {what}. Periksa koneksi internet Anda.
      <button onClick={retry} className="btn-ghost btn-sm">Coba lagi</button>
    </div>
  )
}

// Loads each template's own display font so the preview card shows the typeface the guest will see.
function TemplateFonts({ fonts }: { fonts: string[] }) {
  if (!fonts.length) return null
  const q = fonts.map((f) => 'family=' + f.replace(/ /g, '+')).join('&')
  // No `precedence`: React would suspend the page until Google Fonts answers.
  return <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${q}&display=swap`} />
}

const SAMPLE_TITLES: Record<string, string> = {
  pernikahan: 'Rina & Dimas',
  aqiqah: 'Aqiqah Aisyah',
  khitanan: 'Khitanan Arka',
  ulang_tahun: "Raka's 30th!",
  wisuda: 'Syukuran Wisuda Nadia',
  gathering: 'Gathering Tim 2027',
}

function TemplatePreviewModal({
  templates,
  activeId,
  onSelect,
  onClose,
}: {
  templates: Template[]
  activeId: string
  onSelect: (id: string) => void
  onClose: () => void
}) {
  const [loadedId, setLoadedId] = useState('')
  const closeRef = useRef<HTMLButtonElement>(null)
  const idx = templates.findIndex((t) => t.id === activeId)
  const active = idx >= 0 ? templates[idx] : templates[0]
  const frameReady = loadedId === active?.id

  useEffect(() => {
    closeRef.current?.focus()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  if (!active) return null

  const step = (delta: number) => {
    const next = templates[(idx + delta + templates.length) % templates.length]
    if (next) onSelect(next.id)
  }

  return (
    <div className="fixed inset-0 z-40 grid place-items-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="tpl-modal-title">
      <div className="fixed inset-0 bg-ink/75" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex h-dvh w-full max-w-[460px] flex-col overflow-hidden bg-cream sm:h-[min(860px,calc(100dvh-2rem))] sm:rounded-xl sm:border sm:border-line">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-white px-3.5 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h2 id="tpl-modal-title" className="truncate font-display text-lg font-semibold">{active.name}</h2>
            {active.tier === 'premium' && <Badge tone="brand">Premium</Badge>}
            {active.theme.style && <Badge tone="stone">Interaktif</Badge>}
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="btn-ghost btn-sm shrink-0">
            Tutup (Esc)
          </button>
        </div>

        <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-sand">
          {!frameReady && (
            <p role="status" className="pointer-events-none absolute rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink">
              Memuat pratinjau {active.name}...
            </p>
          )}
          <iframe
            key={active.id}
            src={`/demo/${active.id}`}
            title={`Pratinjau mobile template ${active.name}`}
            width={440}
            height={780}
            onLoad={() => setLoadedId(active.id)}
            className="size-full border-0 bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-white px-3.5 py-2">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => step(-1)} className="btn-ghost btn-sm" disabled={templates.length < 2}>
              Sebelumnya
            </button>
            <button type="button" onClick={() => step(1)} className="btn-ghost btn-sm" disabled={templates.length < 2}>
              Berikutnya
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <a href={`/demo/${active.id}`} target="_blank" rel="noopener" className="btn-ghost btn-sm">
              Tab baru
            </a>
            <Link to="/daftar" className="btn btn-sm">
              Pakai
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Templates() {
  const [type, setType] = useState('')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const { data, error, refetch } = useQuery({ queryKey: ['templates', type], queryFn: () => api<Template[]>('/v1/public/templates?event_type=' + type) })

  const closePreview = () => {
    const lastId = previewId
    setPreviewId(null)
    if (lastId) {
      requestAnimationFrame(() => triggerRefs.current[lastId]?.focus())
    }
  }

  return (
    <PublicLayout>
      <section className="mx-auto max-w-6xl px-4 py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-4xl">Template undangan</h1>
            <p className="mt-3 max-w-2xl text-muted">
              Uji langsung animasi, pembuka sampul, dan simulasi RSVP tanpa login. Semua template bisa diatur warna, font, dan urutan bagiannya.
            </p>
          </div>
          {data && data.length > 0 && <p className="text-sm font-semibold text-muted">{data.length} pilihan tersedia</p>}
        </div>

        <div className="mt-8 flex flex-wrap gap-2" role="group" aria-label="Saring menurut jenis acara">
          {[['', 'Semua'], ...Object.entries(EVENT_TYPES)].map(([k, v]) => (
            <button key={k} type="button" onClick={() => setType(k)} aria-pressed={k === type} className={k === type ? 'btn btn-sm' : 'btn-ghost btn-sm'}>
              {v}
            </button>
          ))}
        </div>

        {error ? <LoadError what="template" retry={refetch} /> : !data ? <Loading /> : data.length === 0 ? (
          <p className="py-10 text-muted">Belum ada template untuk jenis acara ini. Pilih "Semua" untuk melihat template lain.</p>
        ) : (
          <div className="mt-8 grid gap-x-5 gap-y-8 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            <TemplateFonts fonts={[...new Set(data.map((t) => t.theme.font).filter(Boolean))]} />
            {data.map((t) => {
              const firstEvent = t.event_types[0] ?? 'pernikahan'
              const sampleTitle = SAMPLE_TITLES[firstEvent] ?? 'Rina & Dimas'
              return (
                <article key={t.id} className="card flex flex-col p-3.5 transition-colors hover:border-ink">
                  <button
                    type="button"
                    onClick={() => setPreviewId(t.id)}
                    aria-label={`Buka pratinjau mobile ${t.name}`}
                    className="group relative grid aspect-[3/4] w-full place-items-center overflow-hidden rounded-md border border-line text-left"
                    style={{ background: t.theme.bg, color: t.theme.text }}
                  >
                    {t.theme.preview ? (
                      <img
                        src={t.theme.preview}
                        alt={`Pratinjau template ${t.name}`}
                        width={600}
                        height={800}
                        loading="lazy"
                        className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-[78%] w-[82%] flex-col justify-between rounded border px-4 py-4" style={{ borderColor: `${t.theme.text}33` }}>
                        <span className="text-[11px] font-semibold tracking-wider uppercase opacity-80">{EVENT_TYPES[firstEvent]}</span>
                        <span style={{ fontFamily: t.theme.font, color: t.theme.primary }} className="my-2 block text-2xl leading-tight">
                          {sampleTitle}
                        </span>
                        <span className="block border-t border-dashed pt-2 text-xs opacity-75" style={{ borderColor: `${t.theme.text}40` }}>
                          Font {t.theme.font}
                        </span>
                      </div>
                    )}
                  </button>

                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-1.5">
                    <h2 className="text-base font-semibold">{t.name}</h2>
                    <div className="flex items-center gap-1">
                      {t.theme.style && <Badge tone="stone">Interaktif</Badge>}
                      {t.tier === 'premium' && <Badge tone="brand">Premium</Badge>}
                    </div>
                  </div>

                  <p className="mt-1 flex-1 text-xs text-muted">{t.event_types.map((e) => EVENT_TYPES[e]).join(', ')}</p>

                  <div className="mt-3.5 flex items-center gap-2 border-t border-line pt-3">
                    <button
                      ref={(el) => {
                        triggerRefs.current[t.id] = el
                      }}
                      type="button"
                      onClick={() => setPreviewId(t.id)}
                      className="btn btn-sm flex-1 px-3"
                    >
                      Pratinjau
                    </button>
                    <a href={`/demo/${t.id}`} target="_blank" rel="noopener" className="btn-ghost btn-sm px-3">
                      Buka
                    </a>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {previewId && data && (
        <TemplatePreviewModal
          templates={data}
          activeId={previewId}
          onSelect={(id) => setPreviewId(id)}
          onClose={closePreview}
        />
      )}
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
  const { data, error, refetch } = useQuery({ queryKey: ['packages'], queryFn: () => api<Pkg[]>('/v1/public/packages') })
  return (
    <PublicLayout>
      <section className="mx-auto max-w-6xl px-4 py-12">
        <h1 className="text-4xl">Harga sekali bayar per acara</h1>
        <p className="mt-3 max-w-2xl text-muted">Satu invitation space = satu acara. Tanpa langganan, tanpa biaya tersembunyi untuk fitur dasar.</p>
        {error ? <LoadError what="daftar paket" retry={refetch} /> : !data ? <Loading /> : data.length === 0 ? (
          <p className="py-10 text-muted">Paket sedang diperbarui. Hubungi kami lewat halaman Kontak untuk harga terbaru.</p>
        ) : (
          <div className="mt-10 grid gap-4 md:grid-cols-[repeat(auto-fit,minmax(16rem,1fr))]">
            {data.map((p) => (
              <div key={p.code} className="card flex flex-col p-6">
                <h2 className="text-lg font-semibold">{p.name}</h2>
                <p className="mt-1 font-display text-4xl font-semibold">{p.price ? rp(p.price) : 'Gratis'}</p>
                <dl className="mt-6 flex-1 text-sm">
                  {FEATURE_ROWS.map(([label, fn]) => (
                    <div key={label} className="flex justify-between gap-3 border-t border-line py-2">
                      <dt className="text-muted">{label}</dt>
                      <dd className="text-right font-semibold">{fn(p)}</dd>
                    </div>
                  ))}
                </dl>
                <Link to="/daftar" className={p.price ? 'btn-ghost mt-6' : 'btn mt-6'}>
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
  const { data, error, refetch } = useQuery({ queryKey: ['faqs'], queryFn: () => api<{ id: string; question: string; answer: string }[]>('/v1/public/faqs') })
  return (
    <PublicLayout>
      <section className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-4xl">Pertanyaan umum</h1>
        {error ? <LoadError what="pertanyaan" retry={refetch} /> : !data ? <Loading /> : data.length === 0 ? (
          <p className="py-10 text-muted">Belum ada pertanyaan yang dicatat. Tanyakan langsung lewat halaman <Link className="text-brand underline" to="/kontak">Kontak</Link>.</p>
        ) : (
          <div className="mt-8 border-b border-line">
            {data.map((f) => (
              <details key={f.id} className="group border-t border-line">
                <summary className="flex min-h-14 items-center justify-between gap-4 py-3 font-semibold underline-offset-4 hover:text-brand hover:underline [&::-webkit-details-marker]:hidden">
                  {f.question}
                  <span aria-hidden="true" className="inline-block text-xl font-normal text-muted transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="pb-5 whitespace-pre-line text-muted">{f.answer}</p>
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
      <section className="mx-auto max-w-3xl px-4 py-12">
        {error ? <p>Halaman tidak ditemukan.</p> : !data ? <Loading /> : (
          <>
            <h1 className="text-4xl">{data.title}</h1>
            <div className="mt-6 whitespace-pre-line leading-relaxed">{data.body}</div>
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
      <section className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-4xl">Kontak</h1>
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
