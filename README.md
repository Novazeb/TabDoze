# TabDoze

Ekstensi browser **Chromium Manifest V3** (Google Chrome, Edge, Brave, Arc) untuk mengosongkan RAM dari tab yang sedang idle menggunakan `chrome.tabs.discard`, sekaligus fitur opsional **Parkir Tab** ke arsip lokal yang bisa dicari dan dipulihkan kapan saja.

## Keunggulan

- **Anti kehilangan tab:** Memakai API native `chrome.tabs.discard()` tanpa redirect ke halaman custom `suspended.html`. Tab yang tertidur tetap terlihat di tab bar, dan URL Anda aman walau ekstensi dimatikan, diperbarui, atau dihapus.
- **Hybrid Auto-Sleep + Opsional Parkir:**
  - *Auto-Sleep* menidurkan tab idle secara berkala (`chrome.alarms` 1 menit, pilihan `5 / 15 / 30 / 60 / 120` menit atau mati).
  - *Parkir Tab* menyimpan tab/sesi ke arsip lokal (`chrome.storage.local`), otomatis melewati URL sistem dan duplikat URL dalam sesi yang sama, lalu menutup tab aslinya agar tab bar kembali bersih.
- **Proteksi tab penting otomatis:** Melindungi tab aktif, tab yang sudah tertidur, tab *pinned*, tab bersuara/audio (timer idle otomatis direset saat audio berhenti), halaman internal browser, serta **whitelist** per domain (exact seperti `github.com` atau wildcard subdomain seperti `*.google.com`).
- **Ringan & tanpa dependensi:** Vanilla HTML/CSS/JS ES Modules tanpa bundler atau library UI berat. Service worker MV3 tidur saat tidak dipakai.
- **Transparan & jujur:** Hanya menampilkan metrik pasti (jumlah tab **aktif**, **tertidur**, dan **diparkir**), tanpa klaim penghematan RAM palsu di antarmuka.
- **Aksesibel & rapi:** Tombol taktil berborder hitam tipis dengan efek tekan, navigasi keyboard lengkap (`ArrowLeft`/`ArrowRight`/`Home`/`End` pada tab, `Escape` untuk batal), ringkasan otomatis untuk sesi `>5` tab, dan dukungan `prefers-reduced-motion`.
- **100% lokal & izin minimal:** Hanya meminta izin `tabs`, `storage`, dan `alarms` (tanpa `host_permissions`, `history`, `bookmarks`, atau `cookies`). Tidak ada backend, login, atau pelacakan.

## Tema Ikon & Tombol Otomatis

Latar belakang aplikasi tetap **putih bersih (`#FFFFFF`)** sepanjang hari. Hanya **ikon toolbar/brand** dan **tombol utama/aktif** yang berubah otomatis mengikuti jam lokal perangkat (tanpa pengaturan manual):

| Waktu Lokal | Tema | Warna Aksen |
|---|---|---|
| `03:00-12:59` | **Pagi** | Hijau pagi (`#15803D`) |
| `13:00-19:59` | **Sore** | Oranye sore (`#BA4E00`) |
| `20:00-02:59` | **Malam** | Ungu gelap malam (`#4C1D95`) |

## Fitur Lengkap

- **Popup cepat (`360px`):**
  - Ringkasan jumlah tab aktif & tertidur di jendela saat ini lengkap dengan bar proporsi.
  - Tombol **Sleep Tab Lain**, **Parkir Tab Lain**, **Parkir Tidur**, dan **Parkir tab ini**.
  - Toggle cepat whitelist untuk situs yang sedang aktif.
  - Badge angka tab aktif pada ikon toolbar (dapat disembunyikan dari halaman pengaturan).
