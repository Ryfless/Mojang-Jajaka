# MOKA Backend API (Modul 1–8)

Backend REST API untuk portal **MOKA (Mojang Jajaka Kabupaten Bogor)** menggunakan **Node.js (v22+/24+)**, **Express 5**, **PostgreSQL (Supabase)**, **JWT + Cookie `HttpOnly`**, **Resend Email API**, **Google reCAPTCHA**, **Gemini AI (opsional dual-mode)**, dan **Swagger UI**.

Seluruh 8 modul telah diselaraskan dengan **SRS v0.6**, **RTM v1.1 (117 requirement)**, dan **`docs/LOGICAL_DATA_STRUCTURE.md`**.

---

## Ringkasan Modul (45 Path Unik / 53 Operasi API)

1. **Auth, Sesi & RBAC (`/api/auth/*`)** — Register + reCAPTCHA + direct link verifikasi, resend, login (`HttpOnly` cookie + JWT), lupa sandi OTP (5 menit, cooldown 60 dtk, 5x gagal blokir 15 mnt, `resetToken`), `GET /me`, `POST /logout` (revoke sesi + clear cookie), idle timeout CMS 30 menit, kunci `/register` saat deadline lewat, dan `GET /committee-check`.
2. **Skema Database 13 Tabel ([`db/schema.sql`](./db/schema.sql))** — Idempotent, RLS aktif di semua tabel, seed default `settings`, `timelines`, `faq_items`, dan script `npm run seed:committee`.
3. **Pendaftaran Wizard 3 Langkah (`/api/participant/application*`)** — Simpan draft bertahap (10 field, tinggi 1–300 cm, berat 25–250 kg, usia 17–24 th, 40 kecamatan Kab. Bogor, 7 kategori pendidikan) & kirim akhir (`draft` → `pending`, kunci permanen `read-only`).
4. **Private Storage, Signed URL, Template & Foto Profil** — Dual-mode storage (Supabase Private Storage atau fallback disk privat lokal + HMAC signed URL ≤ 5 menit), deteksi magic bytes (PDF/JPG/PNG/WebP), 5 berkas wajib + 1 opsional, 3 template resmi (`/api/templates`), dan foto profil terpisah dari pas foto 4×6.
5. **Portal Peserta & Hasil Seleksi** — `GET /api/participant/workspace` (isolasi ketat `owner_id`, masking hasil sebelum `selectionReleaseAt`) & `GET /api/participant/selection-result` (penanda `firstView` untuk animasi 3-2-1, info interview `published` & tautan WA hanya jika lolos).
6. **CMS Panitia (`/api/committee/*`)** — Dashboard metrik/antrean, direktori + filter + paginasi 10, detail peserta + signed URL, tinjau dokumen 1-klik (idempotent anti-duplikasi `review_history`), verifikasi fisik kapan saja, dan keputusan final (`accepted`/`rejected`, 0 opsi revisi).
7. **Jadwal (WIB), Timeline & Pengumuman Email** — `GET /api/policy`, `GET /api/timeline`, pengaturan `registrationDeadline` & `selectionReleaseAt` WIB, CRUD jadwal interview (`draft`/`published`/`cancelled`), CRUD timeline, dan publikasi pengumuman via **Resend Email API** (0 WhatsApp API).
8. **Laporan 40 Kecamatan, Tema/Branding, ATS AI, FAQ & Retensi UU PDP** — `GET /api/committee/reports`, tema/preset/5 warna kustom + upload logo (SVG ≤ 150 KB tersanitasi) & cover, ATS read-only (dual-mode **Gemini AI** / fallback biodata, tanpa skor/ranking, `PUT`/`PATCH` → `405`), FAQ + guardrail status pribadi (`POST /api/assistant/ask`), dan anonimisasi data (`POST /api/committee/retention/anonymize`).

---

## Cara Menjalankan Bersama Frontend

1. Pastikan file [`db/schema.sql`](./db/schema.sql) sudah dijalankan **1 kali** di Supabase SQL Editor.
2. Konfigurasi `backend/.env` (lihat [`backend/.env.example`](./.env.example)):
   - Wajib: `DATABASE_URL`, `JWT_SECRET`, `RECAPTCHA_SECRET_KEY`.
   - Email Resend: `RESEND_API_KEY`, `MAIL_FROM="MOKA Kabupaten Bogor <onboarding@resend.dev>"`, `FRONTEND_URL=http://localhost:5173` (ganti `MAIL_FROM` setelah memverifikasi domain di Resend).
   - Integrasi FE: `CORS_ORIGIN=http://localhost:5173,http://127.0.0.1:5173`, `COOKIE_SAME_SITE=lax`, `COOKIE_SECURE=false`.
   - Opsional Supabase Storage: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET=moka-documents` (kosong = otomatis pakai disk privat lokal `backend/storage/private/`).
   - Opsional AI ATS nyata: `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash` (kosong = otomatis fallback ringkasan biodata).
3. Jalankan seed akun panitia awal (opsional):
   ```bash
   cd backend
   npm run seed:committee
   ```
   *(Default: `panitia@moka.local` / `PanitiaMoka2026!`, dapat diubah via env `SEED_COMMITTEE_EMAIL` & `SEED_COMMITTEE_PASSWORD`.)*
4. Jalankan server backend:
   ```bash
   npm run dev
   ```
   - Health check: `GET http://localhost:4000/api/health`
   - Swagger UI: `http://localhost:4000/api-docs`
   - OpenAPI JSON: `http://localhost:4000/api-docs.json`
5. Di terminal lain, jalankan frontend (pastikan `frontend/.env` memiliki `VITE_API_BASE_URL=http://localhost:4000`):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   *(Kosongkan `VITE_API_BASE_URL` jika ingin kembali ke mode simulasi `localStorage`.)*
