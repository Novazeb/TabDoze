# PRD — TabDoze (Hybrid Auto-Sleep & Opsional Parkir Tab)

- **Tanggal:** 2026-12-27
- **Platform:** Google Chrome Extension (Manifest V3) — kompatibel dengan browser berbasis Chromium (Edge, Brave, Arc)
- **Status:** Draft untuk disetujui sebelum implementasi
- **Nama kerja:** `TabDoze` (sementara, bisa diganti)

---

## 1. Tujuan & Latar Belakang (Intent & The Why)

Banyak pengguna browser membiarkan puluhan tab tetap terbuka dengan alasan *"nanti masih penting / takut lupa"*. Akibatnya, proses renderer Chrome menumpuk di RAM dan laptop/PC menjadi berat.

**TabDoze** menyelesaikan masalah ini tanpa memaksa pengguna mengubah kebiasaan:
- **Auto-Sleep (`chrome.tabs.discard`)** mengosongkan RAM dari tab yang sedang tidak dipakai sambil **membiarkan tab tetap terlihat di tab bar** (otomatis reload saat diklik).
- **Opsional Parkir (Tab Stash)** memungkinkan pengguna menyimpan tab atau jendela yang sudah jarang disentuh ke arsip lokal yang bisa dicari, lalu menutup tab aslinya agar RAM benar-benar nol dan tab bar kembali bersih.

---

## 2. Target Pengguna

- Pengguna laptop/PC dengan RAM terbatas (8–16 GB) yang rutin membuka 15–50+ tab untuk kerja, riset, atau kuliah.
- Pengguna yang merasa Chrome Memory Saver bawaan terlalu kaku atau kurang transparan (tidak tahu tab mana yang ditidurkan, tidak ada tombol cepat *"Sleep semua tab lain"*, tidak ada arsip parkir tab).

---

## 3. Goals, Non-Goals & Anti-Goals

### Goals (MVP v1)
1. Menurunkan jumlah tab aktif di RAM secara drastis lewat auto-discard otomatis & aksi manual satu klik.
2. Menjaga rasa aman pengguna: tab yang ditidurkan tetap ada di tab bar, dan tab yang diparkir tersimpan lokal + bisa dicari & dibuka kembali dengan satu klik.
3. Melindungi tab penting secara otomatis (tab aktif, tab pinned, tab bersuara/audio, halaman internal browser, dan domain whitelist).
4. Sangat ringan: tanpa backend, tanpa login, tanpa library UI berat, dan memakai `chrome.alarms` + service worker MV3 yang tidur saat tidak dipakai.

### Non-Goals (Tidak dibangun di v1)
- Sinkronisasi cloud / akun pengguna / pembayaran.
- Prediksi berbasis AI atau pengelompokan tab otomatis pintar.
- Ekstensi Firefox / Safari (fokus Chromium MV3 dulu).
- Tracking metrik penggunaan RAM per-tab yang presisi secara real-time.

### Anti-Goals (Akan dianggap gagal walau secara teknis jalan)
- **Kehilangan tab pengguna** saat ekstensi dimatikan, di-update, atau di-uninstall. *(Karena itu dilarang keras memakai redirect ke `suspended.html` custom.)*
- **Memutus kerja pengguna** (menidurkan tab yang sedang dipakai meeting, memutar musik/video, atau mengisi form penting).
- **Angka penghematan RAM palsu/menyesatkan** di UI.
- **Ekstensi sendiri boros RAM/CPU** karena polling agresif atau `setInterval` yang terus menyala.

---

## 4. Kendala & Realita Teknis (Constraints)

