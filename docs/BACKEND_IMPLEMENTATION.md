# Dokumentasi Implementasi Backend MOKA

Dokumentasi ini merangkum seluruh arsitektur, modul, daftar endpoint API, cara menjalankan, dan aspek keamanan backend **Portal Pendaftaran Mojang Jajaka (MOKA) Kabupaten Bogor** yang telah diimplementasikan sesuai **SRS v0.6**, **RTM v1.2**, `docs/BACKEND_GUIDE.md`, dan `docs/LOGICAL_DATA_STRUCTURE.md`.

---

## 1. Ringkasan & Stack Teknologi

| Komponen | Teknologi / Library | Keterangan |
| :--- | :--- | :--- |
| Runtime | Node.js v24 | Native `fetch`, `Response.formData()`, `AbortSignal.timeout()` |
| Framework API | Express.js `^5.3.0` | CommonJS (`type: commonjs`) |
| Database | PostgreSQL (Supabase) via `pg ^8.23.1` | 13 tabel dengan RLS aktif + koneksi Session Pooler |
| Autentikasi | `bcrypt ^6.0.0`, `jsonwebtoken ^9.0.3` | Password hash (`12 rounds`), JWT + sesi server (`user_sessions`) & cookie `HttpOnly` |
| Email | `nodemailer ^10.6.1` | Mailtrap Sandbox (dev) / SMTP produksi untuk verifikasi, OTP, & pengumuman |
| Keamanan & Limit | `cors ^2.8.6`, `express-rate-limit ^8.7.5` | CORS credentials, rate limiting, sanitasi SVG XSS, validasi magic bytes MIME |
| Dokumentasi API | `swagger-jsdoc ^6.3.0`, `swagger-ui-express ^5.0.1` | OpenAPI spec otomatis di `/api-docs` dan `/api-docs.json` |
| Upload Berkas | Native Node.js `Response.formData()` | Tanpa dependency multer/formidable; deteksi MIME biner (PDF/JPG/PNG/WebP/SVG) |
| Integrasi AI | Google Gemini REST API (via native `fetch`) | `gemini-2.5-flash` (ATS CV) & `gemini-2.5-flash-lite` (Chatbot FAQ) |
| Env & Dev | `dotenv ^18.0.10`, `nodemon ^3.1.14` | Manajemen `.env` & auto-reload lokal |

---

## 2. Struktur Folder Backend

```text
backend/
├── .env.example                 # Template konfigurasi environment (tanpa kredensial asli)
├── .gitignore                   # Mengabaikan .env, node_modules, dan storage/private
├── package.json                 # Script start, dev, seed:committee & daftar dependency
├── README.md                    # Panduan ringkas backend
├── db/
│   ├── schema.sql               # Skema lengkap idempotent (13 tabel + RLS + seed awal)
│   ├── seed-committee.js        # Script membuat akun panitia awal (role: committee)
│   └── migrations/
│       ├── 001_modul1_auth_sessions.sql
│       └── 002_modul2_core_tables.sql
├── storage/
│   └── private/                 # Fallback penyimpanan berkas privat lokal (di-ignore Git)
└── src/
    ├── app.js                   # Setup Express, CORS, Swagger UI, mounting route, error handler
    ├── server.js                # Entrypoint HTTP server & tes koneksi PostgreSQL
    ├── config/
    │   ├── db.js                # Pool PostgreSQL & helper transaksi (withTransaction)
    │   ├── env.js               # Loader & validator variabel lingkungan (.env)
    │   └── swagger.js           # Konfigurasi OpenAPI / swagger-jsdoc
    ├── constants/
    │   └── moka.constants.js    # 40 kecamatan Bogor, 7 pendidikan, slot dokumen, 3 template, 4 tema
    ├── middlewares/
    │   ├── auth.middleware.js   # Verifikasi JWT + sesi user_sessions & otorisasi RBAC
    │   ├── errorHandler.js      # Handler 404 & error global HTTP
    │   ├── rateLimiters.js      # Pembatasan laju request sensitif
    │   └── upload.middleware.js # Parser multipart native & deteksi MIME magic bytes + SVG sanitizer
    ├── validators/              # Validasi ketat input per domain (auth, application, document, committee, schedule, extra)
    ├── services/                # Logika bisnis per modul (+ report.service.js untuk statistik 40 kecamatan)
    ├── controllers/             # Handler HTTP tipis penghubung route ↔ validator ↔ service
    ├── routes/                  # auth, participant, document, committee, public
    └── utils/
        ├── crypto.js            # Hash SHA-256, OTP 6 digit, token acak, safeEqual
        ├── gemini.js            # Klien REST Google Gemini (ATS CV & Chatbot FAQ)
        ├── httpError.js         # Kelas error HTTP terstruktur
        ├── mailer.js            # Pengirim email verifikasi, OTP, dan pengumuman
        ├── mokaMapper.js        # Pemetaan baris PostgreSQL ke kontrak JSON frontend
        ├── policy.js            # Helper waktu WIB, status deadline, dan waktu rilis hasil
        ├── recaptcha.js         # Verifikasi Google reCAPTCHA
        └── storage.js           # Driver dual-mode Supabase Private Storage / disk privat lokal + HMAC signed URL
```

