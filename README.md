# datengin.id

Undangan digital self-service (PRD: "PRD datengin.id — Platform Undangan Digital"). Irisan 1 + QR check-in.

- `api/` — Go + Gin + pgx. Satu binary: REST API `/v1`, guest view server-rendered `/u/:slug` (OG tag untuk pratinjau WhatsApp), dan file SPA.
- `web/` — React + TypeScript + Vite + Tailwind: situs publik, dashboard klien, panel admin (`/admin`), pemindai PWA (`/checkin/:key`).

## Jalankan lokal

```bash
docker run -d --name dtg-db -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=datengin -p 5432:5432 postgres:17-alpine
cd api && DATABASE_URL=postgres://postgres:dev@localhost:5432/datengin?sslmode=disable \
  APP_SECRET=$(openssl rand -hex 32) ADMIN_EMAIL=admin@local.test ADMIN_PASSWORD=admin-local-123 go run ./cmd/server
cd web && npm install && npm run dev   # http://localhost:5173, proxy ke :8080
```

Test integrasi (butuh Postgres kosong):

```bash
cd api && TEST_DATABASE_URL=postgres://postgres:dev@localhost:5432/datengin_test?sslmode=disable go test -p 1 ./...
```

## Produksi (VPS 165.101.18.115)

- Kode di `/opt/datengin`, rahasia di `/opt/datengin/.env` (chmod 600, tidak di-commit).
- `docker compose up -d --build` menjalankan `db`, `app` (127.0.0.1:8090), dan `backup` (pg_dump harian, simpan 14 hari di volume `backups`).
- TLS oleh Caddy host yang sudah ada: blok `165-101-18-115.sslip.io` di `/etc/caddy/Caddyfile` (cadangan: `Caddyfile.bak-datengin-20261102`).
- Migrasi berjalan otomatis saat app start.

Deploy ulang dari mesin lokal:

```bash
git archive --format=tar HEAD | ssh root@165.101.18.115 "tar -x -C /opt/datengin && cd /opt/datengin && docker compose up -d --build"
```

Admin pertama dibuat dari `ADMIN_EMAIL`/`ADMIN_PASSWORD` di `.env`; 2FA (TOTP) wajib diaktifkan saat login pertama.

## Vercel + Neon (lingkungan uji)

Server Go yang sama berjalan lewat Go Framework Preset Vercel (beta). Konfigurasinya di [`api/vercel.json`](api/vercel.json): build SPA, embed ke binary (`-tags vercel`), dan cron harian `/v1/internal/maintenance` pukul 02:00 WIB.

- Project Vercel: impor repo ini dengan **Root Directory = `api`** dan biarkan "Include files outside the root directory" aktif (build butuh `../web`). Branch produksi `main`; `development` dan branch lain jadi preview. Function berjalan di `sin1`, dekat Neon `ap-southeast-1`.
- Storage: buat Blob store dengan akses **public** lalu hubungkan ke project. Ini mengisi `BLOB_READ_WRITE_TOKEN`.
- Env var (Production dan Preview): `DATABASE_URL` (string Neon **langsung**, tanpa `-pooler`, dipakai untuk migrasi), `DATABASE_URL_POOLED` (string `-pooler`), `APP_SECRET` (≥32 karakter acak), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `BASE_URL` (URL deployment), `COOKIE_SECURE=true`, `CRON_SECRET` (≥16 karakter acak), `CONTACT_WA`.
- Migrasi berjalan saat instance mulai, sama seperti di VPS. Preview dan produksi memakai database Neon yang sama, jadi migrasi dari branch preview ikut mengenai produksi. Pakai branch Neon terpisah untuk preview kalau itu jadi masalah.
- Batas Hobby: cron hanya sekali sehari (status acara dan penghapusan nomor HP bisa telat sampai 24 jam). Paket Hobby juga hanya untuk non-komersial.
- Batas upload musik 4 MB karena body request function Vercel maksimal 4,5 MB.

## Template kustom

Lima template bergaya (Parang Emas, Sage Botani, Mihrab Zamrud, Groovy 70, Sampul Editorial) membawa HTML/CSS/JS dan animasinya sendiri di `api/internal/app/views/templates/`, di-seed otomatis ke database saat start, dan bisa diedit lewat menu **Template → Aset** di panel admin. Template lain bisa membawa aset sendiri dengan cara yang sama. Kontrak data, helper, id runtime, dan batasnya ada di [`docs/template-assets.md`](docs/template-assets.md). Template tanpa aset tetap memakai layout bawaan.

## Belum dibangun (butuh layanan luar atau rilis berikutnya)

| Fitur | Kebutuhan |
|---|---|
| Pembayaran online (PAY-02) | Akun Midtrans. Sementara: admin konfirmasi manual di `/admin/pesanan` |
| Blast WA, pengingat, status kirim (MSG-02..05) | WhatsApp Cloud API + template disetujui Meta |
| Verifikasi email, OTP ganti nomor/rekening (ACC-01/02, GFT-04) | SMTP atau kanal OTP. Sementara: ganti rekening wajib kata sandi + dicatat di log audit |
| Login Google, Turnstile | Client ID Google, site key Cloudflare |
| Domain `*.datengin.id` | DNS ke VPS + token DNS untuk sertifikat wildcard |
| Blog, i18n, layar sapa, Datang-o-meter, denah meja, co-admin "masuk sebagai klien" | Rilis V1 |