1. **Manifest V3 Service Worker:** Tidak bisa mengandalkan `setInterval` permanen karena service worker bisa dimatikan browser kapan saja. Jadwal pengecekan tab idle harus memakai `chrome.alarms` dan state timestamp `lastActiveAt` disimpan di `chrome.storage.local` (atau `chrome.storage.session` untuk data sementara).
2. **Batasan API RAM Chrome:** Ekstensi MV3 biasa tidak memiliki akses akurat ke penggunaan RAM per-tab (`chrome.processes` hanya tersedia di channel Dev/Canary dan tidak dijamin tersedia). Maka UI harus menampilkan metrik yang **jujur dan pasti**: jumlah tab aktif vs. tertidur (`discarded`) vs. diparkir, bukan klaim *"Hemat 2.4 GB RAM!"*.
3. **API `chrome.tabs.discard(tabId)`:** Hanya bekerja pada tab normal non-aktif. Halaman `chrome://`, `chrome-extension://`, `edge://`, `about:`, dan tab yang sudah `discarded` harus dilewati dengan aman.
4. **Deteksi input form:** Chrome tidak memberi API langsung untuk tahu apakah pengguna punya draft form yang belum disimpan di suatu tab. Untuk MVP v1, proteksi utama mengandalkan **whitelist domain** + proteksi tab aktif/pinned/audio/audible; deteksi form via *content script* sengaja ditunda atau dibuat opsional di v2 agar izin (`host_permissions`) tetap minimal.
5. **Privasi:** Semua data (pengaturan, whitelist, timestamp aktif tab, dan daftar tab terparkir) disimpan **100% lokal** di perangkat pengguna (`chrome.storage.local`).

---

## 5. Pendekatan yang Dipertimbangkan

| Pendekatan | Cara Kerja | Trade-off | Status |
|---|---|---|---|
| **1. Smart Tab Sleeper** | Hanya auto-discard + tombol Sleep manual | Paling kecil & aman, tapi tidak membersihkan tab bar saat tab sudah ratusan | Tidak dipilih |
| **2. Tab Stash (Parkir)** | Simpan ke daftar lalu tutup tab | Hemat RAM maksimal, tapi tab hilang dari tab bar (kurang disukai user yang takut lupa) | Tidak dipilih |
| **3. Hybrid (Auto-Sleep + Opsional Parkir)** | Auto-discard tab idle di tab bar **+** fitur manual Parkir Tab/Jendela ke arsip lokal | Menjawab kedua kebutuhan sekaligus; sedikit lebih banyak UI & state dibanding opsi 1 | **Dipilih** |

---

## 6. Spesifikasi Fitur (Functional Requirements)

### A. Mesin Auto-Sleep (Otomatis & Manual)
- **F1. Pelacakan Idle Tab:** Mencatat waktu terakhir setiap tab aktif/diperbarui (`onActivated`, `onUpdated`, `onRemoved`).
- **F2. Auto-Discard Berkala:** Setiap 1–2 menit (via `chrome.alarms`), memeriksa semua tab di semua jendela dan memanggil `chrome.tabs.discard(tabId)` jika memenuhi semua syarat:
  - Fitur Auto-Sleep aktif.
  - Tidak sedang aktif (`tab.active === false`).
  - Belum tertidur (`tab.discarded === false`).
  - Bukan tab *pinned* (jika opsi *Lindungi Pinned* aktif — default **ON**).
  - Tidak sedang memutar audio (`tab.audible === false`, jika opsi *Lindungi Audio* aktif — default **ON**).
  - Bukan URL sistem (`chrome://`, `chrome-extension://`, `edge://`, `about:`, `devtools://`).
  - Domain tidak ada di daftar **Whitelist**.
  - Waktu idle ≥ ambang batas yang dipilih pengguna (default: **30 menit**; pilihan: `5`, `15`, `30`, `60`, `120` menit, atau `Off`).
- **F3. Tombol Aksi Cepat — "Sleep Tab Lain":** Menidurkan semua tab yang memenuhi syarat proteksi di jendela aktif secara instan dalam satu klik.
- **F4. Proteksi Per-Domain (Whitelist):** Pengguna dapat menambah/menghapus domain saat ini ke whitelist langsung dari popup (contoh: `meet.google.com`, `docs.google.com`, `github.com`).

