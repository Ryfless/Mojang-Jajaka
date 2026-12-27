// Engine RAG Hybrid-Ready (default PostgreSQL FTS Indonesia + opsi Semantic Embedding & RRF).
// Memakai: pdf-parse@1.1.1, db.js, httpError.js, env.js, llmClient.js, llmConfig.service.js.
const pdfParse = require('pdf-parse');

const db = require('../config/db');
const HttpError = require('../utils/httpError');
const { estimateTokens, generateEmbedding } = require('../utils/llmClient');
const { getLlmConfig, bumpKbVersion } = require('./llmConfig.service');

// Bersihkan null byte (\u0000) dan rapikan spasi/baris baru agar aman disimpan di PostgreSQL TEXT.
const sanitizeExtractedText = (raw) =>
  String(raw || '')
    .replace(/\u0000/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

// Ekstrak teks dan jumlah halaman dari buffer PDF beserta deteksi dini PDF hasil scan.
const extractPdfText = async (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new HttpError(400, 'Berkas PDF kosong.');
  }
  let parsed;
  try {
    // Salin ke Uint8Array bersih (byteOffset 0) untuk menghindari bug pool Buffer pada pdf-parse/pdf.js di Node 22.
    parsed = await pdfParse(new Uint8Array(buffer));
  } catch (err) {
    throw new HttpError(400, `Gagal membaca isi PDF: ${err.message}`);
  }
  const pageCount = Math.max(Number(parsed?.numpages) || 1, 1);
  const text = sanitizeExtractedText(parsed?.text || '');
  const avgCharsPerPage = text.length / pageCount;
  const isScannedWarning = avgCharsPerPage < 50;
  return { text, pageCount, isScannedWarning };
};

// Pecah teks menjadi chunk dengan prioritas batas paragraf -> kalimat -> kata plus overlap terkontrol.
const chunkText = (text, { chunkSize = 900, chunkOverlap = 150, pageCount = 1 } = {}) => {
  const clean = sanitizeExtractedText(text);
  if (!clean) return [];

  const size = Math.min(Math.max(Number(chunkSize) || 900, 200), 4000);
  const overlap = Math.min(Math.max(Number(chunkOverlap) || 150, 0), Math.floor(size * 0.6));

  const chunks = [];
  let cursor = 0;
  let chunkIndex = 0;

  while (cursor < clean.length) {
    let end = Math.min(cursor + size, clean.length);
    if (end < clean.length) {
      const windowSlice = clean.slice(cursor, end);
      const minBreak = Math.floor(size * 0.55);
      const paraIdx = windowSlice.lastIndexOf('\n\n');
      const sentenceIdx = Math.max(
        windowSlice.lastIndexOf('. '),
        windowSlice.lastIndexOf('? '),
        windowSlice.lastIndexOf('! '),
        windowSlice.lastIndexOf('\n'),
      );
      const spaceIdx = windowSlice.lastIndexOf(' ');

      if (paraIdx >= minBreak) {
        end = cursor + paraIdx + 2;
      } else if (sentenceIdx >= minBreak) {
        end = cursor + sentenceIdx + 1;
      } else if (spaceIdx >= minBreak) {
        end = cursor + spaceIdx + 1;
      }
    }

    const piece = clean.slice(cursor, end).trim();
    if (piece.length > 0) {
      const progress = clean.length > 0 ? cursor / clean.length : 0;
      const pageNumber = Math.min(pageCount, Math.max(1, Math.floor(progress * pageCount) + 1));
      chunks.push({
        chunkIndex,
        pageNumber,
        content: piece,
        tokenEstimate: estimateTokens(piece),
      });
      chunkIndex += 1;
    }

    if (end >= clean.length) break;
    const nextCursor = Math.max(end - overlap, cursor + 1);
    cursor = nextCursor;
  }

  return chunks;
};

