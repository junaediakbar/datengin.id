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

type ConceptWorldId = '' | 'nusantara' | 'sakral' | 'editorial' | 'perayaan' | 'malam'

const CONCEPT_WORLDS: { id: ConceptWorldId; label: string; summary: string }[] = [
  { id: '', label: 'Semua konsep', summary: 'Seluruh medium visual: batik prada, iluminasi mihrab, kertas kapas, potongan kertas 3D, hingga ukiran Art Deco malam.' },
  { id: 'nusantara', label: 'Kriya Nusantara', summary: 'Tekstil batik soga prada emas dan cat air ukiran kayu gebyok Jawa berhias ronce melati.' },
  { id: 'sakral', label: 'Taman & Pelataran', summary: 'Gerbang mihrab zamrud, ubin porselen halaman air mancur, dan herbarium botani hijau sage.' },
  { id: 'editorial', label: 'Editorial & Kampus', summary: 'Tipografi cetak letterpress kontras tinggi, amplop kapas segel lilin, dan arsitektur wisuda.' },
  { id: 'perayaan', label: 'Pesta & Kertas', summary: 'Sampul piringan hitam retro 1970-an dan diorama kertas gunting berlapis 3D penuh warna.' },
  { id: 'malam', label: 'Gala Malam', summary: 'Ukiran garis emas Art Deco di atas kertas arang beludru untuk resepsi dan jamuan malam.' },
]

const TEMPLATE_CONCEPTS: Record<
  string,
  { world: Exclude<ConceptWorldId, ''>; medium: string; motif: string }
> = {
  'Parang Emas': {
    world: 'nusantara',
    medium: 'Batik Soga & Prada Emas',
    motif: 'Lereng parang tulis keraton dengan sapuan serbuk emas dan bunga kantil.',
  },
  'Sekar Jingga': {
    world: 'nusantara',
    medium: 'Cat Air Gebyok & Ronce',
    motif: 'Lengkung kayu ukir Jawa soga tua dengan untaian melati dan cempaka jingga.',
  },
  'Mihrab Zamrud': {
    world: 'sakral',
    medium: 'Iluminasi Girih & Kuningan',
    motif: 'Relung marmer hijau zamrud berpola bintang geometris dan lentera gantung.',
  },
  Zamrud: {
    world: 'sakral',
    medium: 'Guas Ubin Porselen',
    motif: 'Pelataran teduh berlapis keramik zamrud dengan air mancur batu segi delapan.',
  },
  'Sage Botani': {
    world: 'sakral',
    medium: 'Herbarium Cat Air',
    motif: 'Rangkaian ranting eukaliptus sage, pakis, dan mawar kebun di atas kertas alami.',
  },
  'Taman Merak': {
    world: 'sakral',
    medium: 'Lukisan Dinding Chinoiserie',
    motif: 'Air terjun berkabut, pohon berbunga, dan merak bertengger dalam palet hijau sage.',
  },
  'Sampul Editorial': {
    world: 'editorial',
    medium: 'Kolase Letterpress Swiss',
    motif: 'Tangga arsitektural kontras tinggi hitam-putih dengan aksen merah vermilion.',
  },
  'Hening Putih': {
    world: 'editorial',
    medium: 'Kertas Kapas & Segel Lilin',
    motif: 'Amplop tepi sobek alami di atas batu travertine bersama anggrek putih.',
  },
  Toga: {
    world: 'editorial',
    medium: 'Tinta Arsitektur Kampus',
    motif: 'Pilar perpustakaan klasik, topi toga rumbai emas, dan gulungan diploma.',
  },
  'Groovy 70': {
    world: 'perayaan',
    medium: 'Cetak Saring Piringan 70-an',
    motif: 'Sampul vinyl mustard-terakota dengan tiket konser perforasi dan Polaroid.',
  },
  Ceria: {
    world: 'perayaan',
    medium: 'Diorama Kertas Berlapis 3D',
    motif: 'Balon udara kertas terakota, awan berlapis, dan bendera pesta anak.',
  },
  'Senja Malam': {
    world: 'malam',
    medium: 'Ukiran Emas Art Deco',
    motif: 'Lengkungan simetris berlapis emas hangat dan lentera kristal malam hari.',
  },
}

