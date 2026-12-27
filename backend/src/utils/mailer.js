// Konfigurasi Resend Official Node SDK dan pengiriman email verifikasi, OTP, serta pengumuman seleksi.
// Memakai: src/config/env.js; dipakai oleh: src/services/{auth,schedule}.service.js.
const { Resend } = require('resend');
const env = require('../config/env');

const BATCH_LIMIT = 100;
const RATE_PACE_MS = 550;

let resendClient = null;

// Inisialisasi Resend client secara lazy agar server tidak crash bila RESEND_API_KEY belum diisi.
const getResendClient = () => {
  if (resendClient) return resendClient;
  if (!env.resendApiKey) {
    throw new Error('RESEND_API_KEY belum dikonfigurasi di backend/.env.');
  }
  resendClient = new Resend(env.resendApiKey);
  return resendClient;
};

// Hook khusus unit/integration test untuk menyuntikkan mock Resend client.
const setResendClientForTest = (client) => {
  resendClient = client || null;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Tentukan apakah error Resend layak dicoba ulang (429 / 5xx / error jaringan).
const isRetryableError = (error) => {
  if (!error) return false;
  const status = Number(error.statusCode || error.status || 0);
  const name = String(error.name || '');
  if (status === 429 || status >= 500) return true;
  if (
    name === 'rate_limit_exceeded' ||
    name === 'application_error' ||
    name === 'internal_server_error'
  ) {
    return true;
  }
  // Error jaringan (tanpa kode HTTP status).
  return status === 0 && !name;
};

// Format pesan error Resend yang ringkas dan informatif tanpa membocorkan kredensial.
const formatResendError = (error) => {
  const code = error?.name || error?.statusCode || error?.status || 'error';
  return `Resend gagal (${code}): ${error?.message || 'Kesalahan pengiriman email.'}`;
};

// Jalankan panggilan Resend SDK dengan exponential backoff untuk error sementara (429/5xx/jaringan).
const callResendWithRetry = async (fn, { maxAttempts = 3 } = {}) => {
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await fn();
      if (!result?.error) {
        return result?.data ?? null;
      }
      lastError = result.error;
      if (!isRetryableError(result.error) || attempt === maxAttempts) {
        throw new Error(formatResendError(result.error));
      }
    } catch (err) {
      // Jangan retry bila error berasal dari kegagalan validasi non-retryable di atas.
      if (lastError && !isRetryableError(lastError)) {
        throw err;
      }
      if (!err.statusCode && err.message?.startsWith('RESEND_API_KEY belum')) {
        throw err;
      }
      if (attempt === maxAttempts) {
        throw err.message?.startsWith('Resend gagal') ? err : new Error(formatResendError(err));
      }
    }
    const backoffMs = 600 * Math.pow(2, attempt - 1);
    await sleep(backoffMs);
  }
  throw new Error(formatResendError(lastError));
};

// Escape karakter HTML agar input nama/pesan pengguna aman dirender di template email.
const escapeHtml = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

// Bungkus konten email dalam tata letak HTML standar MOKA.
const layout = (title, body) => `
<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #eee;border-radius:8px">
  <h2 style="color:#7a1f1f;margin-top:0">${title}</h2>
  ${body}
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0" />
  <p style="font-size:12px;color:#888">Email ini dikirim otomatis oleh MOKA Kabupaten Bogor. Abaikan jika Anda tidak merasa melakukan permintaan ini.</p>
</div>`;

// Cetak link verifikasi / OTP ke terminal backend khusus mode development agar mudah diuji lokal.
const logDevMail = (label, details) => {
  if (env.nodeEnv !== 'development') return;
  console.info(`\n[dev-mail] ${label}`);
  for (const [key, value] of Object.entries(details)) {
    console.info(`  ${key}: ${value}`);
  }
  console.info('');
};

// Kirim satu email melalui Resend API dengan dukungan Idempotency-Key dan retry aman.
const sendEmail = async ({ to, subject, text, html, idempotencyKey }) => {
  const recipients = Array.isArray(to) ? to : [to];
  const payload = {
    from: env.mailFrom,
    to: recipients,
    subject,
    text,
    html,
  };
  const options = idempotencyKey
    ? { idempotencyKey: String(idempotencyKey).slice(0, 256) }
    : undefined;

  const data = await callResendWithRetry(() => getResendClient().emails.send(payload, options));
  console.info(`[mail] Email terkirim via Resend (id: ${data?.id || '-'})`);
  return data;
};

// Kirim email berisi direct link verifikasi akun yang berlaku sementara.
const sendVerificationEmail = async ({ to, name, link, expiresMinutes, idempotencyKey }) => {
  logDevMail('Verifikasi Email', {
    To: to,
    Expires: `${expiresMinutes} menit`,
    Link: link,
  });
  const safeName = escapeHtml(name);
  const safeLink = escapeHtml(link);
  return sendEmail({
    to,
    subject: 'Verifikasi Email Akun MOKA',
    text: `Halo ${name},\n\nKlik link berikut untuk memverifikasi email Anda (berlaku ${expiresMinutes} menit):\n${link}\n\nMOKA Kabupaten Bogor`,
    html: layout(
      'Verifikasi Email Anda',
      `<p>Halo <b>${safeName}</b>,</p>
       <p>Terima kasih telah mendaftar di portal MOKA. Klik tombol di bawah untuk memverifikasi email Anda. Link berlaku <b>${expiresMinutes} menit</b> dan hanya dapat digunakan satu kali.</p>
       <p style="text-align:center;margin:28px 0"><a href="${safeLink}" style="background:#7a1f1f;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none">Verifikasi Email</a></p>
       <p style="font-size:12px;word-break:break-all">Atau salin link ini: ${safeLink}</p>`,
    ),
    idempotencyKey,
  });
};