// Selesaikan kredensial embedding aktif HANYA dari konfigurasi dashboard (tidak memakai .env).
const resolveEmbeddingTarget = (config) => {
  if (!config?.semanticEnabled) return null;
  const providerType = config.embeddingProviderType || 'openai_compatible';
  const model = String(config.embeddingModel || '').trim();
  if (!model) return null;

  if (providerType === 'gemini') {
    const apiKey = config.embeddingApiKey || (config.providerType === 'gemini' ? config.apiKey : '') || '';
    if (!apiKey) return null;
    return { providerType, baseUrl: '', apiKey, model };
  }

  const baseUrl = config.embeddingBaseUrl || config.baseUrl || '';
  const apiKey = config.embeddingApiKey || config.apiKey || '';
  if (!baseUrl) return null;
  return { providerType, baseUrl, apiKey, model };
};

// Hitung vektor embedding secara opsional per batch kecil tanpa menggagalkan ingest bila API embedding bermasalah.
const computeChunkEmbeddingsIfEnabled = async (chunks, config) => {
  const target = resolveEmbeddingTarget(config);
  if (!target || chunks.length === 0) {
    return { embeddings: chunks.map(() => null), embeddingWarning: null };
  }

  const embeddings = new Array(chunks.length).fill(null);
  let warning = null;
  const batchSize = 3;

  for (let i = 0; i < chunks.length; i += batchSize) {
    const slice = chunks.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (chunk, offset) => {
        try {
          const vec = await generateEmbedding({
            providerType: target.providerType,
            baseUrl: target.baseUrl,
            apiKey: target.apiKey,
            model: target.model,
            text: chunk.content,
            timeoutMs: 12000,
          });
          embeddings[i + offset] = vec;
        } catch (err) {
          warning = `Sebagian/seluruh embedding gagal dihitung (FTS tetap aktif): ${err.message}`;
        }
      }),
    );
    if (warning) break;
  }

  return { embeddings, embeddingWarning: warning };
};

// Simpan chunk dan search_vector (kombinasi stemmer Indonesian + Simple) dalam transaksi.
const insertChunksForDocument = async (client, documentId, chunks, embeddings = []) => {
  for (let i = 0; i < chunks.length; i += 1) {
    const c = chunks[i];
    const vec = Array.isArray(embeddings[i]) && embeddings[i].length > 0 ? embeddings[i] : null;
    await client.query(
      `INSERT INTO rag_chunks (
         document_id, chunk_index, page_number, content, token_estimate, search_vector, embedding
       ) VALUES (
         $1, $2, $3, $4, $5,
         to_tsvector('indonesian', $4) || to_tsvector('simple', $4),
         $6::real[]
       )`,
      [documentId, c.chunkIndex, c.pageNumber, c.content, c.tokenEstimate, vec],
    );
  }
};

