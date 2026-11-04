# Template undangan kustom

Satu template undangan bisa membawa **HTML, CSS, dan JS-nya sendiri**, termasuk animasi.
Data tamu, RSVP, ucapan, hadiah, hitung mundur, dan musik tetap ditangani satu runtime
bersama, jadi template baru tidak perlu menulis ulang logika itu.

Aset disimpan di tabel `template_assets` (migration `0003`): satu baris per template.

| Kolom | Arti |
|---|---|
| `html` | potongan HTML yang dirender sebagai isi `<body>` |
| `css` | CSS yang ditempel setelah style dasar halaman |
| `js` | JS yang dijalankan setelah runtime bersama |

Kalau `html` kosong, template memakai layout bawaan (`views/invite.html`) dan hanya warna,
font, serta preset `style` yang berlaku. Jadi 11 template lama tetap jalan tanpa perubahan.

## Template bawaan

Lima template bergaya sudah dikirim sebagai aset terpisah di
`api/internal/app/views/templates/<slug>/` (`body.html`, `style.css`, `script.js`):

| Template | Direktori | Animasi khas |
|---|---|---|
| Parang Emas | `parang-emas/` | kilau emas, pita parang parallax, mask wipe, debu emas |
| Sage Botani | `sage-botani/` | daun bergoyang, parallax ringan, tangkai tumbuh, kelopak jatuh |
| Mihrab Zamrud | `mihrab-zamrud/` | pola girih berputar lambat, kilau arch, arch clip-path, bintang berkelip |
| Groovy 70 | `groovy-70/` | sunburst berputar, pita marquee, daisy mengambang, vinyl berputar, kartu tiket |
| Sampul Editorial | `sampul-editorial/` | masthead kinetik, pita dua arah, mask-wipe foto, countdown editorial |
| Taman Merak (premium) | `taman-merak/` | lanskap chinoiserie, video air terjun loop, pohon merak membuka, arch terbuka dengan mask, kartu rekening; tombol "Jeda gerak" |
| Kelir Kencana (premium) | `kelir-kencana/` | kain kawung digulung ke atas, fajar menyingsing, video loop asap gunung & kabut, lapisan lanskap naik seperti pop-up book lalu tenggelam saat scroll (CSS scroll timeline), monogram digambar garis, foto dibuka seperti jendela krepyak, kartu jadwal terbentang, countdown flip, lentera melayang; tombol "Jeda gerak" |
| Gapura Kamboja (premium) | `gapura-kamboja/` | gapura candi bentar terbelah membuka, senja terangkat dari sawah terasering, video loop kabut & nyiur, bingkai kamboja naik lalu tenggelam saat scroll (CSS scroll timeline), foto naik ke bingkai lengkung, kartu jadwal terbuka dari tengah seperti gapura, kamboja berguguran; tombol "Jeda gerak" |
| Songket Gadang (premium) | `songket-gadang/` | pintu ukiran rumah gadang berayun membuka pada engselnya, lembah Ngarai terang dari bayangan, video loop kabut lembah, bingkai melati & daun sirih naik lalu tenggelam saat scroll (CSS scroll timeline), pita pucuk rebung songket di tiap panel, kartu jadwal beratap gonjong terurai dari atas seperti kain digantung, bintang songket emas melayang turun; tombol "Jeda gerak" |

Aset ini di-embed ke binary dan **di-seed satu kali** ke `template_assets` saat server
start (dicatat di `template_view_seeds`). Setelah itu admin bebas mengeditnya:

- Edit dari panel admin selalu menang; seed tidak menimpa editan.
- **Kosongkan aset** bersifat permanen: seed tidak akan mengembalikannya saat restart,
  dan undangan kembali ke layout klasik (`views/invite.html`) dengan preset theme.
- Untuk memulihkan desain bawaan: hapus baris `template_assets` **dan**
  `template_view_seeds` untuk template itu, lalu restart server.