### B. Fitur Opsional Parkir Tab (Tab Stash)
- **F5. Parkir Tab Terpilih / Tab Lain / Satu Jendela:**
  - *Parkir tab saat ini* (simpan lalu tutup tab aktif).
  - *Parkir semua tab lain di jendela ini* (simpan semua tab non-aktif & non-pinned sebagai satu sesi bertanggal, lalu tutup).
  - *Parkir tab tertidur saja* (opsional dari popup: bersihkan tab yang memang sudah lama idle/discarded ke arsip).
- **F6. Penyimpanan Arsip Lokal:** Setiap sesi parkir menyimpan:
  - `id`, `name` (default tanggal/jam, bisa di-rename), `createdAt`
  - Array `tabs`: `{ title, url, favIconUrl, domain }`
  - Disimpan di `chrome.storage.local` agar tetap ada walau browser restart.
- **F7. Halaman/Panel Arsip Parkir:**
  - Cari tab berdasarkan judul atau URL.
  - Buka ulang 1 tab (bisa tetap menyimpan di arsip atau langsung hapus dari arsip).
  - Buka ulang seluruh sesi (1 klik).
  - Hapus 1 tab atau 1 sesi.
  - Ekspor arsip ke file `.json` / `.md` sederhana (cadangan manual).

### C. UI Popup (Ringkas & Cepat)
Menampilkan:
1. **Ringkasan Status Jujur:** `X aktif` · `Y tertidur` · `Z diparkir`
2. **Aksi Cepat:**
   - Tombol utama: **Sleep Tab Lain**
   - Tombol sekunder: **Parkir Tab Lain**
   - Toggle kecil: **Jangan tidurkan situs ini** (domain tab aktif)
3. **Daftar Sesi Parkir Terbaru** (atau tombol buka halaman **Parkir & Pengaturan** yang lebih lega di tab baru).
4. **Badge Ikon Toolbar:** Opsional menampilkan jumlah tab aktif yang belum tertidur di ikon ekstensi.

### D. Pengaturan (Options Page)
- Toggle Auto-Sleep ON/OFF
- Durasi idle Auto-Sleep (`5 / 15 / 30 / 60 / 120` menit)
- Toggle: Lindungi tab pinned (default ON)
- Toggle: Lindungi tab bersuara/audible (default ON)
- Toggle: Jangan tidurkan tab di jendela non-aktif? (default OFF — jendela lain tetap boleh tidur)
- Manajemen daftar Whitelist (tambah, hapus, dukung wildcard subdomain sederhana seperti `*.google.com` atau exact domain)
- Tombol **Export / Import Backup Parkir (.json)**

---

## 7. Permission Minimal (`manifest.json`)

- `"tabs"` — membaca daftar tab, status `active`/`audible`/`pinned`/`discarded`, memanggil `discard()` dan `remove()`/`create()`.
- `"storage"` — menyimpan pengaturan, whitelist, timestamp idle, dan arsip parkir di `chrome.storage.local`.
- `"alarms"` — menjalankan pengecekan auto-sleep secara berkala tanpa membuat service worker terus hidup.

**Sengaja tidak meminta:** `host_permissions` (`<all_urls>`), `history`, `bookmarks`, atau `cookies` agar kepercayaan pengguna tinggi dan review Chrome Web Store lebih mudah.

---

## 8. Arsitektur & Struktur File (Rekomendasi Awal)

Tanpa bundler/framework berat untuk v1 (Vanilla HTML/CSS/JS ES Modules) agar mudah dimuat langsung di `chrome://extensions`:

```text
tab-sleep-park-extension/
├── manifest.json          # Konfigurasi Manifest V3
├── background.js          # Service worker: tracking idle, alarms, discard, stash actions
├── lib/
│   ├── storage.js         # Wrapper chrome.storage.local (settings, whitelist, lastActive, stashes)
│   └── rules.js           # Logika murni: shouldDiscardTab(), matchWhitelist(), isSystemUrl()
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js           # Ringkasan status, Sleep/Parkir cepat, toggle whitelist
├── options/
│   ├── options.html
│   ├── options.css
│   └── options.js         # Pengaturan lengkap + kelola seluruh arsip Parkir + export/import
├── icons/
│   └── icon-*.png         # 16, 32, 48, 128 px
└── tests/
    └── rules.test.js      # Unit test Node built-in (node --test) untuk lib/rules.js
```