// Format baris dokumen untuk respons dashboard (tanpa mengirim raw_text besar).
const mapDocumentRow = (row) => ({
  id: row.id,
  title: row.title,
  sourceType: row.source_type,
  filename: row.filename,
  fileSizeBytes: Number(row.file_size_bytes || 0),
  mimeType: row.mime_type,
  pageCount: Number(row.page_count || 1),
  chunkCount: Number(row.chunk_count || 0),
  isActive: Boolean(row.is_active),
  isScannedWarning: Boolean(row.is_scanned_warning),
  status: row.status,
  errorMessage: row.error_message,
  textLength: Number(row.text_length || 0),
  embeddedChunkCount: Number(row.embedded_chunk_count || 0),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// Ingest dokumen PDF menjadi knowledge base RAG.
const ingestPdfDocument = async ({ title, file }) => {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new HttpError(400, 'Berkas PDF wajib diunggah.');
  }
  if (file.detectedMime !== 'application/pdf') {
    throw new HttpError(400, 'Format berkas harus berupa PDF valid (%PDF-).');
  }

  const { text, pageCount, isScannedWarning } = await extractPdfText(file.buffer);
  if (text.length < 10) {
    throw new HttpError(
      400,
      'PDF tidak memiliki lapisan teks yang terbaca (kemungkinan hasil scan gambar). Gunakan PDF berbasis teks atau tempel teks manual.',
    );
  }

  const config = await getLlmConfig({ includeSecrets: true });
  const chunks = chunkText(text, {
    chunkSize: config.ragChunkSize,
    chunkOverlap: config.ragChunkOverlap,
    pageCount,
  });
  const { embeddings, embeddingWarning } = await computeChunkEmbeddingsIfEnabled(chunks, config);

  const cleanTitle = String(title || file.originalName.replace(/\.pdf$/i, '') || 'Dokumen PDF')
    .trim()
    .slice(0, 200);

  const doc = await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO rag_documents (
         title, source_type, filename, file_size_bytes, mime_type, raw_text,
         page_count, chunk_count, is_active, is_scanned_warning, status
       ) VALUES ($1, 'pdf', $2, $3, 'application/pdf', $4, $5, $6, TRUE, $7, 'ready')
       RETURNING *, char_length(raw_text) AS text_length`,
      [cleanTitle, file.originalName, file.size, text, pageCount, chunks.length, isScannedWarning],
    );
    await insertChunksForDocument(client, rows[0].id, chunks, embeddings);
    await bumpKbVersion(client);
    return rows[0];
  });

  const embeddedChunkCount = embeddings.filter(Boolean).length;
  return {
    document: mapDocumentRow({ ...doc, embedded_chunk_count: embeddedChunkCount }),
    warning:
      embeddingWarning ||
      (isScannedWarning
        ? 'Sebagian halaman PDF memiliki sedikit teks (kemungkinan mengandung gambar/scan). Periksa hasil chunks.'
        : null),
  };
};

// Ingest knowledge manual berupa teks biasa atau Markdown.
const ingestTextDocument = async ({ title, content, sourceType = 'text' }) => {
  const cleanTitle = String(title || '').trim().slice(0, 200);
  if (!cleanTitle) {
    throw new HttpError(400, 'Judul dokumen wajib diisi.');
  }
  const cleanText = sanitizeExtractedText(content);
  if (cleanText.length < 15) {
    throw new HttpError(400, 'Isi teks minimal 15 karakter agar bermakna sebagai knowledge base.');
  }
  const normalizedType = sourceType === 'markdown' ? 'markdown' : 'text';
  const config = await getLlmConfig({ includeSecrets: true });
  const chunks = chunkText(cleanText, {
    chunkSize: config.ragChunkSize,
    chunkOverlap: config.ragChunkOverlap,
    pageCount: 1,
  });
  const { embeddings, embeddingWarning } = await computeChunkEmbeddingsIfEnabled(chunks, config);

  const doc = await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO rag_documents (
         title, source_type, filename, file_size_bytes, mime_type, raw_text,
         page_count, chunk_count, is_active, is_scanned_warning, status
       ) VALUES ($1, $2, NULL, $3, $4, $5, 1, $6, TRUE, FALSE, 'ready')
       RETURNING *, char_length(raw_text) AS text_length`,
      [
        cleanTitle,
        normalizedType,
        Buffer.byteLength(cleanText, 'utf8'),
        normalizedType === 'markdown' ? 'text/markdown' : 'text/plain',
        cleanText,
        chunks.length,
      ],
    );
    await insertChunksForDocument(client, rows[0].id, chunks, embeddings);
    await bumpKbVersion(client);
    return rows[0];
  });

  return {
    document: mapDocumentRow({ ...doc, embedded_chunk_count: embeddings.filter(Boolean).length }),
    warning: embeddingWarning,
  };
};

// Ambil seluruh daftar dokumen knowledge base beserta statistik total chunk.
const listDocuments = async () => {
  const { rows } = await db.query(
    `SELECT d.id, d.title, d.source_type, d.filename, d.file_size_bytes, d.mime_type,
            d.page_count, d.chunk_count, d.is_active, d.is_scanned_warning, d.status,
            d.error_message, char_length(d.raw_text) AS text_length,
            d.created_at, d.updated_at,
            COUNT(c.id) FILTER (WHERE c.embedding IS NOT NULL)::int AS embedded_chunk_count
     FROM rag_documents d
     LEFT JOIN rag_chunks c ON c.document_id = d.id
     GROUP BY d.id
     ORDER BY d.created_at DESC`,
  );

  const documents = rows.map(mapDocumentRow);
  return {
    documents,
    totals: {
      documentCount: documents.length,
      activeDocumentCount: documents.filter((d) => d.isActive).length,
      totalChunks: documents.reduce((acc, d) => acc + d.chunkCount, 0),
      totalEmbeddedChunks: documents.reduce((acc, d) => acc + d.embeddedChunkCount, 0),
    },
  };
};