- Enam template dasar (Sekar Jingga, Hening Putih, Zamrud, Ceria, Toga, Senja Malam)
  tidak punya aset dan tetap memakai layout klasik.


## Alur mengedit

1. Masuk `/admin/masuk`, buka menu **Template**.
2. Klik **Aset** pada template yang ingin diubah.
3. Isi HTML, CSS, JS. Tombol **Muat contoh animasi** mengisi ketiganya dengan contoh
   yang sudah tersambung ke data dan formulir.
4. Simpan, lalu buka pratinjau `/demo/<id-template>`. Template harus berstatus
   `published` agar halaman demo bisa dirender.
5. Untuk melihat undangan asli, buka `/u/<slug>?preview=1` dari editor space klien.

Batas tiap field 128 KB. HTML diisi **isi body saja**; jangan sertakan
`<!doctype>`, `<html>`, `<head>`, atau `<body>` — server yang menyediakan dokumen,
meta Open Graph, font, variabel tema, watermark, dan runtime.

## Yang disediakan server

Halaman kustom dibungkus shell (`views/custom.html`) yang berisi:

- `<title>`, meta deskripsi, Open Graph, dan `noindex`
- Google Font dari `theme.font`
- variabel CSS `:root`: `--p` (primary), `--bg` (background), `--t` (text),
  `--a` (accent), `--on` (teks di atas primary), `--f` (font)
- banner mode pratinjau dan watermark sesuai paket
- `<script src="/static/invite.js">` (runtime bersama) lalu JS template

CSS template dimuat setelah style dasar, jadi aman menimpa `.hide`, `.dtg-wm`, dan
variabel di atas.

## Kontrak data (Go html/template)

Semua aksi `{{...}}` di-escape otomatis sesuai konteks. Teks dari tamu (nama, ucapan)
tidak perlu di-escape manual.

| Data | Isi |
|---|---|
| `.Title` `.Slug` `.EventType` `.Status` | informasi acara |
| `.Description` `.PageURL` `.OGImage` | meta halaman |
| `.TemplateID` | UUID template |
| `.Theme` | map: `primary`, `bg`, `text`, `accent`, `on_primary`, `font`, `style`, `preview` |
| `.Features` | map fitur paket: `gift`, `premium`, `watermark_small`, `watermark_full` |
| `.Shown` | map `key → bool` dari urutan/tampil bagian milik space |
| `.C.Opening` `.C.Closing` | kalimat pembuka/penutup |
| `.C.Hosts` | map: `name1`/`parents1`/`name2`/`parents2` atau `name`/`detail` |
| `.C.Cover` `.C.Music` | URL sampul dan musik (bisa kosong) |
| `.C.Gallery` | daftar URL foto |
| `.C.Story` | daftar `{Title, Text}` |
| `.C.PublicPaxLimit` | batas jumlah orang untuk tamu tanpa token |
| `.Sessions` | daftar `{ID, Code, Name, Venue, Address, MapURL, StartsAt, EndsAt, Capacity}` |
| `.Guest` | `nil` bila tanpa token; berisi `Name`, `Token`, `RSVP` (`pending`/`yes`/`no`), `RSVPPax`, `PaxLimit`, `Virtual`, `Table`, `SessionIDs` |
| `.Wishes` | daftar `{Name, Message, At}` |
| `.Gift` | `nil` bila fitur hadiah mati; berisi `Accounts` (`Bank`, `Number`, `Holder`) dan `QrisURL` |

Fungsi template: `idDate`, `idTime`, `iso`, `calURL`, `has`, `eventLabel`, `seq`,
`fontURL`, `safeColor`, dan `shown`.

Gunakan `{{if shown .Shown "gallery"}}...{{end}}` supaya template menghormati bagian
yang disembunyikan klien. Key yang tidak ada di map dianggap tampil.

Contoh minimal:

