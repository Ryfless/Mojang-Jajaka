# Panduan Integrasi Frontend ↔ Backend MOKA

Dokumen ini menjelaskan cara kerja integrasi antara **Frontend (`frontend/`)** dan **Backend (`backend/`)**, pemetaan endpoint, cara menjalankan keduanya secara lokal, checklist pengujian end-to-end untuk rekan tim/QA, serta daftar fitur yang sudah terhubung maupun endpoint backend yang belum memiliki UI.

---

## 1. Arsitektur Dual-Mode Frontend

Frontend dirancang mendukung **2 mode otomatis** yang dikendalikan oleh variabel `VITE_API_BASE_URL` di `frontend/.env`:

| Kondisi `VITE_API_BASE_URL` | Mode Aktif | Penyimpanan Data & Sesi |
| :--- | :--- | :--- |
| Terisi (mis. `http://localhost:4000`) | **Mode Backend Nyata** (`isBackendMode = true`) | Server Backend + PostgreSQL Supabase + Cookie `HttpOnly` (0 token di `localStorage`) |
| Kosong / tidak ada `frontend/.env` | **Mode Demo Frontend-Only** (`isBackendMode = false`) | Data dummy di `localStorage` browser |

Mekanisme deteksi berada di:
- `frontend/src/services/moka-api-client.ts` — fungsi `isBackendEnabled()` dan seluruh panggilan HTTP ke backend.
- `frontend/src/services/moka-mock-service.ts` — delegator `mokaApi(action, data, roleContext)` yang otomatis memanggil `apiMokaRequest(...)` saat `isBackendMode === true`.

---

## 2. Keamanan Sesi, CORS & File yang Terintegrasi

- **Cookie `HttpOnly` (`NFR-5.3.6`):** Backend menerbitkan cookie `moka_access_token` saat login. Frontend **tidak menyimpan JWT di `localStorage` atau `sessionStorage`**.
- **Credentials lintas origin:**
  - `requestJson` memakai `credentials: 'include'` pada `fetch`.
  - `apiUploadDocument` memakai `xhr.withCredentials = true` (dengan dukungan progress bar unggah).
  - `apiUploadAvatar` memakai `credentials: 'include'`.
- **CORS Backend:** `backend/.env` wajib memuat origin frontend pada `CORS_ORIGIN` (default: `http://localhost:5173,http://127.0.0.1:5173`).

**File frontend yang telah terhubung ke backend:**
- `frontend/.env.example` — template env frontend (`VITE_API_BASE_URL`, `VITE_RECAPTCHA_TEST_TOKEN`).
- `frontend/src/services/moka-api-client.ts` — klien HTTP lengkap ke backend.
- `frontend/src/services/moka-mock-service.ts` — switch dual-mode `isBackendMode`.
- `frontend/src/components/moka/auth.tsx` — sinkronisasi kebijakan publik (`/api/policy`), register + verifikasi email, tombol **Kirim ulang email verifikasi**, login cookie `HttpOnly`, teks khusus mode backend.
- `frontend/src/components/moka/forgot-password.tsx` — sinkronisasi tema publik (`/api/settings/theme`), alur lupa sandi 3 langkah (email → OTP 6 digit → sandi baru).
- `frontend/src/components/moka/workspace.tsx` — muat sesi & workspace nyata sesuai peran.
- `frontend/src/components/moka/participant.tsx` — simpan draft, upload 5+1 dokumen, submit dengan `{ declaration: true }`.
- `frontend/src/components/moka/committee.tsx` — dashboard, direktori, review 1-klik, keputusan final, jadwal interview (termasuk pembatalan eksplisit `status: 'cancelled'`).
- `frontend/src/components/moka/assistant.tsx` — tarik saran dari `GET /api/faq`, kirim tanya ke `POST /api/assistant/ask`, indikator loading & pencegahan kirim ganda.
- `frontend/src/components/moka/ai-cv-simulation.tsx` — panel `LiveAtsPanel` membaca/memperbarui ringkasan Gemini AI tanpa skor/ranking.
- `frontend/src/components/moka/file-preview.tsx` — label `"Dokumen tersimpan"` pada mode backend.

---

## 3. Peta Mapping Aksi Frontend ↔ Endpoint Backend

