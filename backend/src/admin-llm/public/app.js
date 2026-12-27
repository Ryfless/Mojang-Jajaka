// Logika klien dashboard administrasi LLM & RAG MOKA (vanilla JS tanpa build step).
(() => {
  'use strict';

  const state = {
    config: null,
    presets: [],
    discoveredModels: [],
    selectedPdfFile: null,
    clearPrimaryKeyPending: false,
    toastTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  // Helper escaping aman untuk setiap nilai dinamis sebelum masuk innerHTML.
  const esc = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const formatBytes = (bytes) => {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  };

  const formatTime = (iso) => {
    if (!iso) return '-';
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return String(iso);
    }
  };

  const showToast = (message, isError = false) => {
    const el = $('global-toast');
    el.textContent = message;
    el.className = isError ? 'toast error' : 'toast';
    el.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 4200);
  };

  const setNotice = (el, text, variant = '') => {
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'notice';
      return;
    }
    el.textContent = text;
    el.className = variant ? `notice notice-${variant}` : 'notice';
    el.hidden = false;
  };

  // Wrapper fetch JSON dengan cookie kredensial same-origin.
  const api = async (url, options = {}) => {
    const opts = {
      credentials: 'same-origin',
      headers: { ...(options.headers || {}) },
      ...options,
    };
    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === 'object') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(url, opts);
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (res.status === 401 && !url.includes('/auth/')) {
      showLoginView(true);
      throw new Error(data.message || 'Sesi berakhir. Silakan login kembali.');
    }
    if (!res.ok) {
      throw new Error(data.message || `Permintaan gagal (${res.status}).`);
    }
    return data;
  };

  const showLoginView = (passwordConfigured = true) => {
    $('app-view').hidden = true;
    $('login-view').hidden = false;
    $('login-env-warning').hidden = Boolean(passwordConfigured);
    $('login-password').value = '';
  };

  const showAppView = () => {
    $('login-view').hidden = true;
    $('app-view').hidden = false;
  };

  // --- Tabs ---
  const switchTab = (tabName) => {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
    if (tabName === 'rag') void loadRagDocuments();
    if (tabName === 'monitoring') void loadAnalytics();
  };

  // --- Sinkronisasi UI konfigurasi ---
  const updateProviderVisibility = () => {
    const isGemini = $('primary-provider-type').value === 'gemini';
    $('primary-base-url-wrap').hidden = isGemini;
    document.querySelectorAll('.preset-btn').forEach((btn) => {
      const match =
        btn.dataset.type === $('primary-provider-type').value &&
        (isGemini || btn.dataset.url === $('primary-base-url').value.trim().replace(/\/+$/, ''));
      btn.classList.toggle('selected', match);
    });
  };

  const updateFallbackVisibility = () => {
    $('fb-openai-fields').hidden = $('opt-fb-provider').value !== 'openai_compatible';
  };

  const updateSemanticVisibility = () => {
    $('semantic-fields').hidden = !$('opt-semantic-enabled').checked;
  };

  const renderPresets = () => {
    const grid = $('preset-grid');
    grid.innerHTML = state.presets
      .map(
        (p) => `
        <button type="button" class="preset-btn" data-type="${esc(p.providerType)}" data-url="${esc(p.baseUrl)}">
          <strong>${esc(p.label)}</strong>
          <span>${esc(p.note)}</span>
        </button>`,
      )
      .join('');

    grid.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('primary-provider-type').value = btn.dataset.type;
        if (btn.dataset.url) {
          $('primary-base-url').value = btn.dataset.url;
        }
        updateProviderVisibility();
        showToast(`Preset ${btn.querySelector('strong').textContent} diterapkan. Ambil daftar model lalu simpan.`);
      });
    });
  };

  const updateAtsVisibility = () => {
    const enabled = $('ats-enabled').checked;
    $('ats-model-override-wrap').hidden = !enabled;
  };

  const updateTopbarStatus = (cfg) => {
    const pill = $('active-model-status');
    const atsTag = cfg.atsEnabled ? 'ATS: ON' : 'ATS: OFF';
    if (cfg.selectedModel) {
      pill.textContent = `${cfg.providerType === 'gemini' ? 'gemini' : 'router'}: ${cfg.selectedModel} | ${atsTag}`;
    } else {
      pill.textContent = `model belum dipilih | ${atsTag}`;
    }
    $('topbar-meta').textContent = `Config v${cfg.configVersion} | KB v${cfg.kbVersion} | Update ${formatTime(cfg.updatedAt)}`;
  };

  const populateConfigForm = (cfg) => {
    state.config = cfg;
    state.clearPrimaryKeyPending = false;

    $('primary-provider-type').value = cfg.providerType || 'openai_compatible';
    $('primary-base-url').value = cfg.baseUrl || '';
    $('primary-api-key').value = '';
    $('primary-selected-model').value = cfg.selectedModel || '';
    $('ats-enabled').checked = cfg.atsEnabled !== false;
    $('ats-model-override').value = cfg.atsModelOverride || '';

    const keyBadge = $('primary-key-status');
    if (cfg.hasApiKey) {
      keyBadge.textContent = `Tersimpan: ${cfg.apiKeyMasked}`;
      keyBadge.className = 'key-badge saved';
      $('clear-primary-key').hidden = false;
    } else {
      keyBadge.textContent = 'Belum tersimpan';
      keyBadge.className = 'key-badge';
      $('clear-primary-key').hidden = true;
    }

    // Tab 3 Options
    $('opt-cache-enabled').checked = Boolean(cfg.cacheEnabled);
    $('opt-cache-ttl').value = cfg.cacheTtlSeconds;
    $('opt-rag-enabled').checked = Boolean(cfg.ragEnabled);
    $('opt-use-faq').checked = Boolean(cfg.useFaqContext);
    $('opt-system-prompt').value = cfg.systemPrompt || '';
    $('opt-temperature').value = cfg.temperature;
    $('opt-max-tokens').value = cfg.maxTokens;
    $('opt-timeout-ms').value = cfg.timeoutMs;
    $('opt-guardrail-enabled').checked = Boolean(cfg.guardrailEnabled);
    $('opt-blocked-patterns').value = (cfg.customBlockedPatterns || []).join('\n');

    $('opt-fallback-enabled').checked = Boolean(cfg.fallbackEnabled);
    $('opt-fb-provider').value = cfg.fallbackProviderType || 'none';
    $('opt-fb-model').value = cfg.fallbackModel || '';
    $('opt-fb-base-url').value = cfg.fallbackBaseUrl || '';
    $('opt-fb-api-key').value = '';
    $('fb-key-status').textContent = cfg.hasFallbackApiKey ? `Tersimpan: ${cfg.fallbackApiKeyMasked}` : 'Opsional';
    $('fb-key-status').className = cfg.hasFallbackApiKey ? 'key-badge saved' : 'key-badge';
    $('opt-fb-local-faq').checked = Boolean(cfg.fallbackToLocalFaq);

    $('opt-rag-top-k').value = cfg.ragTopK;
    $('opt-rag-min-score').value = cfg.ragMinScore;
    $('opt-rag-chunk-size').value = cfg.ragChunkSize;
    $('opt-rag-chunk-overlap').value = cfg.ragChunkOverlap;

    $('opt-semantic-enabled').checked = Boolean(cfg.semanticEnabled);
    $('opt-emb-provider').value = cfg.embeddingProviderType || 'openai_compatible';
    $('opt-emb-model').value = cfg.embeddingModel || '';
    $('opt-emb-base-url').value = cfg.embeddingBaseUrl || '';
    $('opt-emb-api-key').value = '';
    $('emb-key-status').textContent = cfg.hasEmbeddingApiKey ? `Tersimpan: ${cfg.embeddingApiKeyMasked}` : 'Opsional';
    $('emb-key-status').className = cfg.hasEmbeddingApiKey ? 'key-badge saved' : 'key-badge';

    $('options-version-label').textContent = `Versi konfigurasi v${cfg.configVersion} | Versi Knowledge Base v${cfg.kbVersion}`;
    $('ats-isolation-text').textContent =
      'Satu koneksi LLM ini melayani Chatbot MOKA (dengan RAG) dan AI CV Summary panitia (tanpa RAG).';

    updateProviderVisibility();
    updateAtsVisibility();
    updateFallbackVisibility();
    updateSemanticVisibility();
    updateTopbarStatus(cfg);
  };

  const loadConfig = async () => {
    const data = await api('/admin-api/config');
    state.presets = data.presets || [];
    renderPresets();
    populateConfigForm(data.config);
    if (data.maxRagPdfBytes) {
      $('pdf-size-limit').textContent = `Maks ${formatBytes(data.maxRagPdfBytes)}`;
    }
  };

  // --- Model discovery & filtering ---
  const renderDiscoveredModels = () => {
    const q = $('primary-model-filter').value.trim().toLowerCase();
    const sel = $('primary-model-select');
    const filtered = state.discoveredModels.filter(
      (m) => !q || m.id.toLowerCase().includes(q) || (m.label || '').toLowerCase().includes(q),
    );
    const datalist = $('discovered-models-datalist');
    if (datalist) {
      datalist.innerHTML = state.discoveredModels
        .map((m) => `<option value="${esc(m.id)}"></option>`)
        .join('');
    }
    if (filtered.length === 0) {
      sel.innerHTML = `<option value="">${state.discoveredModels.length ? 'Tidak ada model cocok dengan filter' : 'Belum ada daftar model yang ditarik'}</option>`;
      return;
    }
    const currentModel = $('primary-selected-model').value.trim();
    sel.innerHTML = [
      `<option value="">-- Pilih dari ${filtered.length} model --</option>`,
      ...filtered.map(
        (m) =>
          `<option value="${esc(m.id)}" ${m.id === currentModel ? 'selected' : ''}>${esc(m.label || m.id)} [${esc(m.ownedBy || 'router')}]</option>`,
      ),
    ].join('');
  };

  const discoverPrimaryModels = async () => {
    const btn = $('btn-discover-primary');
    const msg = $('primary-discover-msg');
    btn.disabled = true;
    btn.textContent = 'Mengambil...';
    setNotice(msg, 'Menghubungi endpoint /models...', '');
    try {
      const res = await api('/admin-api/models/discover', {
        method: 'POST',
        body: {
          target: 'primary',
          providerType: $('primary-provider-type').value,
          baseUrl: $('primary-base-url').value.trim(),
          apiKey: $('primary-api-key').value.trim(),
        },
      });
      state.discoveredModels = res.models || [];
      renderDiscoveredModels();
      setNotice(
        msg,
        `${res.count} model berhasil diambil dalam ${res.latencyMs} ms. Pilih model pada dropdown di bawah.`,
        'ok',
      );
      if (! $('primary-selected-model').value.trim() && res.models?.[0]?.id) {
        $('primary-selected-model').value = res.models[0].id;
        renderDiscoveredModels();
      }
    } catch (err) {
      setNotice(msg, err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Ambil Daftar Model';
    }
  };

  const testPrimaryConnection = async () => {
    const btn = $('btn-test-primary');
    const box = $('primary-test-result');
    btn.disabled = true;
    btn.textContent = 'Menguji...';
    setNotice(box, 'Mengirim ping uji ke model...', '');
    try {
      const res = await api('/admin-api/models/test', {
        method: 'POST',
        body: {
          target: 'primary',
          providerType: $('primary-provider-type').value,
          baseUrl: $('primary-base-url').value.trim(),
          apiKey: $('primary-api-key').value.trim(),
          model: $('primary-selected-model').value.trim(),
        },
      });
      setNotice(
        box,
        `Koneksi berhasil ke ${res.model} (${res.latencyMs} ms). Respons: "${res.replyPreview}"`,
        'ok',
      );
    } catch (err) {
      setNotice(box, err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Tes Koneksi Model';
    }
  };

  const saveModelConfig = async (e) => {
    e.preventDefault();
    const btn = $('btn-save-model');
    btn.disabled = true;
    try {
      const payload = {
        providerType: $('primary-provider-type').value,
        baseUrl: $('primary-base-url').value.trim(),
        selectedModel: $('primary-selected-model').value.trim(),
        atsEnabled: $('ats-enabled').checked,
        atsModelOverride: $('ats-model-override').value.trim(),
      };
      const newKey = $('primary-api-key').value.trim();
      if (newKey) payload.apiKey = newKey;
      if (state.clearPrimaryKeyPending) payload.clearApiKey = true;

      const res = await api('/admin-api/config', { method: 'PUT', body: payload });
      populateConfigForm(res.config);
      showToast('Konfigurasi model & API key berhasil disimpan.');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  };

  const saveOptionsConfig = async (e) => {
    e.preventDefault();
    const btn = $('btn-save-options');
    btn.disabled = true;
    try {
      const payload = {
        cacheEnabled: $('opt-cache-enabled').checked,
        cacheTtlSeconds: Number($('opt-cache-ttl').value),
        ragEnabled: $('opt-rag-enabled').checked,
        useFaqContext: $('opt-use-faq').checked,
        systemPrompt: $('opt-system-prompt').value,
        temperature: Number($('opt-temperature').value),
        maxTokens: Number($('opt-max-tokens').value),
        timeoutMs: Number($('opt-timeout-ms').value),
        guardrailEnabled: $('opt-guardrail-enabled').checked,
        customBlockedPatterns: $('opt-blocked-patterns').value,
        fallbackEnabled: $('opt-fallback-enabled').checked,
        fallbackProviderType: $('opt-fb-provider').value,
        fallbackModel: $('opt-fb-model').value.trim(),
        fallbackBaseUrl: $('opt-fb-base-url').value.trim(),
        fallbackToLocalFaq: $('opt-fb-local-faq').checked,
        ragTopK: Number($('opt-rag-top-k').value),
        ragMinScore: Number($('opt-rag-min-score').value),
        ragChunkSize: Number($('opt-rag-chunk-size').value),
        ragChunkOverlap: Number($('opt-rag-chunk-overlap').value),
        semanticEnabled: $('opt-semantic-enabled').checked,
        embeddingProviderType: $('opt-emb-provider').value,
        embeddingModel: $('opt-emb-model').value.trim(),
        embeddingBaseUrl: $('opt-emb-base-url').value.trim(),
      };
      const fbKey = $('opt-fb-api-key').value.trim();
      if (fbKey) payload.fallbackApiKey = fbKey;
      const embKey = $('opt-emb-api-key').value.trim();
      if (embKey) payload.embeddingApiKey = embKey;

      const res = await api('/admin-api/config', { method: 'PUT', body: payload });
      populateConfigForm(res.config);
      showToast('Opsi cerdas, guardrail, fallback, dan tuning RAG berhasil disimpan.');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  };

  // --- RAG Knowledge Base ---
  const loadRagDocuments = async () => {
    $('rag-loading').hidden = false;
    $('rag-error').hidden = true;
    $('rag-empty').hidden = true;
    $('rag-table-wrap').hidden = true;
    try {
      const data = await api('/admin-api/rag/documents');
      const totals = data.totals || {};
      $('rag-total-docs').textContent = totals.documentCount || 0;
      $('rag-active-docs').textContent = totals.activeDocumentCount || 0;
      $('rag-total-chunks').textContent = totals.totalChunks || 0;
      $('rag-embedded-chunks').textContent = totals.totalEmbeddedChunks || 0;

      const docs = data.documents || [];
      if (docs.length === 0) {
        $('rag-empty').hidden = false;
        return;
      }

      const tbody = $('rag-table-body');
      tbody.innerHTML = docs
        .map((doc) => {
          const warn = doc.isScannedWarning
            ? `<div class="badge badge-warn" title="Teks per halaman sedikit">Peringatan scan</div>`
            : '';
          const statusBadge = doc.isActive
            ? `<span class="badge badge-ok">Aktif</span>`
            : `<span class="badge badge-neutral">Nonaktif</span>`;
          return `
            <tr>
              <td>
                <strong>${esc(doc.title)}</strong>
                ${doc.filename ? `<div class="muted mono" style="font-size:11.5px">${esc(doc.filename)}</div>` : ''}
                ${warn}
              </td>
              <td><span class="badge badge-neutral">${esc(doc.sourceType.toUpperCase())}</span></td>
              <td class="mono">${doc.pageCount}</td>
              <td class="mono">${doc.chunkCount}${doc.embeddedChunkCount ? ` (${doc.embeddedChunkCount} vec)` : ''}</td>
              <td class="mono">${formatBytes(doc.fileSizeBytes)}</td>
              <td>${statusBadge}</td>
              <td class="align-right">
                <div class="row-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-act="toggle" data-id="${esc(doc.id)}" data-next="${doc.isActive ? '0' : '1'}">${doc.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-act="chunks" data-id="${esc(doc.id)}">Lihat Chunks</button>
                  <button type="button" class="btn btn-ghost-danger btn-sm" data-act="delete" data-id="${esc(doc.id)}" data-title="${esc(doc.title)}">Hapus</button>
                </div>
              </td>
            </tr>`;
        })
        .join('');

      tbody.querySelectorAll('button[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => handleDocAction(btn));
      });
      $('rag-table-wrap').hidden = false;
    } catch (err) {
      setNotice($('rag-error'), err.message, 'error');
    } finally {
      $('rag-loading').hidden = true;
    }
  };

  const handleDocAction = async (btn) => {
    const { act, id } = btn.dataset;
    try {
      if (act === 'toggle') {
        await api(`/admin-api/rag/documents/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: { isActive: btn.dataset.next === '1' },
        });
        showToast('Status dokumen diperbarui dan cache lama diinvalidasi.');
        await Promise.all([loadRagDocuments(), loadConfig()]);
      } else if (act === 'chunks') {
        await openChunksModal(id);
      } else if (act === 'delete') {
        if (!window.confirm(`Hapus dokumen "${btn.dataset.title}" beserta seluruh chunk-nya?`)) return;
        await api(`/admin-api/rag/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Dokumen RAG berhasil dihapus.');
        await Promise.all([loadRagDocuments(), loadConfig()]);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const openChunksModal = async (docId) => {
    const modal = $('chunks-modal');
    const body = $('chunks-modal-body');
    $('chunks-modal-title').textContent = 'Memuat Chunks...';
    $('chunks-modal-meta').textContent = '';
    body.innerHTML = '<div class="state-box">Mengambil potongan teks dari database...</div>';
    modal.hidden = false;
    try {
      const data = await api(`/admin-api/rag/documents/${encodeURIComponent(docId)}/chunks`);
      $('chunks-modal-title').textContent = data.document.title;
      $('chunks-modal-meta').textContent = `${data.chunks.length} chunk | ${data.document.page_count} halaman | tipe ${data.document.source_type.toUpperCase()}`;
      body.innerHTML =
        data.chunks.length === 0
          ? '<div class="state-box">Dokumen ini belum memiliki chunk.</div>'
          : data.chunks
              .map(
                (c) => `
                <article class="chunk-item">
                  <div class="chunk-item-head">
                    <span>Bagian #${c.chunkIndex + 1}${c.pageNumber ? ` | Hal. ${c.pageNumber}` : ''}</span>
                    <span class="mono">~${c.tokenEstimate} token ${c.hasEmbedding ? '| vec' : '| fts'}</span>
                  </div>
                  <p>${esc(c.content)}</p>
                </article>`,
              )
              .join('');
    } catch (err) {
      body.innerHTML = `<div class="notice notice-error">${esc(err.message)}</div>`;
    }
  };

  const setSelectedPdf = (file) => {
    if (!file) {
      state.selectedPdfFile = null;
      $('pdf-drop-title').textContent = 'Pilih file PDF atau tarik ke area ini';
      $('pdf-drop-sub').textContent = 'Hanya file PDF berbasis teks. PDF hasil scan akan diberi peringatan otomatis.';
      $('btn-upload-pdf').disabled = true;
      return;
    }
    state.selectedPdfFile = file;
    $('pdf-drop-title').textContent = file.name;
    $('pdf-drop-sub').textContent = `${formatBytes(file.size)} siap diunggah dan diekstrak.`;
    $('btn-upload-pdf').disabled = false;
  };

  const uploadPdf = async (e) => {
    e.preventDefault();
    if (!state.selectedPdfFile) return;
    const btn = $('btn-upload-pdf');
    const msg = $('pdf-upload-msg');
    btn.disabled = true;
    btn.textContent = 'Mengunggah & mengindeks...';
    setNotice(msg, 'Mengekstrak teks PDF dan membuat indeks pencarian...', '');
    try {
      const formData = new FormData();
      formData.append('file', state.selectedPdfFile);
      const title = $('pdf-title-input').value.trim();
      const qs = title ? `?title=${encodeURIComponent(title)}` : '';
      const res = await api(`/admin-api/rag/documents/pdf${qs}`, {
        method: 'POST',
        body: formData,
      });
      setNotice(
        msg,
        res.warning || `Berhasil! ${res.document.chunkCount} chunk dibuat dari ${res.document.pageCount} halaman.`,
        res.warning ? 'warn' : 'ok',
      );
      $('pdf-title-input').value = '';
      $('pdf-file-input').value = '';
      setSelectedPdf(null);
      await Promise.all([loadRagDocuments(), loadConfig()]);
    } catch (err) {
      setNotice(msg, err.message, 'error');
      btn.disabled = false;
    } finally {
      btn.textContent = 'Unggah & Indeks PDF';
    }
  };

  const ingestText = async (e) => {
    e.preventDefault();
    const btn = $('btn-ingest-text');
    const msg = $('text-ingest-msg');
    btn.disabled = true;
    setNotice(msg, 'Mengindeks materi teks...', '');
    try {
      const res = await api('/admin-api/rag/documents/text', {
        method: 'POST',
        body: {
          title: $('text-title-input').value.trim(),
          sourceType: $('text-source-type').value,
          content: $('text-content-input').value,
        },
      });
      setNotice(
        msg,
        res.warning || `Berhasil! ${res.document.chunkCount} chunk ditambahkan ke Knowledge Base.`,
        res.warning ? 'warn' : 'ok',
      );
      $('text-title-input').value = '';
      $('text-content-input').value = '';
      await Promise.all([loadRagDocuments(), loadConfig()]);
    } catch (err) {
      setNotice(msg, err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  };

  const reindexAll = async () => {
    const btn = $('btn-reindex-all');
    btn.disabled = true;
    btn.textContent = 'Mengindeks ulang...';
    try {
      const res = await api('/admin-api/rag/reindex', { method: 'POST' });
      showToast(res.message);
      if (res.warnings?.length) {
        setNotice($('rag-error'), res.warnings.join(' | '), 'warn');
      }
      await Promise.all([loadRagDocuments(), loadConfig()]);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Re-index Semua';
    }
  };

  // --- Playground ---
  const appendChatBubble = (role, text, metaText = '') => {
    const log = $('pg-messages');
    const empty = log.querySelector('.state-box');
    if (empty) empty.remove();
    const div = document.createElement('div');
    div.className = `msg-bubble ${role === 'user' ? 'msg-user' : 'msg-bot'}`;
    div.textContent = text;
    if (metaText) {
      const meta = document.createElement('span');
      meta.className = 'msg-meta';
      meta.textContent = metaText;
      div.appendChild(meta);
    }
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  };

  const renderInspector = (result) => {
    $('pg-inspector-empty').hidden = true;
    $('pg-inspector-content').hidden = false;
    const dbg = result.debug || {};

    $('ins-provider').textContent = result.provider || '-';
    $('ins-model').textContent = result.model || '-';
    $('ins-latency').textContent = `${dbg.latencyMs ?? 0} ms`;
    $('ins-cache').textContent = dbg.cacheHit ? 'HIT (0 token)' : 'MISS';
    $('ins-ptok').textContent = String(dbg.promptTokensEst ?? 0);
    $('ins-ctok').textContent = String(dbg.completionTokensEst ?? 0);

    const guardBox = $('ins-guardrail-box');
    if (dbg.guardrailTriggered) {
      setNotice(guardBox, `Diblokir guardrail: ${dbg.guardrailTriggered}`, 'warn');
    } else {
      setNotice(guardBox, '');
    }

    const attempts = dbg.attempts || [];
    $('ins-attempts').innerHTML =
      attempts.length === 0
        ? '<li>Tidak ada pemanggilan LLM.</li>'
        : attempts
            .map(
              (a) =>
                `<li>${esc(a.label)}: ${esc(a.status)}${a.model ? ` (${esc(a.model)})` : ''}${a.latencyMs !== undefined ? ` - ${a.latencyMs}ms` : ''}${a.error ? ` | ${esc(a.error)}` : ''}</li>`,
            )
            .join('');

    const chunks = dbg.chunks || [];
    $('ins-chunk-count').textContent = String(chunks.length);
    $('ins-chunks').innerHTML =
      chunks.length === 0
        ? '<div class="state-box">Tidak ada chunk RAG yang terambil (atau respons berasal dari cache/guardrail).</div>'
        : chunks
            .map(
              (c) => `
              <article class="chunk-item">
                <div class="chunk-item-head">
                  <span>${esc(c.documentTitle)} #${c.chunkIndex + 1}</span>
                  <span class="badge badge-neutral">Skor ${Number(c.score).toFixed(3)} (${esc(c.mode || 'fts')})</span>
                </div>
                <p>${esc(c.content)}</p>
              </article>`,
            )
            .join('');
  };

  const submitPlayground = async (e) => {
    e.preventDefault();
    const input = $('pg-input');
    const question = input.value.trim();
    if (!question) return;
    const btn = $('pg-submit');
    btn.disabled = true;
    appendChatBubble('user', question);
    input.value = '';
    try {
      const res = await api('/admin-api/playground/ask', {
        method: 'POST',
        body: {
          question,
          bypassCache: $('pg-bypass-cache').checked,
        },
      });
      const r = res.result;
      const dbg = r.debug || {};
      appendChatBubble(
        'assistant',
        r.answer,
        `${r.provider}${r.model ? ` / ${r.model}` : ''} | ${dbg.latencyMs ?? 0}ms | ${dbg.cacheHit ? 'CACHE HIT' : `RAG ${dbg.chunks?.length || 0} chunk`}`,
      );
      renderInspector(r);
    } catch (err) {
      appendChatBubble('assistant', `Error uji: ${err.message}`);
    } finally {
      btn.disabled = false;
      input.focus();
    }
  };

  // --- Analytics ---
  const loadAnalytics = async () => {
    $('analytics-loading').hidden = false;
    $('analytics-error').hidden = true;
    try {
      const days = $('analytics-days').value || '7';
      const data = await api(`/admin-api/analytics?days=${encodeURIComponent(days)}`);
      const s = data.summary || {};
      $('kpi-total').textContent = String(s.totalRequests || 0);
      $('kpi-cache-rate').textContent = `${s.cacheHitRate || 0}%`;
      $('kpi-cache-entries').textContent = `${s.activeCacheEntries || 0} entri cache aktif`;
      $('kpi-latency').textContent = `${s.avgLatencyMs || 0} ms`;
      $('kpi-tokens').textContent = String(s.totalTokensEst || 0);
      $('kpi-issues').textContent = `${s.fallbackCount || 0} / ${s.errorCount || 0}`;
      $('kpi-guardrail').textContent = `${s.guardrailCount || 0} ditolak guardrail`;

      const logs = data.recentLogs || [];
      if (logs.length === 0) {
        $('logs-empty').hidden = false;
        $('logs-table-wrap').hidden = true;
        return;
      }
      $('logs-empty').hidden = true;
      $('logs-table-wrap').hidden = false;
      $('logs-table-body').innerHTML = logs
        .map((row) => {
          const badgeClass =
            row.status === 'ok'
              ? 'badge-ok'
              : row.status === 'fallback' || row.status === 'guardrail'
                ? 'badge-warn'
                : 'badge-err';
          const statusLabel = row.cacheHit ? 'CACHE' : row.status.toUpperCase();
          return `
            <tr>
              <td class="mono">${esc(formatTime(row.createdAt))}</td>
              <td>${esc(row.source)}</td>
              <td>${esc(row.questionPreview)}</td>
              <td class="mono">${esc(row.provider)}${row.model ? `<div class="muted" style="font-size:11px">${esc(row.model)}</div>` : ''}</td>
              <td><span class="badge ${badgeClass}">${esc(statusLabel)}</span></td>
              <td class="mono">${row.ragChunksUsed}</td>
              <td class="mono">${row.promptTokensEst + row.completionTokensEst}</td>
              <td class="mono">${row.latencyMs} ms</td>
            </tr>`;
        })
        .join('');
    } catch (err) {
      setNotice($('analytics-error'), err.message, 'error');
    } finally {
      $('analytics-loading').hidden = true;
    }
  };

  // --- Event binding ---
  const bindEvents = () => {
    $('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      setNotice($('login-error'), '');
      const btn = $('login-submit');
      btn.disabled = true;
      try {
        await api('/admin-api/auth/login', {
          method: 'POST',
          body: { password: $('login-password').value },
        });
        showAppView();
        await loadConfig();
      } catch (err) {
        setNotice($('login-error'), err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    $('btn-logout').addEventListener('click', async () => {
      await api('/admin-api/auth/logout', { method: 'POST' }).catch(() => {});
      showLoginView(true);
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('primary-provider-type').addEventListener('change', updateProviderVisibility);
    $('primary-base-url').addEventListener('input', updateProviderVisibility);
    $('ats-enabled').addEventListener('change', updateAtsVisibility);
    $('toggle-primary-key').addEventListener('click', () => {
      const input = $('primary-api-key');
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      $('toggle-primary-key').textContent = showing ? 'Tampilkan' : 'Sembunyikan';
    });
    $('clear-primary-key').addEventListener('click', () => {
      state.clearPrimaryKeyPending = true;
      $('primary-api-key').value = '';
      $('primary-key-status').textContent = 'Akan dihapus saat disimpan';
      $('primary-key-status').className = 'key-badge';
    });
    $('btn-discover-primary').addEventListener('click', discoverPrimaryModels);
    $('primary-model-filter').addEventListener('input', renderDiscoveredModels);
    $('primary-model-select').addEventListener('change', () => {
      if ($('primary-model-select').value) {
        $('primary-selected-model').value = $('primary-model-select').value;
      }
    });
    $('btn-test-primary').addEventListener('click', testPrimaryConnection);
    $('model-config-form').addEventListener('submit', saveModelConfig);

    // RAG events
    $('btn-refresh-rag').addEventListener('click', loadRagDocuments);
    $('btn-reindex-all').addEventListener('click', reindexAll);
    $('pdf-file-input').addEventListener('change', (e) => setSelectedPdf(e.target.files?.[0] || null));
    const dz = $('pdf-dropzone');
    ['dragenter', 'dragover'].forEach((evt) =>
      dz.addEventListener(evt, (e) => {
        e.preventDefault();
        dz.classList.add('dragover');
      }),
    );
    ['dragleave', 'drop'].forEach((evt) =>
      dz.addEventListener(evt, (e) => {
        e.preventDefault();
        dz.classList.remove('dragover');
      }),
    );
    dz.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) setSelectedPdf(file);
    });
    $('pdf-upload-form').addEventListener('submit', uploadPdf);
    $('text-ingest-form').addEventListener('submit', ingestText);

    // Options events
    $('opt-fb-provider').addEventListener('change', updateFallbackVisibility);
    $('opt-semantic-enabled').addEventListener('change', updateSemanticVisibility);
    $('btn-clear-cache').addEventListener('click', async () => {
      try {
        const res = await api('/admin-api/cache/clear', { method: 'POST' });
        showToast(res.message);
      } catch (err) {
        showToast(err.message, true);
      }
    });
    $('options-form').addEventListener('submit', saveOptionsConfig);

    // Playground events
    $('pg-form').addEventListener('submit', submitPlayground);
    document.querySelectorAll('.chip-btn[data-prompt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('pg-input').value = btn.dataset.prompt;
        $('pg-input').focus();
      });
    });

    // Analytics events
    $('analytics-days').addEventListener('change', loadAnalytics);
    $('btn-refresh-analytics').addEventListener('click', loadAnalytics);

    // Modal close + Escape key
    $('chunks-modal-close').addEventListener('click', () => {
      $('chunks-modal').hidden = true;
    });
    $('chunks-modal').addEventListener('click', (e) => {
      if (e.target === $('chunks-modal')) $('chunks-modal').hidden = true;
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('chunks-modal').hidden) {
        $('chunks-modal').hidden = true;
      }
    });
  };

  const boot = async () => {
    bindEvents();
    try {
      const me = await api('/admin-api/auth/me');
      if (me.authenticated) {
        showAppView();
        await loadConfig();
      } else {
        showLoginView(me.passwordConfigured);
      }
    } catch {
      showLoginView(true);
    }
  };

  document.addEventListener('DOMContentLoaded', boot);
})();