> Seluruh file dan fungsi di `backend/src/` dilengkapi komentar singkat Bahasa Indonesia (1–2 baris) yang menjelaskan fungsi dan relasi antar-file.

---

## 3. Rangkuman 8 Modul yang Sudah Dikerjakan

### Modul 1 — Autentikasi, Sesi Server & RBAC
- Registrasi peserta dengan validasi kuat, reCAPTCHA, hashing password `bcrypt`, dan pengiriman direct link verifikasi email sekali pakai (`email_verification_tokens`).
- Login wajib email terverifikasi (ditolak HTTP `403` jika belum), menerbitkan JWT + mencatat sesi aktif di `user_sessions`, dan menyetel cookie `HttpOnly` (`moka_access_token`).
- Lupa kata sandi memakai OTP 6 digit (`password_reset_otps`) dengan anti-enumeration, jeda kirim ulang `60` detik, batas `5` percobaan salah → blokir `15` menit, serta dukungan `resetToken` atau `otp`.
- Logout mencabut sesi di server dan menghapus cookie.
- Middleware RBAC memisahkan akses peran `participant` dan `committee` (serta endpoint uji `GET /api/auth/committee-check`).

### Modul 2 — Skema Database (13 Tabel) & Konstanta MOKA
- Skema penuh idempotent di `backend/db/schema.sql` dengan **RLS aktif** di semua tabel:
  1. `users` — akun peserta/panitia + tracking `selection_result_viewed_at` & `anonymized_at`
  2. `user_sessions` — pelacakan sesi JWT aktif, idle timeout CMS (`30` menit), dan pencabutan sesi
  3. `email_verification_tokens` — token verifikasi email sekali pakai (disimpan sebagai hash)
  4. `password_reset_otps` — OTP 6 digit ter-hash, `attempts`, `locked_until`, `reset_token_hash`
  5. `settings` — konfigurasi global (`moka-default`): deadline, rilis hasil, template, WA group, CP, tema
  6. `applications` — formulir pendaftaran, status (`draft`/`pending`/`accepted`/`rejected`), & penguncian
  7. `documents` — metadata dokumen, versioning (`revision_number`), status tinjauan & verifikasi fisik
  8. `profile_photos` — foto profil terpisah dari pas foto 4×6 resmi
  9. `review_history` — audit log unggah, tinjau dokumen, verifikasi fisik, & keputusan final
  10. `interviews` — jadwal interview umum (`draft`/`published`/`cancelled`)
  11. `timelines` — tahapan jadwal kegiatan publik dinamis (4 item seed awal)
  12. `ats_summaries` — cache ringkasan personal ATS read-only (tanpa skor/ranking)
  13. `faq_items` — basis pengetahuan resmi MOKA Assistant (6 FAQ seed awal)