- **Halaman Parkir & Pengaturan (Options):**
  - **Arsip Parkir:** pencarian judul/URL langsung, ganti nama sesi inline, buka satu tab atau seluruh sesi, hapus tab/sesi dengan konfirmasi inline, opsi hapus otomatis setelah dibuka satuan.
  - **Aturan Tidur:** toggle Auto-Sleep, durasi idle (`5 / 15 / 30 / 60 / 120` menit), proteksi pinned/audio/jendela non-aktif, badge toolbar, serta info jadwal tema aktif.
  - **Whitelist & Data:** tambah/hapus domain (exact atau `*.domain`), **Ekspor `.json` / `.md`**, dan **Impor `.json`** tervalidasi (hanya menerima URL `http:`/`https:`).

## Contoh Hasil Uji Beban Sintetis (Chrome 159)

Pengukuran dilakukan di profil uji terisolasi dengan **30 tab berat sintetis** (masing-masing `20 MB` `Uint8Array` non-nol + `<canvas>` 600x400 + `1.000` elemen DOM) + 2 tab kontrol (`about:blank` & popup). *Angka pada situs nyata seperti YouTube, Figma, atau Docs akan bervariasi.*

| Tahap | Working Set RAM | Private Memory | Proses Chrome |
|---|---:|---:|---:|
| 30 tab berat bangun | 3.295,5 MB | 2.005,0 MB | 43 |
| Setelah `Sleep Tab Lain` (26 tab ditidurkan, `319 ms`) | 1.120,7 MB | 631,2 MB | 17 |
| Setelah `Parkir Tidur` + `Parkir Tab Lain` (2 pinned tersisa) | 931,8 MB | 528,1 MB | 15 |

## Cara Pasang (Load Unpacked)

### Opsi 1: Unduh ZIP dari GitHub
1. Klik tombol **Code** → **Download ZIP** di halaman repository ini.
2. Ekstrak file ZIP ke folder permanen (misalnya `Documents\TabDoze`).

### Opsi 2: Clone dengan Git
```bash
git clone https://github.com/Novazeb/TabDoze.git
```

### Muat ke Browser Chromium
1. Buka halaman ekstensi browser Anda:
   - **Chrome:** `chrome://extensions`
   - **Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
   - **Arc:** `arc://extensions`
2. Aktifkan **Developer mode** (Mode pengembang).
3. Klik **Load unpacked** (Muat yang belum dibuka).
4. Pilih folder `TabDoze` (folder yang berisi `manifest.json`).
5. *(Opsional)* Sematkan ikon **TabDoze** ke toolbar agar mudah diakses.

> **Catatan pembaruan:** Jika Anda menarik pembaruan terbaru (`git pull`), klik tombol **Reload** pada kartu TabDoze di `chrome://extensions`.

## Menjalankan Pengujian

Memerlukan Node.js 18+ (tanpa `npm install` karena tidak memakai dependensi eksternal):

```bash
npm test
```

Mencakup unit test untuk `lib/rules.js` (proteksi tab, URL sistem, whitelist exact & wildcard, deduplikasi, format nama sesi, pencarian, ekspor Markdown, validasi impor JSON) dan `lib/theme.js` (pemetaan jam 24 jam penuh, wrapping jam, batas waktu pergantian, latar tetap putih, rasio kontras WCAG AA, dan sinkronisasi `theme.css`).

## Struktur Folder

```text
TabDoze/
├── manifest.json       # Konfigurasi Manifest V3
├── background.js       # Service worker: idle tracking, alarms, discard, stash, ikon dinamis
├── lib/
│   ├── rules.js        # Logika murni proteksi, whitelist, parkir, pencarian, ekspor/impor
│   ├── theme.js        # Penjadwal tema berbasis jam dan utilitas kontras WCAG
│   ├── theme.css       # Token warna putih + aksen waktu & gaya tombol taktil
│   └── storage.js      # Wrapper chrome.storage.local
├── popup/              # Antarmuka popup 360px
├── options/            # Halaman Arsip Parkir & Pengaturan
├── icons/              # Ikon fallback 16, 32, 48, 128 px
├── tests/              # Unit test Node built-in (node --test)
├── LICENSE             # Lisensi MIT
└── PRD.md              # Dokumen kebutuhan produk
```

## Lisensi

Dirilis di bawah lisensi [MIT License](LICENSE). Bebas digunakan, dimodifikasi, dan dibagikan.