// Perbarui judul atau status aktif dokumen RAG dan invalidasi cache jawaban.
const updateDocument = async (id, { title, isActive } = {}) => {
  const { rows: existing } = await db.query('SELECT * FROM rag_documents WHERE id = $1 LIMIT 1', [id]);
  if (!existing[0]) {
    throw new HttpError(404, 'Dokumen RAG tidak ditemukan.');
  }
  const nextTitle = title !== undefined ? String(title).trim().slice(0, 200) || existing[0].title : existing[0].title;
  const nextActive = isActive !== undefined ? Boolean(isActive) : Boolean(existing[0].is_active);

  const { rows } = await db.query(
    `UPDATE rag_documents
     SET title = $1, is_active = $2, updated_at = NOW()
     WHERE id = $3
     RETURNING *, char_length(raw_text) AS text_length`,
    [nextTitle, nextActive, id],
  );
  await bumpKbVersion();
  return mapDocumentRow(rows[0]);
};

// Ambil potongan chunks milik satu dokumen untuk inspeksi di dashboard.
const getDocumentChunks = async (id) => {
  const { rows: docRows } = await db.query(
    'SELECT id, title, source_type, page_count, chunk_count FROM rag_documents WHERE id = $1 LIMIT 1',
    [id],
  );
  if (!docRows[0]) {
    throw new HttpError(404, 'Dokumen RAG tidak ditemukan.');
  }
  const { rows } = await db.query(
    `SELECT id, chunk_index, page_number, content, token_estimate,
            (embedding IS NOT NULL) AS has_embedding, created_at
     FROM rag_chunks
     WHERE document_id = $1
     ORDER BY chunk_index ASC`,
    [id],
  );
  return {
    document: docRows[0],
    chunks: rows.map((r) => ({
      id: r.id,
      chunkIndex: Number(r.chunk_index),
      pageNumber: r.page_number ? Number(r.page_number) : null,
      content: r.content,
      tokenEstimate: Number(r.token_estimate || 0),
      hasEmbedding: Boolean(r.has_embedding),
      createdAt: r.created_at,
    })),
  };
};

// Hapus dokumen RAG (chunk otomatis ikut terhapus lewat ON DELETE CASCADE).
const deleteDocument = async (id) => {
  const result = await db.query('DELETE FROM rag_documents WHERE id = $1', [id]);
  if (result.rowCount === 0) {
    throw new HttpError(404, 'Dokumen RAG tidak ditemukan.');
  }
  await bumpKbVersion();
  return { deleted: true, id };
};

// Potong ulang dan indeks ulang seluruh dokumen berdasarkan parameter chunk/embedding terbaru.
const reindexAllDocuments = async () => {
  const config = await getLlmConfig({ includeSecrets: true, bypassMemoryCache: true });
  const { rows: docs } = await db.query(
    'SELECT id, title, raw_text, page_count FROM rag_documents ORDER BY created_at ASC',
  );

  let totalChunks = 0;
  let embeddedChunks = 0;
  const warnings = [];

  for (const doc of docs) {
    const chunks = chunkText(doc.raw_text, {
      chunkSize: config.ragChunkSize,
      chunkOverlap: config.ragChunkOverlap,
      pageCount: Number(doc.page_count) || 1,
    });
    const { embeddings, embeddingWarning } = await computeChunkEmbeddingsIfEnabled(chunks, config);
    if (embeddingWarning && !warnings.includes(embeddingWarning)) {
      warnings.push(embeddingWarning);
    }

    await db.withTransaction(async (client) => {
      await client.query('DELETE FROM rag_chunks WHERE document_id = $1', [doc.id]);
      await insertChunksForDocument(client, doc.id, chunks, embeddings);
      await client.query(
        'UPDATE rag_documents SET chunk_count = $1, updated_at = NOW() WHERE id = $2',
        [chunks.length, doc.id],
      );
    });

    totalChunks += chunks.length;
    embeddedChunks += embeddings.filter(Boolean).length;
  }

  await bumpKbVersion();
  return {
    documentCount: docs.length,
    totalChunks,
    embeddedChunks,
    semanticActive: Boolean(resolveEmbeddingTarget(config)),
    warnings,
  };
};