- Konstanta lengkap di `backend/src/constants/moka.constants.js`: 40 kecamatan Kabupaten Bogor, 7 kategori pendidikan, 5 dokumen wajib + 1 opsional (`certificate`), 3 template resmi, 4 preset tema.
- Script seed akun panitia awal: `npm run seed:committee`.

### Modul 3 — Wizard Pendaftaran Peserta & Penguncian Permanen
- Simpan/perbarui draft bertahap (`PUT /api/participant/application`) dan ambil draft aktif (`GET /api/participant/application`).
- Pengiriman final (`POST /api/participant/application/submit`) memvalidasi:
  - 10 field wajib, usia `17–24` tahun, tinggi `1–300` cm, berat `25–250` kg.
  - Kecamatan wajib masuk daftar 40 kecamatan Kab. Bogor & pendidikan masuk 7 kategori.
  - 5 dokumen wajib sudah terunggah dan `declaration: true`.
  - Batas akhir pendaftaran (`registration_deadline`) belum terlewat.
- Pasca-submit status berubah `draft` → `pending` dan `locked_status = TRUE` (permanen read-only).

### Modul 4 — Private Storage, Signed URL, Template & Foto Profil
- Dual-mode storage (`backend/src/utils/storage.js`):
  - **Mode Supabase Private Storage** bila `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` diisi.
  - **Fallback disk privat lokal** (`backend/storage/private/`) dengan token HMAC-SHA256 via `GET /api/documents/signed-download`.
- Masa berlaku Signed URL dibatasi ketat `30–300` detik (**≤ 5 menit**, `NFR-5.3.4`).
- Validasi MIME berdasarkan *magic bytes* biner (bukan hanya ekstensi) dan batas ukuran (`5 MB` dokumen, `2 MB` foto profil).
- Foto profil kustom (`profile_photos`) terpisah penuh dari dokumen pas foto 4×6 resmi (`BR-5.5.26`).

### Modul 5 — Portal Peserta & Isolasi Hasil Seleksi
- `GET /api/participant/workspace` terisolasi ketat berdasarkan `owner_id`.
- Sebelum `selection_release_at` tiba: status `accepted`/`rejected` otomatis disamarkan menjadi `pending`, catatan keputusan disembunyikan, tautan grup WA disembunyikan, dan jadwal interview non-publik disembunyikan.
- `GET /api/participant/selection-result` mengembalikan `403` sebelum jadwal rilis, `409` bila masih `pending`, dan melacak flag `firstView` via `users.selection_result_viewed_at` untuk animasi hitung mundur 3-2-1 di frontend.

### Modul 6 — CMS Panitia
- Dashboard metrik real-time (total, draft, pending, accepted, rejected, distribusi Mojang/Jajaka, antrean tinjauan, aktivitas terbaru).
- Direktori peserta dengan filter `category`, `group`, `status`, `review`, pencarian teks, dan paginasi.
- **Tinjau Dokumen 1-klik** (`PATCH /api/committee/documents/:id/review`) bersifat idempoten (tidak menduplikasi `review_history`).
- **Verifikasi Dokumen Fisik** (`PATCH /api/committee/documents/:id/physical-verify`).
- **Keputusan Administrasi Final** (`PATCH /api/committee/applications/:id/decision`): hanya `accepted` atau `rejected` (tanpa opsi revisi sesuai `FR-4.4.5`/`FR-4.4.6`). Status `accepted` wajib 5/5 dokumen wajib sudah ditinjau + `confirmRequirements: true`; status `rejected` wajib menyertakan `note`.

### Modul 7 — Jadwal WIB, Timeline & Pengumuman Email
- Pengaturan batas pendaftaran & waktu rilis hasil (WIB / `UTC+7`), tautan grup WA, ketentuan kehadiran, dan info Contact Person.
- CRUD jadwal interview umum dengan status `draft`, `published`, atau `cancelled` (flag `cancelled: true` diprioritaskan agar pembatalan selalu berhasil).
- CRUD timeline kegiatan dinamis (publik hanya melihat item `is_published = TRUE`).
- Publikasi pengumuman & notifikasi email massal via Nodemailer (`POST /api/committee/announcements/publish`, tanpa WhatsApp API sesuai `BR-5.5.15`).

