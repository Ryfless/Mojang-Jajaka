// Utilitas enkripsi simetris AES-256-GCM untuk menyimpan API Key LLM dengan aman di database.
// Memakai: src/config/env.js; dipakai oleh: src/services/llmConfig.service.js.
const crypto = require('crypto');
const env = require('../config/env');

const PREFIX = 'v1';

// Turunkan kunci 32-byte secara deterministik dari LLM_ENCRYPTION_KEY atau JWT_SECRET.
const getDerivedKey = () => {
  const source = env.llmAdmin.encryptionKey || env.jwtSecret;
  return crypto.createHash('sha256').update(String(source)).digest();
};

// Enkripsi teks rahasia (API key) menjadi format v1:<ivHex>:<authTagHex>:<cipherHex>.
const encryptSecret = (plaintext) => {
  const value = String(plaintext || '').trim();
  if (!value) return '';

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getDerivedKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
};

// Dekripsi string terenkripsi v1:... kembali menjadi teks rahasia asli.
const decryptSecret = (encoded) => {
  if (!encoded || typeof encoded !== 'string') return '';
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error('Format API key terenkripsi tidak valid.');
  }

  const [, ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getDerivedKey(),
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
};

// Samarkan API key agar aman ditampilkan di antarmuka dashboard tanpa membocorkan nilai asli.
const maskSecret = (plaintext) => {
  const value = String(plaintext || '').trim();
  if (!value) return '';
  if (value.length <= 8) return '••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
};

module.exports = { encryptSecret, decryptSecret, maskSecret };