// Ekstrak kata kunci penting (termasuk singkatan/angka seperti 4R, 165, KTP) untuk fallback ILIKE.
const extractQueryTerms = (question) => {
  const stopWords = new Set([
    'yang', 'dan', 'atau', 'untuk', 'dengan', 'dari', 'pada', 'apa', 'apakah', 'bagaimana',
    'kapan', 'dimana', 'mana', 'siapa', 'berapa', 'saja', 'bisa', 'boleh', 'harus', 'tidak',
    'ada', 'itu', 'ini', 'adalah', 'dalam', 'ke', 'di', 'ya', 'mohon', 'info', 'tolong',
  ]);
  const tokens = String(question || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
  return [...new Set(tokens)].slice(0, 6);
};

// Hitung kemiripan cosine antar dua vektor angka.
const cosineSimilarity = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
};

// Cari chunk paling relevan memakai PostgreSQL FTS (+ opsional Semantic Embedding & Hybrid RRF).
const retrieveRelevantChunks = async (question, config) => {
  const cleanQuestion = String(question || '').trim();
  if (!cleanQuestion) return [];

  const activeCheck = await db.query(
    'SELECT 1 FROM rag_documents WHERE is_active = TRUE LIMIT 1',
  );
  if (activeCheck.rowCount === 0) return [];

  const topK = Math.min(Math.max(Number(config.ragTopK) || 4, 1), 15);
  const minScore = Number(config.ragMinScore || 0);
  const terms = extractQueryTerms(cleanQuestion);

  // Tahap 1: PostgreSQL FTS (indonesian + simple) + fallback token ILIKE untuk singkatan/angka.
  const ftsQuery = terms.length > 0 ? terms.join(' ') : cleanQuestion;
  const patterns = terms.map((t) => `%${t}%`);

  const ftsRes = await db.query(
    `SELECT c.id AS chunk_id, c.document_id, d.title AS document_title,
            c.page_number, c.chunk_index, c.content,
            (
              ts_rank_cd(c.search_vector, websearch_to_tsquery('indonesian', $1)) * 1.4 +
              ts_rank_cd(c.search_vector, plainto_tsquery('simple', $1)) * 1.0 +
              ts_rank_cd(c.search_vector, plainto_tsquery('simple', $2)) * 0.8
            ) AS fts_score,
            CASE WHEN cardinality($3::text[]) > 0 THEN
              (SELECT COUNT(*)::float / cardinality($3::text[])
               FROM unnest($3::text[]) AS pat
               WHERE c.content ILIKE pat)
            ELSE 0 END AS kw_ratio
     FROM rag_chunks c
     INNER JOIN rag_documents d ON d.id = c.document_id AND d.is_active = TRUE
     WHERE c.search_vector @@ websearch_to_tsquery('indonesian', $1)
        OR c.search_vector @@ plainto_tsquery('simple', $2)
        OR (cardinality($3::text[]) > 0 AND c.content ILIKE ANY($3::text[]))
     ORDER BY (
       ts_rank_cd(c.search_vector, websearch_to_tsquery('indonesian', $1)) * 1.4 +
       ts_rank_cd(c.search_vector, plainto_tsquery('simple', $1)) * 1.0 +
       ts_rank_cd(c.search_vector, plainto_tsquery('simple', $2)) * 0.8 +
       CASE WHEN cardinality($3::text[]) > 0 THEN
         (SELECT COUNT(*)::float / cardinality($3::text[])
          FROM unnest($3::text[]) AS pat
          WHERE c.content ILIKE pat) * 0.35
       ELSE 0 END
     ) DESC
     LIMIT 20`,
    [cleanQuestion, ftsQuery, patterns],
  );

  const ftsCandidates = ftsRes.rows.map((r) => ({
    chunkId: r.chunk_id,
    documentId: r.document_id,
    documentTitle: r.document_title,
    pageNumber: r.page_number ? Number(r.page_number) : null,
    chunkIndex: Number(r.chunk_index),
    content: r.content,
    ftsScore: Number(r.fts_score || 0) + Number(r.kw_ratio || 0) * 0.35,
    mode: 'fts',
  }));

  // Tahap 2 (Opsional): Hybrid Reciprocal Rank Fusion dengan Semantic Vector bila diaktifkan.
  const embeddingTarget = resolveEmbeddingTarget(config);
  if (embeddingTarget) {
    try {
      const vecCheck = await db.query(
        `SELECT c.id AS chunk_id, c.document_id, d.title AS document_title,
                c.page_number, c.chunk_index, c.content, c.embedding
         FROM rag_chunks c
         INNER JOIN rag_documents d ON d.id = c.document_id AND d.is_active = TRUE
         WHERE c.embedding IS NOT NULL
         LIMIT 500`,
      );
      if (vecCheck.rows.length > 0) {
        const queryVec = await generateEmbedding({
          providerType: embeddingTarget.providerType,
          baseUrl: embeddingTarget.baseUrl,
          apiKey: embeddingTarget.apiKey,
          model: embeddingTarget.model,
          text: cleanQuestion,
          timeoutMs: 10000,
        });

        const vecCandidates = vecCheck.rows
          .map((r) => ({
            chunkId: r.chunk_id,
            documentId: r.document_id,
            documentTitle: r.document_title,
            pageNumber: r.page_number ? Number(r.page_number) : null,
            chunkIndex: Number(r.chunk_index),
            content: r.content,
            cosine: cosineSimilarity(queryVec, r.embedding),
          }))
          .filter((item) => item.cosine > 0.15)
          .sort((a, b) => b.cosine - a.cosine)
          .slice(0, 20);

        const fusedMap = new Map();
        const k = 60;
        const maxPossible = 2 / (k + 1);

        ftsCandidates.forEach((item, idx) => {
          fusedMap.set(item.chunkId, {
            ...item,
            rrf: 1 / (k + idx + 1),
            cosine: 0,
            mode: 'hybrid',
          });
        });
        vecCandidates.forEach((item, idx) => {
          const prev = fusedMap.get(item.chunkId);
          if (prev) {
            prev.rrf += 1 / (k + idx + 1);
            prev.cosine = item.cosine;
          } else {
            fusedMap.set(item.chunkId, {
              ...item,
              ftsScore: 0,
              rrf: 1 / (k + idx + 1),
              mode: 'semantic',
            });
          }
        });

        return [...fusedMap.values()]
          .map((item) => ({
            chunkId: item.chunkId,
            documentId: item.documentId,
            documentTitle: item.documentTitle,
            pageNumber: item.pageNumber,
            chunkIndex: item.chunkIndex,
            content: item.content,
            score: Math.round((item.rrf / maxPossible) * 10000) / 10000,
            mode: item.mode,
          }))
          .filter((item) => item.score >= minScore)
          .sort((a, b) => b.score - a.score)
          .slice(0, topK);
      }
    } catch (err) {
      console.error('[rag] Fallback dari Hybrid ke FTS:', err.message);
    }
  }

  return ftsCandidates
    .map((item) => ({
      chunkId: item.chunkId,
      documentId: item.documentId,
      documentTitle: item.documentTitle,
      pageNumber: item.pageNumber,
      chunkIndex: item.chunkIndex,
      content: item.content,
      score: Math.round(Math.min(1, item.ftsScore) * 10000) / 10000,
      mode: item.mode,
    }))
    .filter((item) => item.score >= minScore)
    .slice(0, topK);
};

module.exports = {
  extractPdfText,
  chunkText,
  ingestPdfDocument,
  ingestTextDocument,
  listDocuments,
  updateDocument,
  getDocumentChunks,
  deleteDocument,
  reindexAllDocuments,
  retrieveRelevantChunks,
};