### Modul 8 — Laporan 40 Kecamatan, Tema/Branding, Dual-AI & Retensi UU PDP
- Laporan statistik real-time lintas 40 kecamatan Kab. Bogor, distribusi usia `17–24`, dan 7 kategori pendidikan (dengan filter status global).
- Pengaturan tema dinamis (4 preset warna, 5 warna hex kustom, tahun acara, catatan periode), upload logo (PNG/JPG/WebP/SVG ≤ `150 KB` tersanitasi XSS) dan cover (JPG/PNG/WebP ≤ `2 MB`), serta reset ke bawaan.
- Sanitasi SVG XSS berlaku baik pada upload multipart (`POST /api/committee/settings/branding/logo`) maupun data URI pada JSON tema (`PUT /api/committee/settings/theme`).
- Dual-AI berbasis Google Gemini (detail lengkap di `docs/AI_DOCUMENTATION.md`).
- Retensi & anonimisasi data pribadi peserta pasca-seleksi sesuai UU PDP (`POST /api/committee/retention/anonymize`, mendukung `dryRun: true` dan default `>= 180` hari).

---

## 4. Daftar Lengkap Endpoint API (45 Path / 53 Operasi)

Selain endpoint utilitas:
- `GET /api/health` — Cek kesehatan server (`{ "status": "ok" }`)
- `GET /api-docs` — Antarmuka Swagger UI
- `GET /api-docs.json` — Spesifikasi OpenAPI JSON

### Auth / User Management (10 operasi)
| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Registrasi akun peserta + reCAPTCHA + kirim direct link verifikasi email |
| `GET` | `/api/auth/verify-email` | Verifikasi email melalui direct link (token sekali pakai) |
| `POST` | `/api/auth/resend-verification` | Kirim ulang direct link verifikasi email (token lama dibatalkan) |
| `POST` | `/api/auth/login` | Login + reCAPTCHA (email wajib sudah terverifikasi, set cookie `HttpOnly`) |
| `POST` | `/api/auth/forgot-password` | Minta kode OTP 6 digit untuk reset kata sandi |
| `POST` | `/api/auth/verify-otp` | Verifikasi kode OTP reset kata sandi (maks. 5 percobaan, blokir 15 menit) |
| `POST` | `/api/auth/reset-password` | Atur kata sandi baru menggunakan OTP atau `resetToken` terverifikasi |
| `GET` | `/api/auth/me` | Ambil profil pengguna dari sesi JWT aktif |
| `POST` | `/api/auth/logout` | Logout dan cabut sesi JWT aktif di server |
| `GET` | `/api/auth/committee-check` | Uji otorisasi RBAC khusus peran panitia (`committee`) |

### Participant / Pendaftaran & Portal (5 operasi)
| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/participant/application` | Ambil formulir pendaftaran peserta aktif & status penguncian |
| `PUT` | `/api/participant/application` | Simpan atau perbarui draft formulir pendaftaran (langkah 01) |
| `POST` | `/api/participant/application/submit` | Kirim & kunci permanen pendaftaran (`draft` → `pending`, read-only) |
| `GET` | `/api/participant/workspace` | Payload workspace lengkap peserta (terisolasi per `owner_id`) |
| `GET` | `/api/participant/selection-result` | Buka hasil seleksi setelah `selectionReleaseAt` & info lanjutan |

### Documents & Templates (8 operasi)
| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/templates` | Daftar 3 template unduhan resmi (Surat Izin, Formulir, Template CV) |
| `GET` | `/api/documents/signed-download` | Unduh berkas dari private local storage via token HMAC sementara |
| `GET` | `/api/documents/{id}/signed-url` | Minta signed URL akses sementara (≤ 5 menit) untuk dokumen privat |
| `GET` | `/api/participant/documents` | Versi terbaru dokumen peserta aktif beserta signed URL |
| `POST` | `/api/participant/documents/{kind}` | Unggah/ganti dokumen (5 slot wajib + 1 sertifikat opsional, maks. 5 MB) |
| `GET` | `/api/participant/profile-photo` | Foto profil kustom & URL fallback pas foto 4×6 resmi |
| `POST` | `/api/participant/profile-photo` | Unggah/ganti foto profil (JPG/PNG/WebP maks. 2 MB) |
| `DELETE` | `/api/participant/profile-photo` | Reset foto profil kustom (tidak menghapus pas foto 4×6) |

