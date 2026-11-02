export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
    credentials: 'same-origin',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Terjadi kesalahan')
  return data as T
}

export const rp = (n: number) => 'Rp' + Math.round(n).toLocaleString('id-ID')

export const fmtDate = (s?: string | null) =>
  s ? new Date(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'

export const fmtDateTime = (s?: string | null) =>
  s ? new Date(s).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'

export const EVENT_TYPES: Record<string, string> = {
  pernikahan: 'Pernikahan',
  aqiqah: 'Aqiqah',
  khitanan: 'Khitanan',
  ulang_tahun: 'Ulang tahun',
  wisuda: 'Wisuda',
  gathering: 'Gathering',
}

export const STATUS: Record<string, string> = {
  draft: 'Draf',
  published: 'Terbit',
  finished: 'Selesai',
  archived: 'Arsip',
  suspended: 'Ditangguhkan',
  pending: 'Menunggu bayar',
  paid: 'Lunas',
  cancelled: 'Batal',
  refunded: 'Dikembalikan',
}

export type Pkg = {
  code: string
  name: string
  price: number
  active_days: number
  guest_limit: number | null
  wa_quota: number
  gallery_limit: number | null
  features: Record<string, boolean | string>
}

export type Template = { id: string; name: string; event_types: string[]; tier: string; theme: Record<string, string> }

// Resize in the browser and upload WebP (TPL-05); falls back to JPEG where WebP encoding is missing.
export async function uploadImage(spaceId: string, file: File, maxSide = 1600): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  let blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.82))
  if (!blob || blob.type !== 'image/webp') blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85))
  if (!blob) throw new Error('Gambar tidak bisa diproses')
  const form = new FormData()
  form.append('kind', 'image')
  form.append('file', blob, blob.type === 'image/webp' ? 'foto.webp' : 'foto.jpg')
  return (await api<{ url: string }>(`/v1/spaces/${spaceId}/uploads`, { form })).url
}

export async function uploadFile(spaceId: string, file: File, kind: 'music'): Promise<string> {
  const form = new FormData()
  form.append('kind', kind)
  form.append('file', file)
  return (await api<{ url: string }>(`/v1/spaces/${spaceId}/uploads`, { form })).url
}