---

## 9. Skenario Edge Case yang Wajib Ditangani

1. **Tab sedang diputar musik/video lalu berhenti:** Selama `audible === true`, tab terlindungi; begitu berhenti, timestamp idle mulai dihitung ulang agar tidak langsung ditidurkan detik berikutnya.
2. **Satu-satunya tab di jendela:** Tombol *"Sleep Tab Lain"* dan *"Parkir Tab Lain"* harus aman (no-op / tampilkan pesan ringkas).
3. **Pengguna memarkir tab yang URL-nya `chrome://` atau `file://`:** Tetap lewati URL sistem (`chrome://`, `edge://`, `about:`) agar tidak gagal saat dipulihkan dan tidak menyimpan tab internal yang tidak perlu.
4. **Duplikat tab saat diparkir:** Boleh tetap disimpan atau diberi opsi *lewati URL duplikat dalam sesi yang sama* (default: lewati duplikat dalam satu sesi parkir).
5. **Browser restart / service worker di-kill:** Saat service worker bangun kembali, tab yang belum memiliki `lastActiveAt` diinisialisasi ke waktu sekarang (`Date.now()`), bukan dianggap idle sejak epoch `0` (mencegah semua tab mendadak tertidur bersamaan!).
6. **Kegagalan `chrome.tabs.discard()`:** Chrome kadang menolak discard untuk tab tertentu (misalnya dialog `beforeunload` aktif). Tangani dengan `try/catch` per tab agar loop tidak berhenti.

---

## 10. Rencana Verifikasi / Acceptance Criteria

- **Unit test (`lib/rules.js`):** Mencakup semua syarat proteksi (aktif, pinned, audible, system URL, exact & wildcard whitelist, ambang waktu idle, dan tab yang sudah discarded).
- **Uji manual di Chrome (`chrome://extensions` → Load unpacked):**
  1. Buka 10+ tab, pastikan tombol **Sleep Tab Lain** menidurkan tab non-aktif dan jumlah tab `tertidur` bertambah.
  2. Pastikan tab *pinned*, tab bersuara, dan domain di *whitelist* tidak ikut tertidur.
  3. Klik tab yang tertidur → halaman terbuka/reload kembali tanpa kehilangan URL.
  4. Klik **Parkir Tab Lain** → tab tertutup, muncul sebagai 1 sesi di daftar parkir, bisa dicari, dibuka ulang 1 per 1 maupun seluruh sesi.
  5. Reload ekstensi / matikan & nyalakan ulang browser → arsip parkir dan whitelist tetap tersimpan, serta tab yang sudah dibuka tidak langsung tidur mendadak.

---

## 11. Hal yang Sengaja Diserahkan ke Implementor

- Gaya visual & palet warna popup/options (minimalis, kontras baik, dukung light/dark via `prefers-color-scheme`).
- Format nama default sesi parkir (misalnya `27 Des 2026 • 10.35 — 12 tab`).
- Penanganan teks bahasa UI (Indonesia atau Inggris — default disarankan Bahasa Indonesia karena target awal pengguna lokal, bisa diatur belakangan).

---

## 12. Roadmap Setelah v1 (Opsional)

- Deteksi form belum tersimpan (*content script* opsional dengan izin aktif).
- Shortcut keyboard global (`Alt+S` untuk Sleep Tab Lain, `Alt+P` untuk Parkir Tab Lain).
- Parkir otomatis tab yang sudah `discarded` lebih dari N hari.
- Integrasi Chrome Tab Groups (opsional mempertahankan grup saat membuka ulang sesi parkir).