```html
<section class="cover" id="cover">
  <p class="kicker">Undangan</p>
  <h1>{{.Title}}</h1>
  <p>{{idDate .FirstStart}}</p>
  {{if .Guest}}<p>Kepada Yth. <strong>{{.Guest.Name}}</strong></p>{{end}}
  <button class="btn" id="open" type="button">Buka Undangan</button>
</section>
<main>
  {{if shown .Shown "opening"}}{{if .C.Opening}}<section class="reveal"><p class="pre">{{.C.Opening}}</p></section>{{end}}{{end}}
  {{range .Sessions}}<article class="card"><h2>{{.Name}}</h2><p>{{idDate .StartsAt}} · {{idTime .StartsAt}}</p><p>{{.Venue}}</p></article>{{end}}
</main>
```

## Kontrak runtime bersama

Ikuti id ini agar fitur bawaan langsung aktif. Elemen yang tidak ada dilewati, jadi
template boleh tidak memakai semuanya.

| Elemen | Fungsi |
|---|---|
| `#cover` + `#open` | tombol membuka undangan menyembunyikan sampul (`.hide`) dan memutar musik |
| `#music` + `#music-btn` | audio latar dan tombol putar/jeda |
| `#cd-d`, `#cd-h`, `#cd-m` | hitung mundur ke sesi pertama (data dari `body[data-start]`) |
| `.copy[data-v]` | tombol salin nomor rekening |
| `#rsvp-form` | form RSVP: `[name=att]` (`yes`/`virtual`/`no`), `#att-fields`, `[name=pax]`, `[name=session]`, `[name=name]`, `[name=phone]`, `[name=website]`, `.msg` |
| `#wish-form` | form ucapan: `[name=name]`, `[name=website]`, `[name=message]` |
| `#gift-form` | konfirmasi hadiah: `[name=method]`, `[name=amount]`, `[name=note]` |
| `#report` | tautan laporan undangan |

Server menyediakan `body[data-slug]`, `body[data-token]`, `body[data-start]`, dan
`body[data-template]`; runtime memakainya, template tidak perlu menulis URL API.

## Animasi

Tempatkan animasi di CSS (transisi, keyframes) dan JS template (IntersectionObserver,
parallax, dsb). Hormati pengguna yang membatasi gerak:

```css
@media (prefers-reduced-motion: reduce) {
  .reveal { opacity: 1; transform: none; transition: none; }
}
```

```js
document.querySelectorAll('.reveal').forEach(function (el) {
  new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) { entry.target.classList.add('is-in'); }
    });
  }, { threshold: 0.15 }).observe(el);
});
```

Tombol **Muat contoh animasi** di editor admin sudah memuat pola ini.

## Keamanan dan batasan

- Aset hanya bisa diubah admin (2FA). HTML divalidasi server: harus bisa di-parse
  sebagai Go template dan tidak boleh memuat tag dokumen. CSS/JS hanya dipakai bila
  HTML terisi; menyimpan CSS/JS tanpa HTML ditolak agar tidak ada aset yang tampak
  tersimpan tetapi tidak berefek. Kosongkan ketiganya untuk kembali ke tema bawaan.
- Data tamu di-escape oleh `html/template`; CSS dan JS diperlakukan sebagai kode
  tepercaya milik admin dan berjalan di origin yang sama. Jangan menempel aset dari
  sumber yang tidak dipercaya.
- Aset berlaku untuk semua space yang memakai template itu. Satu halaman undangan
  hanya memuat satu template.
- Bila aset tersimpan rusak (mis. tag template tidak seimbang), halaman tamu otomatis
  kembali ke layout bawaan dan error dicatat di log server. Perbaiki asetnya; jangan
  biarkan fallback sebagai kondisi normal.
- Template draft tidak bisa dipratinjau lewat `/demo/<id>`; terbitkan dulu atau ubah
  statusnya ke `published`.