### A. Via `mokaApi(action, data, roleContext)`
| Aksi Frontend | Method | Endpoint Backend |
| :--- | :--- | :--- |
| `session` | `GET` | `/api/auth/me` |
| `login` | `POST` | `/api/auth/login` |
| `signup` | `POST` | `/api/auth/register` (mengembalikan `requiresEmailVerification: true`) |
| `logout` | `POST` | `/api/auth/logout` |
| `forgot-password-request` | `POST` | `/api/auth/forgot-password` |
| `forgot-password-verify` | `POST` | `/api/auth/verify-otp` |
| `forgot-password-reset` | `POST` | `/api/auth/reset-password` |
| `workspace` (`committee`) | `GET` | `/api/committee/workspace` |
| `workspace` (`participant`) | `GET` | `/api/participant/workspace` |
| `policy` | `GET` | `/api/policy` (panitia) atau `/api/participant/workspace` (peserta) |
| `selection-result` | `GET` | `/api/participant/selection-result` |
| `save` | `PUT` | `/api/participant/application` |
| `submit` | `POST` | `/api/participant/application/submit` |
| `avatar-reset` | `DELETE` | `/api/participant/profile-photo` |
| `settings` | `PUT` | `/api/committee/settings/schedule` |
| `theme-settings` | `PUT` | `/api/committee/settings/theme` |
| `theme-reset` | `POST` | `/api/committee/settings/theme/reset` |
| `review-document` | `PATCH` | `/api/committee/documents/:id/review` |
| `review` | `PATCH` | `/api/committee/applications/:id/decision` |
| `schedule` (baru) | `POST` | `/api/committee/interviews` |
| `schedule` (ubah / batal) | `PUT` | `/api/committee/interviews/:id` |

### B. Helper Langsung di `moka-api-client.ts`
| Fungsi Frontend | Method | Endpoint Backend |
| :--- | :--- | :--- |
| `apiFetchPublicPolicy()` | `GET` | `/api/policy` |
| `apiFetchPublicTheme()` | `GET` | `/api/settings/theme` |
| `apiFetchPublicFaq()` | `GET` | `/api/faq` |
| `apiResendVerification(email)` | `POST` | `/api/auth/resend-verification` |
| `apiAskAssistant(question)` | `POST` | `/api/assistant/ask` |
| `apiFetchAtsSummary(applicationId)` | `GET` | `/api/committee/participants/:id/ats-summary` |
| `apiRegenerateAtsSummary(applicationId)` | `POST` | `/api/committee/participants/:id/ats-summary/generate` |
| `apiUploadDocument(kind, file, onProgress)` | `POST` | `/api/participant/documents/:kind` (`multipart/form-data`) |
| `apiUploadAvatar(file)` | `POST` | `/api/participant/profile-photo` (`multipart/form-data`) |

---

## 4. Cara Menjalankan Fullstack Lokal (Untuk Rekan Tim / Tester)

### Persiapan Awal
1. Pastikan project **Supabase** sedang aktif (tidak *paused*) dan `backend/db/schema.sql` sudah pernah dijalankan di SQL Editor.
2. Buat `backend/.env` dari `backend/.env.example` lalu isi `DATABASE_URL`, `JWT_SECRET`, `RECAPTCHA_SECRET_KEY`, `SMTP_*` (Mailtrap), dan opsional `GEMINI_API_KEY`.
3. Buat `frontend/.env` dari `frontend/.env.example`:
   ```env
   VITE_API_BASE_URL=http://localhost:4000
   VITE_RECAPTCHA_TEST_TOKEN=test-token
   ```

### Jalankan 2 Terminal

**Terminal 1 — Backend (Port `4000`)**
```powershell
cd backend
npm install
npm run seed:committee
npm run dev
```
> `npm run seed:committee` cukup dijalankan sekali untuk membuat akun panitia default: `panitia@moka.local` / `PanitiaMoka2026!`.
> Tunggu sampai muncul `[db] Terhubung ke PostgreSQL` dan `MOKA backend berjalan di http://localhost:4000`.

**Terminal 2 — Frontend (Port `5173`)**
```powershell
cd frontend
npm install
npm run dev
```
Buka:
- Aplikasi Web: `http://localhost:5173`
- Swagger API Docs: `http://localhost:4000/api-docs`

### Tanda FE Sudah Benar-Benar Terhubung ke BE
- Di halaman login, teks *"Mode frontend-only: verifikasi login dilewati..."* **tidak muncul**.
- Di DevTools browser (`F12 → Tab Network`), aksi login/daftar/chatbot mengirim request ke `http://localhost:4000/api/...`.

---

## 5. Checklist Uji Integrasi End-to-End (QA)

1. **Registrasi & Verifikasi Email**
   - Daftar akun peserta baru di `/daftar` → cek email verifikasi masuk di **Mailtrap Sandbox**.
   - Coba login sebelum klik link → harus ditolak `403` dan muncul tombol **Kirim ulang email verifikasi**.
   - Klik link verifikasi di Mailtrap → login kembali → berhasil masuk `/peserta`.
2. **Lupa Kata Sandi (OTP 6 Digit)**
   - Buka `/lupa-kata-sandi` → masukkan email terverifikasi → cek OTP 6 digit di Mailtrap.
   - Uji OTP salah (counter sisa percobaan), lalu OTP benar → ubah sandi → login dengan sandi baru.