// Kirim email berisi kode OTP 6 digit untuk alur reset kata sandi.
const sendOtpEmail = async ({ to, name, otp, expiresMinutes, idempotencyKey }) => {
  logDevMail('OTP Reset Kata Sandi', {
    To: to,
    Expires: `${expiresMinutes} menit`,
    OTP: otp,
  });
  const safeName = escapeHtml(name);
  const safeOtp = escapeHtml(otp);
  return sendEmail({
    to,
    subject: 'Kode OTP Reset Kata Sandi MOKA',
    text: `Halo ${name},\n\nKode OTP reset kata sandi Anda: ${otp}\nBerlaku ${expiresMinutes} menit. Jangan bagikan kode ini kepada siapa pun.\n\nMOKA Kabupaten Bogor`,
    html: layout(
      'Reset Kata Sandi',
      `<p>Halo <b>${safeName}</b>,</p>
       <p>Gunakan kode OTP berikut untuk mereset kata sandi Anda. Kode berlaku <b>${expiresMinutes} menit</b>.</p>
       <p style="text-align:center;font-size:32px;letter-spacing:8px;font-weight:bold;margin:28px 0">${safeOtp}</p>
       <p>Jangan bagikan kode ini kepada siapa pun, termasuk panitia.</p>`,
    ),
    idempotencyKey,
  });
};

// Bangun payload email pengumuman seleksi untuk satu penerima.
const buildAnnouncementPayload = ({ to, name, title, message, portalUrl }) => {
  const targetUrl = portalUrl || env.frontendUrl;
  const safeName = escapeHtml(name);
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message).replace(/\r?\n/g, '<br />');
  const safeUrl = escapeHtml(targetUrl);

  return {
    from: env.mailFrom,
    to: [to],
    subject: title,
    text: `Halo ${name},\n\n${message}\n\nLihat detail melalui portal MOKA: ${targetUrl}\n\nMOKA Kabupaten Bogor`,
    html: layout(
      safeTitle,
      `<p>Halo <b>${safeName}</b>,</p>
       <p>${safeMessage}</p>
       <p style="text-align:center;margin:28px 0"><a href="${safeUrl}" style="background:#7a1f1f;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none">Buka Portal MOKA</a></p>`,
    ),
  };
};

// Kirim satu email notifikasi pengumuman hasil atau informasi seleksi ke peserta terkait (FR-4.6.4).
const sendAnnouncementEmail = async ({ to, name, title, message, portalUrl, idempotencyKey }) => {
  logDevMail('Pengumuman Email', {
    To: to,
    Subject: title,
  });
  const payload = buildAnnouncementPayload({ to, name, title, message, portalUrl });
  return sendEmail({
    to: payload.to,
    subject: payload.subject,
    text: payload.text,
    html: payload.html,
    idempotencyKey,
  });
};

// Kirim pengumuman massal memakai Resend Batch API (maks 100/chunk) dengan fallback per-penerima bila chunk ditolak.
const sendAnnouncementBatch = async (recipients = [], { title, message, portalUrl, batchId }) => {
  if (!Array.isArray(recipients) || recipients.length === 0) {
    return { sentCount: 0, failedCount: 0 };
  }

  let sentCount = 0;
  let failedCount = 0;
  const safeBatchId = String(batchId || Date.now());
  const targetUrl = portalUrl || env.frontendUrl;

  for (let offset = 0; offset < recipients.length; offset += BATCH_LIMIT) {
    const chunkIndex = Math.floor(offset / BATCH_LIMIT);
    const chunk = recipients.slice(offset, offset + BATCH_LIMIT);
    const payloads = chunk.map((r) =>
      buildAnnouncementPayload({
        to: r.email,
        name: r.name,
        title,
        message,
        portalUrl: targetUrl,
      }),
    );

    try {
      await callResendWithRetry(() =>
        getResendClient().batch.send(payloads, {
          idempotencyKey: `announcement-batch/${safeBatchId}/${chunkIndex}`.slice(0, 256),
        }),
      );
      sentCount += chunk.length;
      console.info(
        `[mail] Batch pengumuman terkirim via Resend (chunk #${chunkIndex + 1}, jumlah: ${chunk.length})`,
      );
      if (offset + BATCH_LIMIT < recipients.length) {
        await sleep(RATE_PACE_MS);
      }
    } catch (batchErr) {
      if (chunk.length <= 1) {
        console.error('[mail] Gagal mengirim email pengumuman:', batchErr.message);
        failedCount += chunk.length;
        continue;
      }
      // Fallback per-penerima dengan jeda aman agar penerima valid tetap menerima email walau sebagian ditolak.
      console.warn(
        `[mail] Batch #${chunkIndex + 1} gagal (${batchErr.message}); mencoba kirim satu per satu...`,
      );
      for (let i = 0; i < chunk.length; i += 1) {
        const r = chunk[i];
        try {
          await sendAnnouncementEmail({
            to: r.email,
            name: r.name,
            title,
            message,
            portalUrl: targetUrl,
            idempotencyKey: `announcement/${safeBatchId}/${offset + i}`,
          });
          sentCount += 1;
        } catch (singleErr) {
          console.error(`[mail] Gagal kirim pengumuman ke ${r.email}:`, singleErr.message);
          failedCount += 1;
        }
        if (i + 1 < chunk.length) {
          await sleep(RATE_PACE_MS);
        }
      }
    }
  }

  return { sentCount, failedCount };
};

module.exports = {
  sendEmail,
  sendVerificationEmail,
  sendOtpEmail,
  sendAnnouncementEmail,
  sendAnnouncementBatch,
  setResendClientForTest,
};