### Committee / CMS Panitia (7 operasi)
| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/committee/workspace` | Seluruh data workspace CMS Panitia |
| `GET` | `/api/committee/dashboard` | Ringkasan dashboard (jadwal aktif, 4 metrik, distribusi, antrean, aktivitas) |
| `GET` | `/api/committee/participants` | Direktori peserta (filter kategori, kelompok, status, review, cari, paginasi) |
| `GET` | `/api/committee/participants/{id}` | Detail lengkap peserta, signed URL dokumen, & riwayat tinjauan |
| `PATCH` | `/api/committee/documents/{id}/review` | Tinjau dokumen 1-klik (`received`, tanpa duplikasi log) |
| `PATCH` | `/api/committee/documents/{id}/physical-verify` | Catat penerimaan & verifikasi dokumen fisik |
| `PATCH` | `/api/committee/applications/{id}/decision` | Keputusan final (`accepted`/`rejected`, tanpa opsi revisi) |

### Schedule, Timeline & Announcements (11 operasi)
| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/policy` | Kebijakan batas pendaftaran, jadwal rilis hasil, & jam server WIB |
| `GET` | `/api/timeline` | Daftar timeline kegiatan yang dipublikasikan |
| `PUT` | `/api/committee/settings/schedule` | Atur deadline, waktu rilis hasil (WIB), tautan WA, & info panitia |
| `GET` | `/api/committee/interviews` | Daftar seluruh jadwal interview (`draft`, `published`, `cancelled`) |
| `POST` | `/api/committee/interviews` | Buat jadwal interview umum baru |
| `PUT` | `/api/committee/interviews/{id}` | Ubah, publikasikan, atau batalkan jadwal interview |
| `GET` | `/api/committee/timeline` | Seluruh item timeline (termasuk draft) |
| `POST` | `/api/committee/timeline` | Tambah item timeline baru |
| `PUT` | `/api/committee/timeline/{id}` | Perbarui item timeline |
| `DELETE` | `/api/committee/timeline/{id}` | Hapus item timeline |
| `POST` | `/api/committee/announcements/publish` | Publikasikan pengumuman & kirim email otomatis (tanpa WA API) |

### Reports & Analytics (1 operasi)
| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/committee/reports` | Laporan real-time 40 kecamatan Kab. Bogor, usia 17–24, & 7 pendidikan |

### Theme & Branding (4 operasi)
| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/settings/theme` | Tema aktif, logo/cover, tahun periode, & 4 preset warna |
| `PUT` | `/api/committee/settings/theme` | Perbarui palet warna, tahun periode, & catatan pendaftaran |
| `POST` | `/api/committee/settings/branding/{kind}` | Unggah logo (PNG/JPG/WebP/SVG ≤ 150 KB) atau cover (JPG/PNG/WebP) |
| `POST` | `/api/committee/settings/theme/reset` | Pulihkan tema, logo, cover, & catatan ke bawaan |