function getConcept(t: Template) {
  return (
    TEMPLATE_CONCEPTS[t.name] ?? {
      world: 'editorial' as const,
      medium: 'Tipografi Cetak',
      motif: `Komposisi undangan dengan huruf ${t.theme.font}.`,
    }
  )
}

function buildDemoUrl(id: string, customTitle: string, customGuest: string) {
  const qs = new URLSearchParams()
  if (customTitle.trim()) qs.set('title', customTitle.trim())
  if (customGuest.trim()) qs.set('guest', customGuest.trim())
  const s = qs.toString()
  return s ? `/demo/${id}?${s}` : `/demo/${id}`
}

function buildUseHref(t: Template, selectedType: string) {
  const qs = new URLSearchParams()
  const ev = selectedType && t.event_types.includes(selectedType) ? selectedType : (t.event_types[0] ?? 'pernikahan')
  qs.set('type', ev)
  if (t.tier === 'standard') qs.set('template', t.id)
  return `/app/baru?${qs.toString()}`
}

type CardViewMode = 'art' | 'ticket' | 'spec'

function TemplatePreviewModal({
  templates,
  activeId,
  customTitle,
  customGuest,
  selectedType,
  onSelect,
  onClose,
}: {
  templates: Template[]
  activeId: string
  customTitle: string
  customGuest: string
  selectedType: string
  onSelect: (id: string) => void
  onClose: () => void
}) {
  const [loadedKey, setLoadedKey] = useState('')
  const closeRef = useRef<HTMLButtonElement>(null)
  const idx = templates.findIndex((t) => t.id === activeId)
  const active = idx >= 0 ? templates[idx] : templates[0]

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

  const demoSrc = buildDemoUrl(active.id, customTitle, customGuest)
  const frameReady = loadedKey === demoSrc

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
            key={demoSrc}
            src={demoSrc}
            title={`Pratinjau mobile template ${active.name}`}
            width={440}
            height={780}
            onLoad={() => setLoadedKey(demoSrc)}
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
            <a href={demoSrc} target="_blank" rel="noopener" className="btn-ghost btn-sm">
              Tab baru
            </a>
            <Link to={buildUseHref(active, selectedType)} className="btn btn-sm">
              Pakai
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

function TemplateCompareModal({
  items,
  customTitle,
  customGuest,
  selectedType,
  onClose,
}: {
  items: [Template, Template]
  customTitle: string
  customGuest: string
  selectedType: string
  onClose: () => void
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const [loaded, setLoaded] = useState<Record<string, boolean>>({})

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

  return (
    <div className="fixed inset-0 z-40 grid place-items-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="tpl-compare-title">
      <div className="fixed inset-0 bg-ink/75" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex h-dvh w-full max-w-5xl flex-col overflow-hidden bg-cream sm:h-[min(880px,calc(100dvh-2rem))] sm:rounded-xl sm:border sm:border-line">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-white px-4 py-2.5">
          <div>
            <h2 id="tpl-compare-title" className="font-display text-lg font-semibold sm:text-xl">
              Bandingkan 2 Konsep Berdampingan
            </h2>
            <p className="text-xs text-muted">Klik tombol buka undangan di masing-masing layar untuk merasakan perbedaannya.</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="btn-ghost btn-sm">
            Tutup perbandingan (Esc)
          </button>
        </div>

        <div className="grid flex-1 gap-4 overflow-y-auto bg-sand p-3 md:grid-cols-2 sm:p-4">
          {items.map((t) => {
            const concept = getConcept(t)
            const src = buildDemoUrl(t.id, customTitle, customGuest)
            return (
              <div key={t.id} className="flex flex-col overflow-hidden rounded-lg border border-line bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-dark">{concept.medium}</p>
                    <h3 className="font-display text-lg font-semibold">{t.name}</h3>
                  </div>
                  <Link to={buildUseHref(t, selectedType)} className="btn btn-sm">
                    Pilih {t.name}
                  </Link>
                </div>
                <div className="relative flex min-h-[540px] flex-1 items-center justify-center bg-cream">
                  {!loaded[src] && (
                    <p role="status" className="pointer-events-none absolute rounded border border-line bg-white px-3 py-1.5 text-xs font-semibold">
                      Memuat {t.name}...
                    </p>
                  )}
                  <iframe
                    src={src}
                    title={`Perbandingan mobile ${t.name}`}
                    width={420}
                    height={680}
                    onLoad={() => setLoaded((prev) => ({ ...prev, [src]: true }))}
                    className="h-full min-h-[540px] w-full max-w-[440px] border-0 bg-white"
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function Templates() {
  const [type, setType] = useState('')
  const [world, setWorld] = useState<ConceptWorldId>('')
  const [stageId, setStageId] = useState<string>('')
  const [stageLoadedKey, setStageLoadedKey] = useState('')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [compareIds, setCompareIds] = useState<string[]>([])
  const [compareOpen, setCompareOpen] = useState(false)
  const [cardModes, setCardModes] = useState<Record<string, CardViewMode>>({})
  const [draftTitle, setDraftTitle] = useState('Rina & Dimas')
  const [draftGuest, setDraftGuest] = useState('Bapak/Ibu Adi Nugroho')
  const [appliedPersonal, setAppliedPersonal] = useState({ title: 'Rina & Dimas', guest: 'Bapak/Ibu Adi Nugroho' })

  const stageRef = useRef<HTMLDivElement>(null)
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const compareBtnRef = useRef<HTMLButtonElement>(null)

  const { data, error, refetch } = useQuery({
    queryKey: ['templates', type],
    queryFn: () => api<Template[]>('/v1/public/templates?event_type=' + type),
  })

  useEffect(() => {
    const id = window.setTimeout(() => {
      setAppliedPersonal({ title: draftTitle, guest: draftGuest })
    }, 350)
    return () => window.clearTimeout(id)
  }, [draftTitle, draftGuest])

  const filtered = (data ?? []).filter((t) => !world || getConcept(t).world === world)

  const allById = new Map((data ?? []).map((t) => [t.id, t]))
  const activeStage =
    filtered.find((t) => t.id === stageId) ??
    filtered.find((t) => t.theme.style) ??
    filtered[0] ??
    (data ?? [])[0]

  const stageConcept = activeStage ? getConcept(activeStage) : null
  const stageSrc = activeStage ? buildDemoUrl(activeStage.id, appliedPersonal.title, appliedPersonal.guest) : ''
  const stageReady = stageSrc !== '' && stageLoadedKey === stageSrc

  const worldCounts: Record<string, number> = { '': data?.length ?? 0 }
  for (const t of data ?? []) {
    const w = getConcept(t).world
    worldCounts[w] = (worldCounts[w] ?? 0) + 1
  }

  const activeWorldMeta = CONCEPT_WORLDS.find((w) => w.id === world) ?? CONCEPT_WORLDS[0]

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 2) return [prev[1], id]
      return [...prev, id]
    })
  }

  const comparePair: [Template, Template] | null =
    compareIds.length === 2 && allById.get(compareIds[0]) && allById.get(compareIds[1])
      ? [allById.get(compareIds[0])!, allById.get(compareIds[1])!]
      : null

  const closePreview = () => {
    const lastId = previewId
    setPreviewId(null)
    if (lastId) {
      requestAnimationFrame(() => triggerRefs.current[lastId]?.focus())
    }
  }

  const closeCompare = () => {
    setCompareOpen(false)
    requestAnimationFrame(() => compareBtnRef.current?.focus())
  }

  const focusStageOnTemplate = (id: string) => {
    setStageId(id)
    stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  return (
    <PublicLayout>
      {data && data.length > 0 && (
        <TemplateFonts fonts={[...new Set(data.map((t) => t.theme.font).filter(Boolean))]} />
      )}

      <section className="border-b border-line bg-sand/70 py-10 md:py-14">
        <div className="mx-auto grid max-w-6xl items-start gap-8 px-4 lg:grid-cols-[1.08fr_420px] lg:grid-rows-[auto_auto] lg:gap-x-12 lg:gap-y-6">
          <div className="order-1 lg:col-start-1 lg:row-start-1">
            <h1 className="text-4xl leading-[1.08] sm:text-5xl">
              Sebelas medium visual, bukan satu cetakan yang diwarnai ulang.
            </h1>
            <p className="mt-4 max-w-xl text-muted">
              Ketik nama acara dan tamu Anda untuk menguji langsung sampul, tipografi, animasi, dan kartu pass QR di panggung ponsel maupun di setiap kartu konsep.
            </p>
          </div>

          <div className="order-3 lg:col-start-1 lg:row-start-2">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                setAppliedPersonal({ title: draftTitle, guest: draftGuest })
              }}
              className="card p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-display text-lg font-semibold">Meja Uji Nama &amp; Tamu</p>
                <button
                  type="button"
                  onClick={() => {
                    const sample = type ? SAMPLE_TITLES[type] : 'Rina & Dimas'
                    setDraftTitle(sample || 'Rina & Dimas')
                    setDraftGuest('Bapak/Ibu Adi Nugroho')
                  }}
                  className="btn-ghost btn-sm"
                >
                  Isi contoh awal
                </button>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label">Judul acara Anda</span>
                  <input
                    className="input"
                    value={draftTitle}
                    maxLength={60}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="Contoh: Rina & Dimas"
                  />
                </label>
                <label className="block">
                  <span className="label">Nama tamu di sampul</span>
                  <input
                    className="input"
                    value={draftGuest}
                    maxLength={60}
                    onChange={(e) => setDraftGuest(e.target.value)}
                    placeholder="Contoh: Bapak/Ibu Adi Nugroho"
                  />
                </label>
              </div>

              {data && data.length > 0 && (
                <div className="mt-4 border-t border-line pt-3.5">
                  <span className="text-xs font-semibold text-muted">Ganti konsep di panggung layar HP:</span>
                  <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Pilih template di panggung uji">
                    {(filtered.length > 0 ? filtered : data).map((t) => {
                      const active = activeStage?.id === t.id
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setStageId(t.id)}
                          aria-pressed={active}
                          className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active ? 'border-ink bg-ink text-cream' : 'border-line bg-cream text-ink hover:border-ink'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="size-3 rounded-full border border-black/25"
                            style={{ background: t.theme.primary }}
                          />
                          {t.name}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </form>

            {activeStage && stageConcept && (
              <div className="card mt-4 p-4 sm:p-5 [--stub-pad:1rem] sm:[--stub-pad:1.25rem]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-brand-dark">{stageConcept.medium}</p>
                    <h2 className="mt-0.5 font-display text-2xl font-semibold">{activeStage.name}</h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {activeStage.theme.style && <Badge tone="stone">Animasi Kustom</Badge>}
                    {activeStage.tier === 'premium' && <Badge tone="brand">Premium</Badge>}
                  </div>
                </div>
                <p className="mt-2 text-sm text-muted">{stageConcept.motif}</p>
                <div className="stub mt-4 flex flex-wrap items-center justify-between gap-2 pt-3.5 [--stub-bg:var(--color-sand)]">
                  <span className="text-xs font-semibold text-muted">
                    Font judul: <strong className="text-ink">{activeStage.theme.font}</strong> · Cocok untuk{' '}
                    {activeStage.event_types.map((e) => EVENT_TYPES[e]).join(', ')}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={stageSrc} target="_blank" rel="noopener" className="btn-ghost btn-sm">
                      Tab penuh
                    </a>
                    <Link to={buildUseHref(activeStage, type)} className="btn btn-sm">
                      Pakai {activeStage.name}
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div ref={stageRef} className="order-2 mx-auto w-full max-w-[420px] lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <div className="overflow-hidden rounded-2xl border-2 border-ink bg-ink p-2 shadow-xl">
              <div className="flex items-center justify-between px-2.5 pb-2 pt-1 text-xs text-cream">
                <span className="font-semibold">
                  {activeStage ? `Panggung HP · ${activeStage.name}` : 'Panggung HP'}
                </span>
                {activeStage && (
                  <button
                    type="button"
                    onClick={() => setPreviewId(activeStage.id)}
                    className="inline-flex min-h-11 items-center rounded px-2.5 font-semibold text-cream underline underline-offset-4 hover:bg-white/10"
                  >
                    Perbesar
                  </button>
                )}
              </div>

              <div className="relative h-[540px] overflow-hidden rounded-xl bg-cream sm:h-[680px]">
                {!activeStage ? (
                  <div className="grid size-full place-items-center p-6 text-center text-sm text-muted">
                    {error ? 'Panggung pratinjau menunggu koneksi.' : 'Memuat panggung pratinjau...'}
                  </div>
                ) : (
                  <>
                    {!stageReady && (
                      <p
                        role="status"
                        className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-md border border-line bg-white px-4 py-2 text-xs font-semibold text-ink"
                      >
                        Memuat {activeStage.name}...
                      </p>
                    )}
                    <iframe
                      key={stageSrc}
                      src={stageSrc}
                      title={`Panggung interaktif ${activeStage.name}`}
                      width={404}
                      height={680}
                      onLoad={() => setStageLoadedKey(stageSrc)}
                      className="size-full border-0 bg-white"
                    />
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-3xl font-semibold">Jelajahi menurut konsep &amp; acara</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">{activeWorldMeta.summary}</p>
          </div>
          {data && (
            <p className="text-sm font-semibold text-muted">
              Menampilkan {filtered.length} dari {data.length} template
            </p>
          )}
        </div>

        <div className="mt-6 grid gap-3 rounded-lg border border-line bg-white p-4">
          <div>
            <span className="text-xs font-semibold text-muted">1. Konsep visual</span>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Saring menurut konsep visual">
              {CONCEPT_WORLDS.map((w) => {
                const count = worldCounts[w.id] ?? 0
                const active = world === w.id
                return (
                  <button
                    key={w.id || 'all'}
                    type="button"
                    onClick={() => setWorld(w.id)}
                    aria-pressed={active}
                    className={active ? 'btn btn-sm' : 'btn-ghost btn-sm'}
                  >
                    {w.label} ({count})
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-line pt-3">
            <span className="text-xs font-semibold text-muted">2. Jenis acara</span>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Saring menurut jenis acara">
              {[['', 'Semua acara'], ...Object.entries(EVENT_TYPES)].map(([k, v]) => (
                <button
                  key={k || 'all-events'}
                  type="button"
                  onClick={() => {
                    setType(k)
                    if (k && SAMPLE_TITLES[k] && draftTitle === 'Rina & Dimas') {
                      setDraftTitle(SAMPLE_TITLES[k])
                    }
                  }}
                  aria-pressed={k === type}
                  className={k === type ? 'btn btn-sm' : 'btn-ghost btn-sm'}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error ? (
          <LoadError what="template" retry={refetch} />
        ) : !data ? (
          <Loading />
        ) : filtered.length === 0 ? (
          <div className="card mt-8 p-8 text-center">
            <p className="font-display text-xl font-semibold">Tidak ada template pada gabungan saringan ini.</p>
            <p className="mt-2 text-sm text-muted">
              Konsep <strong>{activeWorldMeta.label}</strong> belum memiliki pasangan untuk jenis acara yang dipilih.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setWorld('')
                  setType('')
                }}
                className="btn btn-sm"
              >
                Tampilkan semua 11 konsep
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-8 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((t) => {
              const concept = getConcept(t)
              const mode: CardViewMode = cardModes[t.id] ?? 'art'
              const inCompare = compareIds.includes(t.id)
              const onStage = activeStage?.id === t.id
              const firstEvent = (type && t.event_types.includes(type) ? type : t.event_types[0]) ?? 'pernikahan'
              const liveTitle = draftTitle.trim() || SAMPLE_TITLES[firstEvent] || 'Rina & Dimas'
              const liveGuest = draftGuest.trim() || 'Bapak/Ibu Tamu'

              return (
                <article
                  key={t.id}
                  className={`card flex flex-col p-4 transition-colors ${
                    onStage ? 'border-2 border-brand' : 'hover:border-ink'
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-brand-dark">{concept.medium}</span>
                    <div className="flex items-center gap-1">
                      {t.theme.style && <Badge tone="stone">Interaktif</Badge>}
                      {t.tier === 'premium' && <Badge tone="brand">Premium</Badge>}
                    </div>
                  </div>

                  <div className="mb-2.5 grid grid-cols-3 gap-1 rounded-md border border-line bg-cream p-1" role="group" aria-label={`Mode pratinjau kartu ${t.name}`}>
                    {(
                      [
                        ['art', 'Ilustrasi'],
                        ['ticket', 'Kartu Tamu'],
                        ['spec', 'Palet'],
                      ] as const
                    ).map(([mKey, mLabel]) => {
                      const activeMode = mode === mKey
                      return (
                        <button
                          key={mKey}
                          type="button"
                          onClick={() => setCardModes((prev) => ({ ...prev, [t.id]: mKey }))}
                          aria-pressed={activeMode}
                          className={`min-h-11 rounded px-2 text-xs font-semibold transition-colors ${
                            activeMode ? 'bg-ink text-cream' : 'text-ink hover:bg-sand'
                          }`}
                        >
                          {mLabel}
                        </button>
                      )
                    })}
                  </div>

                  {mode === 'art' && (
                    <button
                      type="button"
                      onClick={() => setPreviewId(t.id)}
                      aria-label={`Buka pratinjau penuh ${t.name}`}
                      className="group relative aspect-[3/4] w-full overflow-hidden rounded-md border border-line text-left"
                      style={{ background: t.theme.bg, color: t.theme.text }}
                    >
                      {t.theme.preview && (
                        <img
                          src={t.theme.preview}
                          alt={`Ilustrasi konsep ${concept.medium} untuk template ${t.name}`}
                          width={600}
                          height={800}
                          loading="lazy"
                          className="size-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      )}
                      <div
                        className="absolute inset-x-2.5 bottom-2.5 rounded-md border p-3"
                        style={{
                          background: t.theme.bg,
                          color: t.theme.text,
                          borderColor: `${t.theme.text}40`,
                        }}
                      >
                        <span className="block text-[10px] font-bold uppercase tracking-wider opacity-80">
                          {EVENT_TYPES[firstEvent]}
                        </span>
                        <span
                          style={{ fontFamily: t.theme.font }}
                          className="mt-0.5 block truncate text-xl leading-tight"
                        >
                          {liveTitle}
                        </span>
                        <span className="mt-1 block truncate text-xs opacity-85">
                          Kepada Yth. <strong>{liveGuest}</strong>
                        </span>
                      </div>
                    </button>
                  )}

                  {mode === 'ticket' && (
                    <div
                      className="flex aspect-[3/4] w-full flex-col justify-between rounded-md border p-4"
                      style={{
                        background: t.theme.bg,
                        color: t.theme.text,
                        borderColor: `${t.theme.text}38`,
                      }}
                    >
                      <div>
                        <span className="inline-block rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ borderColor: `${t.theme.text}45` }}>
                          {EVENT_TYPES[firstEvent]}
                        </span>
                        <p style={{ fontFamily: t.theme.font }} className="mt-3 break-words text-3xl leading-tight">
                          {liveTitle}
                        </p>
                        <p className="mt-2 text-xs opacity-80">Sabtu · 09.00 WIB</p>
                      </div>

                      <div className="border-t-2 border-dashed pt-3" style={{ borderColor: `${t.theme.text}40` }}>
                        <p className="text-[11px] uppercase tracking-wider opacity-75">Kepada Yth.</p>
                        <p className="truncate text-base font-bold">{liveGuest}</p>
                        <div className="mt-3 flex items-center justify-between gap-3">
                          <span className="text-xs opacity-80">Pass QR Pribadi · 2 Orang</span>
                          <div className="rounded bg-white p-1.5 text-ink">
                            <QrMark />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {mode === 'spec' && (
                    <div className="flex aspect-[3/4] w-full flex-col justify-between rounded-md border border-line bg-cream p-4 text-ink">
                      <div>
                        <p className="text-xs font-semibold text-muted">Spesimen Huruf Judul</p>
                        <p style={{ fontFamily: t.theme.font }} className="mt-1 text-3xl leading-tight">
                          Aa Bb Rk 27
                        </p>
                        <p className="mt-1 text-xs font-semibold text-brand-dark">{t.theme.font}</p>
                        <p className="mt-3 text-xs leading-relaxed text-muted">{concept.motif}</p>
                      </div>

                      <div className="grid gap-2 border-t border-line pt-3 text-xs">
                        {[
                          ['Kertas Latar', t.theme.bg],
                          ['Tinta Utama', t.theme.text],
                          ['Aksen Merek', t.theme.primary],
                        ].map(([lbl, hex]) => (
                          <div key={lbl} className="flex items-center justify-between gap-2">
                            <span className="text-muted">{lbl}</span>
                            <span className="inline-flex items-center gap-1.5 font-mono font-semibold">
                              <span
                                aria-hidden="true"
                                className="size-4 rounded border border-ink/25"
                                style={{ background: hex }}
                              />
                              {hex}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="mt-3.5">
                    <h3 className="font-display text-xl font-semibold">{t.name}</h3>
                    <p className="mt-1 text-xs text-muted">{concept.motif}</p>
                    <p className="mt-1.5 text-xs font-semibold text-ink/80">
                      Acara: {t.event_types.map((e) => EVENT_TYPES[e]).join(', ')}
                    </p>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-3">
                    <button
                      ref={(el) => {
                        triggerRefs.current[t.id] = el
                      }}
                      type="button"
                      onClick={() => setPreviewId(t.id)}
                      className="btn btn-sm px-3"
                    >
                      Layar penuh
                    </button>
                    <button
                      type="button"
                      onClick={() => focusStageOnTemplate(t.id)}
                      aria-pressed={onStage}
                      className="btn-ghost btn-sm px-3"
                    >
                      {onStage ? 'Di panggung' : 'Uji di atas'}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCompare(t.id)}
                      aria-pressed={inCompare}
                      className={`btn-sm rounded-md border px-3 font-semibold transition-colors ${
                        inCompare
                          ? 'border-ink bg-ink text-cream'
                          : 'border-line bg-cream text-ink hover:border-ink'
                      }`}
                    >
                      {inCompare ? 'Dipilih banding' : '+ Bandingkan'}
                    </button>
                    <Link to={buildUseHref(t, type)} className="btn-ghost btn-sm px-3 text-center">
                      Pakai
                    </Link>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {compareIds.length > 0 && (
        <div
          role="region"
          aria-label="Baki perbandingan template"
          className="fixed bottom-4 left-4 right-4 z-30 mx-auto max-w-2xl rounded-lg border-2 border-ink bg-white p-3 shadow-xl sm:right-auto"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs sm:text-sm">
              <strong className="font-display text-base">
                Bandingkan ({compareIds.length}/2):
              </strong>{' '}
              {compareIds.map((id) => allById.get(id)?.name).filter(Boolean).join(' vs ')}
              {compareIds.length === 1 && <span className="text-muted"> (pilih 1 konsep lagi)</span>}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="btn-ghost btn-sm"
              >
                Reset
              </button>
              <button
                ref={compareBtnRef}
                type="button"
                disabled={compareIds.length < 2}
                onClick={() => setCompareOpen(true)}
                className="btn btn-sm"
              >
                Buka perbandingan
              </button>
            </div>
          </div>
        </div>
      )}

      {previewId && data && (
        <TemplatePreviewModal
          templates={filtered.length > 0 ? filtered : data}
          activeId={previewId}
          customTitle={appliedPersonal.title}
          customGuest={appliedPersonal.guest}
          selectedType={type}
          onSelect={(id) => setPreviewId(id)}
          onClose={closePreview}
        />
      )}

      {compareOpen && comparePair && (
        <TemplateCompareModal
          items={comparePair}
          customTitle={appliedPersonal.title}
          customGuest={appliedPersonal.guest}
          selectedType={type}
          onClose={closeCompare}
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
