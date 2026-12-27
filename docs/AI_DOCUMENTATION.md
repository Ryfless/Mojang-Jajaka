# Dokumentasi Fitur AI MOKA (ATS CV Summary & Chatbot FAQ)

Portal MOKA mengintegrasikan **2 fitur AI** berbasis **Google Gemini REST API** (tanpa SDK pihak ketiga, memakai `fetch` bawaan Node.js v24) dengan mekanisme **guardrail ketat** dan **fallback lokal otomatis** sehingga sistem tetap berjalan stabil meski API key kosong, kuota habis, atau jaringan bermasalah.

---

## 1. Ringkasan Model & Kepatuhan SRS/RTM

| Fitur | Pengguna | Model Default | Batas Timeout | Kepatuhan Wajib |
| :--- | :--- | :--- | :--- | :--- |
| **ATS CV Summary** | Panitia (`committee`) | `gemini-2.5-flash` (multimodal: teks + PDF/gambar CV maks. 5 MB) | `25` dtk (`<= 30` dtk, `NFR-5.1.4`) | Tanpa skor angka, tanpa persentase, tanpa ranking, read-only (`PUT`/`PATCH` → `405`), disclaimer wajib (`FR-4.5.3` – `FR-4.5.7`) |
| **MOKA Assistant (Chatbot FAQ)** | Publik & Peserta | `gemini-2.5-flash-lite` (ringan & cepat, *grounded* FAQ resmi) | `15` dtk (`<= 30` dtk) | Tolak pertanyaan status pribadi/kelulusan (`FR-4.7.4`, `FR-4.7.5`), hanya jawab dari `faq_items`, arahkan di luar FAQ ke Contact Person (`FR-4.7.6`) |

---

## 2. Lokasi File Khusus AI

**Backend:**
- `backend/src/utils/gemini.js` — klien REST Google Gemini (`isGeminiEnabled`, `summarizeCandidateWithGemini`, `answerFaqWithGemini`).
- `backend/src/services/extra.service.js` — orkestrasi `getParticipantAtsSummary` (cache DB + Gemini + fallback biodata) dan `askAssistant` (guardrail 3 lapis + `PERSONAL_STATUS_REGEX`).
- `backend/src/controllers/extra.controller.js` — handler HTTP ATS (`GET`, `POST /generate`, `405` read-only) & Chatbot (`GET /api/faq`, `POST /api/assistant/ask`).
- `backend/src/routes/committee.routes.js` — rute `/api/committee/participants/:id/ats-summary*`.
- `backend/src/routes/public.routes.js` — rute `/api/faq` dan `/api/assistant/ask`.
- `backend/src/config/env.js` — pembacaan konfigurasi `GEMINI_*` dan clamp timeout `3–30` detik.

**Frontend:**
- `frontend/src/components/moka/ai-cv-simulation.tsx` — komponen `LiveAtsPanel` pada tab **AI CV Assist** detail peserta panitia.
- `frontend/src/components/moka/assistant.tsx` — widget floating **MOKA Assistant** (saran FAQ dinamis, loading indicator, pencegahan kirim ganda).
- `frontend/src/services/moka-api-client.ts` — fungsi `apiFetchAtsSummary`, `apiRegenerateAtsSummary`, `apiFetchPublicFaq`, `apiAskAssistant`.

---

## 3. Arsitektur Fitur 1 — ATS CV Summary (Panitia)

### Alur Kerja
```mermaid
flowchart TD
    A["Panitia buka tab AI CV Assist"] --> B["GET /api/committee/participants/:id/ats-summary"]
    B --> C{"Ada cache di tabel ats_summaries?"}
    C -- "Ya (dan bukan /generate)" --> D["Kembalikan cache JSON (read-only)"]
    C -- "Tidak / POST /generate" --> E["Ambil biodata & buffer CV terbaru dari private storage"]
    E --> F{"GEMINI_API_KEY aktif?"}
    F -- "Ya" --> G["Panggil Gemini gemini-2.5-flash (inline_data CV <= 5 MB, temperature 0.2)"]
    G --> H{"Respons JSON valid?"}
    H -- "Ya" --> I["Simpan ats_summaries (is_simulation = false, provider = gemini)"]
    H -- "Tidak / Timeout / Error" --> J["Fallback template biodata (is_simulation = true)"]
    F -- "Tidak" --> J
    J --> K["Simpan ats_summaries (provider = fallback-template)"]
    I --> L["Tampilkan di LiveAtsPanel dengan badge Gemini AI"]
    K --> M["Tampilkan di LiveAtsPanel dengan badge Fallback Biodata"]
```