### Assistant, ATS & Retention (7 operasi)
| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/faq` | Daftar FAQ resmi aktif, saran cepat, & Contact Person panitia |
| `POST` | `/api/assistant/ask` | Ajukan pertanyaan ke MOKA Assistant (guardrail + Gemini + fallback FAQ) |
| `GET` | `/api/committee/participants/{id}/ats-summary` | Ambil ringkasan personal ATS read-only (tanpa skor/ranking) |
| `PUT` | `/api/committee/participants/{id}/ats-summary` | Ditolak `405` — ringkasan ATS bersifat read-only |
| `PATCH` | `/api/committee/participants/{id}/ats-summary` | Ditolak `405` — ringkasan ATS bersifat read-only |
| `POST` | `/api/committee/participants/{id}/ats-summary/generate` | Buat ulang ringkasan ATS (Gemini AI atau fallback biodata) |
| `POST` | `/api/committee/retention/anonymize` | Retensi & anonimisasi data pribadi peserta pasca-seleksi (UU PDP) |

---

## 5. Cara Setup & Menjalankan Backend

1. **Install dependency**
   ```powershell
   cd backend
   npm install
   ```
2. **Siapkan file `backend/.env`**
   Salin dari `backend/.env.example`, lalu isi kredensial milik lingkungan masing-masing:
   - `DATABASE_URL` — URI Session Pooler PostgreSQL Supabase (pastikan project Supabase aktif/tidak *paused*).
   - `JWT_SECRET` — string acak panjang yang kuat.
   - `RECAPTCHA_SECRET_KEY` — untuk pengujian lokal/Swagger bisa memakai Google reCAPTCHA test secret key yang tercantum di `backend/.env.example`.
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` — kredensial Mailtrap Sandbox (dev) atau SMTP resmi.
   - `CORS_ORIGIN` — origin frontend, default `http://localhost:5173,http://127.0.0.1:5173`.
   - `GEMINI_API_KEY` — opsional (tanpa key, AI otomatis memakai fallback lokal).
   - `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` — opsional (tanpa keduanya, berkas disimpan di `backend/storage/private/`).
   > Jangan pernah meng-commit `backend/.env` ke Git. File tersebut sudah masuk `backend/.gitignore`.
3. **Jalankan skema database**
   Buka **Supabase → SQL Editor**, jalankan seluruh isi `backend/db/schema.sql`.
4. **Buat akun panitia awal (sekali saja)**
   ```powershell
   npm run seed:committee
   ```
   Akun default lokal (bisa diubah lewat env `SEED_COMMITTEE_EMAIL`, `SEED_COMMITTEE_PASSWORD`, `SEED_COMMITTEE_NAME`):
   - **Email:** `panitia@moka.local`
   - **Password:** `PanitiaMoka2026!`
5. **Jalankan server**
   ```powershell
   npm run dev
   ```
   Akses:
   - API Base: `http://localhost:4000`
   - Health Check: `http://localhost:4000/api/health`
   - Swagger UI: `http://localhost:4000/api-docs`

---

## 6. Keamanan & Checklist Sebelum Produksi

**Sudah diterapkan di kode:**
- Password `bcrypt` (12 rounds), token verifikasi & OTP disimpan sebagai hash.
- Sesi JWT tersimpan di cookie `HttpOnly` (`NFR-5.3.6`) dan tercatat di `user_sessions` (bisa dicabut saat logout/reset sandi).
- Rate limiting & penguncian OTP (`5` gagal → blokir `15` menit, cooldown `60` detik).
- RLS aktif di seluruh 13 tabel PostgreSQL.
- Signed URL berkas privat ≤ `5` menit (`NFR-5.3.4`), validasi magic bytes MIME, dan sanitasi XSS SVG (multipart & data URI JSON).
- Tidak ada WhatsApp API (`BR-5.5.15`), tidak ada opsi revisi dokumen pasca-kirim (`FR-4.4.5`/`FR-4.4.6`), tidak ada skor/ranking otomatis di ATS (`FR-4.5.3`/`FR-4.5.7`).

**Wajib diganti sebelum rilis staging/produksi:**
- Ganti `RECAPTCHA_SECRET_KEY` dengan kunci asli produksi dan aktifkan widget reCAPTCHA di frontend.
- Isi `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` agar berkas disimpan di bucket privat Supabase Storage (bukan disk lokal server).
- Ganti SMTP Mailtrap dengan layanan email produksi & ubah `COOKIE_SECURE=true` (`NODE_ENV=production`).
- Ubah password default akun panitia (`panitia@moka.local`).
- Perbarui isi tabel `faq_items` & info Contact Person sesuai data resmi mitra.