3. **Wizard Pendaftaran Peserta & Auto-Lock**
   - Isi biodata (usia 17–24, tinggi, berat, kecamatan, pendidikan) → simpan draft → refresh halaman → data tetap tersimpan dari server.
   - Unggah 5 dokumen wajib (termasuk CV PDF) & coba unggah foto profil terpisah.
   - Centang pernyataan & kirim pendaftaran → status berubah menjadi `pending` dan formulir terkunci permanen (read-only).
4. **CMS Panitia**
   - Login dengan `panitia@moka.local` / `PanitiaMoka2026!`.
   - Buka dashboard → cek metrik & antrean sesuai data Supabase.
   - Buka detail peserta → tab **Dokumen** → klik **Tinjau** pada 5 dokumen wajib (otomatis `received` + pratinjau file).
   - Coba tetapkan keputusan **Lolos administrasi** (wajib 5/5 dokumen ditinjau + checkbox konfirmasi) atau **Tidak lolos** (wajib catatan).
   - Tab **Jadwal** → buat jadwal interview, publikasikan, lalu uji **Batalkan jadwal**.
   - Tab **Pengaturan jadwal & batas pendaftaran** → simpan perubahan dan cek sinkronisasi di halaman `/daftar`.
   - Menu **Pengaturan tema** → ganti preset/logo/cover, simpan, lalu cek perubahan ikut tampil di halaman login & `/lupa-kata-sandi`.
   - Menu **Laporan** → cek grafik 40 kecamatan Kab. Bogor & demografi.
5. **Dual-AI**
   - Klik **MOKA Assistant** di pojok kanan bawah:
     - Tanya pertanyaan umum (mis. *"Syarat tinggi badan Mojang dan Jajaka?"*) → muncul indikator loading lalu dijawab.
     - Tanya status pribadi (mis. *"Apakah saya lolos?"*) → langsung ditolak guardrail.
   - Di detail peserta panitia, buka tab **AI CV Assist** → cek badge **Gemini AI** (atau **Fallback Biodata** jika API key tidak diisi), tanpa skor/ranking, serta uji tombol **Perbarui ringkasan AI**.

---

## 6. Status Cakupan UI vs Backend

Seluruh **53 operasi API** sudah tersedia dan terdokumentasi di Swagger UI. Berikut endpoint backend yang sudah siap namun **belum memiliki form/tombol UI** di frontend (bisa ditambahkan bertahap atau diuji lewat `/api-docs`):

| Fitur | Endpoint Backend | Status UI Frontend |
| :--- | :--- | :--- |
| Verifikasi dokumen fisik (saat wawancara) | `PATCH /api/committee/documents/:id/physical-verify` | Belum ada tombol UI |
| Broadcast pengumuman email massal | `POST /api/committee/announcements/publish` | Belum ada form UI |
| Input tautan Grup WA & info Contact Person | `PUT /api/committee/settings/schedule` | Form UI baru memuat deadline & rilis hasil |
| Manajemen timeline kegiatan dinamis (CRUD) | `GET/POST/PUT/DELETE /api/committee/timeline` | Belum ada halaman UI |
| Retensi / anonimisasi data UU PDP | `POST /api/committee/retention/anonymize` | Belum ada tombol UI |

---

## 7. Troubleshooting Umum

| Gejala | Penyebab Umum | Solusi |
| :--- | :--- | :--- |
| Frontend masih pakai data dummy / muncul *"Mode frontend-only"* | `frontend/.env` belum ada atau `VITE_API_BASE_URL` kosong | Buat `frontend/.env`, isi `VITE_API_BASE_URL=http://localhost:4000`, lalu restart `npm run dev` |
| Error CORS / cookie tidak terkirim | URL browser tidak cocok dengan `CORS_ORIGIN` | Pastikan origin browser (`http://localhost:5173`) tercantum di `CORS_ORIGIN` pada `backend/.env` |
| Backend crash saat start (`password authentication failed` / timeout) | `DATABASE_URL` salah atau project Supabase sedang *paused* | Resume project di dashboard Supabase & cek URI Session Pooler tanpa tanda kurung `[...]` |
| Login panitia gagal | Akun panitia belum dibuat di DB | Jalankan `npm run seed:committee` di folder `backend/` |
| Login peserta ditolak `403` | Link verifikasi email belum diklik | Buka **Mailtrap Sandbox** lalu klik tombol **Verifikasi Email**, atau tekan **Kirim ulang email verifikasi** |
| Pratinjau dokumen gagal setelah pindah server | `backend/storage/private/` bersifat lokal per komputer | Gunakan Supabase Private Storage (`SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`) untuk testing bersama lintas komputer |