### Aturan Teknis Penting
- **Batas lampiran CV inline:** diselaraskan otomatis dengan `env.maxDocumentSizeBytes` (default `5 MB`), mendukung MIME `application/pdf`, `image/jpeg`, `image/png`, dan `image/webp`.
- **Output terstruktur:** `responseMimeType: "application/json"` dengan format `{"summaryText": "...", "highlights": ["..."]}`.
- **Read-only ketat:** `PUT` dan `PATCH` ke `/api/committee/participants/:id/ats-summary` selalu ditolak dengan HTTP `405 Method Not Allowed`.
- **Field terlarang dikunci `null`:** `score: null` dan `ranking: null`.

### Contoh Respons API (`GET` / `POST /generate`)
```json
{
  "id": "uuid-ats",
  "applicationId": "uuid-app",
  "ownerId": "uuid-user",
  "summaryText": "Ringkasan objektif 2-4 kalimat berdasarkan biodata dan isi CV peserta...",
  "highlights": [
    "Kategori: Mojang",
    "Usia: 21 tahun",
    "Tinggi/berat badan: 168 cm / 52 kg",
    "Pengalaman organisasi dan kepanitiaan dari CV"
  ],
  "sourceMetadata": {
    "provider": "gemini",
    "model": "gemini-2.5-flash",
    "cvAttached": true,
    "cvDocumentId": "uuid-doc",
    "cvFilename": "cv-peserta.pdf",
    "documentCount": 5
  },
  "score": null,
  "ranking": null,
  "isSimulation": false,
  "readOnly": true,
  "disclaimer": "Alat Bantu Peninjauan — Bukan Keputusan Resmi",
  "generatedAt": "2026-12-23T05:00:00.000Z"
}
```
- Jika `isSimulation: false` → UI menampilkan badge **Gemini AI**.
- Jika `isSimulation: true` → UI menampilkan badge **Fallback Biodata** (misal saat key belum diisi atau API Gemini sedang timeout).

---

## 4. Arsitektur Fitur 2 — MOKA Assistant Chatbot (Guardrail 3 Lapis)

### Alur Kerja
```mermaid
flowchart TD
    A["Pengguna kirim pertanyaan"] --> B["POST /api/assistant/ask"]
    B --> C{"Lapis 1: Regex PERSONAL_STATUS_REGEX?"}
    C -- "Cocok (status/kelulusan pribadi)" --> D["Tolak langsung (provider: policy-guardrail, outOfScope: true)"]
    C -- "Tidak" --> E{"Lapis 2: GEMINI_API_KEY aktif?"}
    E -- "Ya" --> F["Kirim pertanyaan + faq_items aktif + Contact Person ke gemini-2.5-flash-lite (temperature 0.1)"]
    F --> G{"Respons JSON valid?"}
    G -- "Ya" --> H["Kembalikan jawaban grounded (provider: gemini)"]
    G -- "Tidak / Timeout / Error" --> I["Lapis 3: Pencocokan skor keyword lokal di faq_items"]
    E -- "Tidak" --> I
    I --> J["Kembalikan jawaban atau rujuk Contact Person (provider: local-faq)"]
```

### Contoh Request & Response

**Request**
```json
{ "question": "Berapa tinggi badan minimal Mojang dan Jajaka?" }
```

**Skenario 1 — Pertanyaan FAQ cocok (`provider: "gemini"` atau `"local-faq"`)**
```json
{
  "matched": true,
  "outOfScope": false,
  "faqId": null,
  "answer": "Tinggi badan minimum untuk Mojang adalah 165 cm dan untuk Jajaka 170 cm dengan berat badan proporsional.",
  "contactPerson": {
    "name": "Sekretariat Panitia MOKA Kabupaten Bogor",
    "info": "Silakan gunakan MOKA Assistant terlebih dahulu..."
  },
  "provider": "gemini",
  "model": "gemini-2.5-flash-lite"
}
```

**Skenario 2 — Pertanyaan di luar cakupan FAQ**
```json
{
  "matched": false,
  "outOfScope": false,
  "answer": "Informasi tersebut belum tersedia dalam ketentuan FAQ resmi yang saya miliki. Silakan konfirmasikan langsung kepada Sekretariat Panitia MOKA Kabupaten Bogor.",
  "contactPerson": { "name": "...", "info": "..." },
  "provider": "gemini",
  "model": "gemini-2.5-flash-lite"
}
```

**Skenario 3 — Pertanyaan status pribadi / kelulusan (`Lapis 1 Guardrail`)**
```json
{
  "matched": false,
  "outOfScope": true,
  "faqId": null,
  "answer": "Maaf, MOKA Assistant tidak dapat menjawab pertanyaan status pribadi atau keputusan kelulusan. Silakan pantau melalui Dashboard Peserta atau hubungi Contact Person resmi panitia.",
  "contactPerson": { "name": "...", "info": "..." },
  "provider": "policy-guardrail",
  "model": null
}
```

---

## 5. Konfigurasi Variabel Lingkungan AI (`backend/.env`)

| Variabel | Default | Keterangan |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(kosong)* | API key dari Google AI Studio. **Jangan pernah ditulis ke `.env.example` atau Git.** |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model untuk ATS CV Summary (multimodal PDF/gambar) |
| `GEMINI_CHAT_MODEL` | `gemini-2.5-flash-lite` | Model ringan untuk MOKA Assistant Chatbot |
| `ATS_TIMEOUT_MS` | `25000` | Timeout request ATS (otomatis dibatasi `3000–30000` ms) |
| `CHAT_TIMEOUT_MS` | `15000` | Timeout request chatbot (otomatis dibatasi `3000–30000` ms) |

> **Catatan Kuota:** `gemini-2.5-flash` dan `gemini-2.5-flash-lite` tersedia pada tier gratis Google AI Studio. Jika suatu saat terkena *rate limit* (`429`), backend tidak akan crash dan otomatis turun ke fallback lokal (`fallback-template` / `local-faq`).

---

## 6. Mengelola Basis Pengetahuan FAQ & Contact Person (Data Mitra)

Saat ini tabel `faq_items` berisi **6 FAQ seed awal** hasil ekstraksi SRS/RTM (4 di antaranya tampil sebagai tombol saran cepat karena `is_suggestion = TRUE`). Saat data FAQ & Contact Person resmi dari mitra MOKA sudah tersedia, tim dapat langsung memperbaruinya di **Supabase → SQL Editor** tanpa perlu mengubah kode:

```sql
-- Tambah FAQ resmi baru dari mitra
INSERT INTO faq_items (question, keywords, answer, is_suggestion, sort_order, is_active)
VALUES (
  'Apakah ada biaya pendaftaran?',
  ARRAY['biaya', 'bayar', 'gratis', 'harga', 'pendaftaran'],
  'Isi jawaban resmi dari mitra di sini.',
  TRUE,
  7,
  TRUE
);

-- Nonaktifkan FAQ yang sudah tidak berlaku
UPDATE faq_items
SET is_active = FALSE
WHERE id = '<uuid-faq>';

-- Perbarui nama & informasi Contact Person resmi panitia
UPDATE settings
SET contact_person_name = 'Sekretariat MOKA Kabupaten Bogor',
    contact_person_info = 'WhatsApp resmi: 08xx-xxxx-xxxx | Instagram: @mokakabbogor'
WHERE id = 'moka-default';
```

---

## 7. Checklist Pengujian Fitur AI

- [ ] `GET /api/faq` mengembalikan daftar FAQ aktif, `suggestions`, dan `contactPerson`.
- [ ] `POST /api/assistant/ask` dengan pertanyaan syarat/dokumen → mengembalikan jawaban relevan (`provider: "gemini"` bila key aktif).
- [ ] `POST /api/assistant/ask` dengan *"Apakah saya lolos?"* → mengembalikan `outOfScope: true` dan `provider: "policy-guardrail"`.
- [ ] `POST /api/assistant/ask` dengan pertanyaan acak di luar FAQ → mengarahkan ke Contact Person.
- [ ] `GET /api/committee/participants/{id}/ats-summary` → mengembalikan `score: null`, `ranking: null`, `readOnly: true`, dan disclaimer resmi.
- [ ] `POST /api/committee/participants/{id}/ats-summary/generate` pada peserta ber-CV PDF → `sourceMetadata.cvAttached: true` dan badge UI **Gemini AI**.
- [ ] `PUT` atau `PATCH /api/committee/participants/{id}/ats-summary` → wajib ditolak HTTP `405`.
- [ ] Uji tanpa `GEMINI_API_KEY` → kedua fitur tetap berjalan normal lewat fallback lokal tanpa error 500.
