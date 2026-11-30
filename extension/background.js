const ext = typeof browser !== 'undefined' ? browser : chrome;

const CONFIG_KEY = 'watcher_companion_config_v1';
const QB_META_KEY = 'watcher_qb_meta_v1';
const QB_RULE_ID = 9001;
const DEFAULT_CONFIG = {
  mode: 'auto', // 'auto' | 'desktop' | 'qbittorrent'
  desktopPort: 47392,
  qbUrl: '',
  qbUsername: '',
  qbPassword: '',
};

const VIDEO_EXTS = ['.mp4', '.mkv', '.avi', '.mov', '.webm', '.m4v', '.ts', '.wmv', '.flv'];

function isVideoName(name) {
  const lower = String(name || '').toLowerCase();
  return VIDEO_EXTS.some((e) => lower.endsWith(e));
}

function normalizeUrlBase(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`);
    return `${u.protocol}//${u.host}${u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

async function storageGet(keys) {
  return new Promise((resolve) => {
    try {
      const maybePromise = ext.storage.local.get(keys, (res) => resolve(res || {}));
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then((res) => resolve(res || {}), () => resolve({}));
      }
    } catch {
      resolve({});
    }
  });
}

async function storageSet(obj) {
  return new Promise((resolve) => {
    try {
      const maybePromise = ext.storage.local.set(obj, () => resolve());
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(() => resolve(), () => resolve());
      }
    } catch {
      resolve();
    }
  });
}

async function loadConfig() {
  const res = await storageGet([CONFIG_KEY]);
  return { ...DEFAULT_CONFIG, ...(res[CONFIG_KEY] || {}) };
}

async function saveConfig(partial) {
  const current = await loadConfig();
  const next = {
    mode: ['auto', 'desktop', 'qbittorrent'].includes(partial.mode) ? partial.mode : current.mode,
    desktopPort: Number(partial.desktopPort) > 0 ? Number(partial.desktopPort) : current.desktopPort,
    qbUrl:
      partial.qbUrl !== undefined ? normalizeUrlBase(partial.qbUrl) : current.qbUrl,
    qbUsername:
      partial.qbUsername !== undefined ? String(partial.qbUsername) : current.qbUsername,
    qbPassword:
      partial.clearQbPassword === true
        ? ''
        : partial.qbPassword !== undefined
        ? String(partial.qbPassword)
        : current.qbPassword,
  };
  await storageSet({ [CONFIG_KEY]: next });
  await syncQbHeaderRule(next.qbUrl);
  return next;
}

async function syncQbHeaderRule(qbUrl) {
  if (!ext.declarativeNetRequest || !ext.declarativeNetRequest.updateSessionRules) return;
  try {
    if (!qbUrl) {
      await ext.declarativeNetRequest.updateSessionRules({ removeRuleIds: [QB_RULE_ID] });
      return;
    }
    const u = new URL(qbUrl);
    const origin = `${u.protocol}//${u.host}`;
    await ext.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [QB_RULE_ID],
      addRules: [
        {
          id: QB_RULE_ID,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [
              { header: 'Origin', operation: 'set', value: origin },
              { header: 'Referer', operation: 'set', value: `${origin}/` },
            ],
          },
          condition: {
            urlFilter: `${qbUrl}/api/`,
            resourceTypes: ['xmlhttprequest', 'other'],
          },
        },
      ],
    });
  } catch {}
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function checkDesktopHealth(desktopPort) {
  try {
    const res = await fetchWithTimeout(
      `http://127.0.0.1:${desktopPort}/health`,
      { method: 'GET' },
      900
    );
    if (!res.ok) return { reachable: false, ready: false };
    const data = await res.json();
    return {
      reachable: Boolean(data && data.ok),
      ready: Boolean(data && data.ready),
    };
  } catch {
    return { reachable: false, ready: false };
  }
}

async function desktopRequest(desktopPort, path, method = 'GET', body = undefined) {
  const res = await fetchWithTimeout(
    `http://127.0.0.1:${desktopPort}${path}`,
    {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    },
    15000
  );
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    throw new Error((json && json.error) || `Watcher Desktop returned ${res.status}`);
  }
  return json;
}

async function qbLogin(cfg) {
  if (!cfg.qbUrl) throw new Error('qBittorrent URL is not configured.');
  await syncQbHeaderRule(cfg.qbUrl);
  const form = new URLSearchParams();
  form.set('username', cfg.qbUsername || '');
  form.set('password', cfg.qbPassword || '');

  const res = await fetchWithTimeout(
    `${cfg.qbUrl}/api/v2/auth/login`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    },
    5000
  );
  const txt = await res.text();
  if (!res.ok || txt.trim() === 'Fails.') {
    throw new Error('qBittorrent login failed. Check username/password in extension settings.');
  }
}

async function qbFetch(cfg, path, options = {}, retryAuth = true) {
  if (!cfg.qbUrl) throw new Error('qBittorrent WebUI URL is not set.');
  await syncQbHeaderRule(cfg.qbUrl);

  const res = await fetchWithTimeout(
    `${cfg.qbUrl}${path}`,
    { ...options, credentials: 'include' },
    8000
  );

  if ((res.status === 401 || res.status === 403) && retryAuth) {
    await qbLogin(cfg);
    return qbFetch(cfg, path, options, false);
  }

  return res;
}

function mapQbState(qbState, progressBytes, totalBytes, amountLeft) {
  const st = String(qbState || '').toLowerCase();
  const finished =
    (totalBytes > 0 && amountLeft === 0) ||
    ['uploading', 'stalledup', 'queuedup', 'forcedup', 'pausedup', 'stoppedup', 'checkingup'].includes(
      st
    );

  if (['error', 'missingfiles'].includes(st)) {
    return { state: 'error', paused: false, seeding: false, finished };
  }
  if (finished) {
    const paused = st === 'pausedup' || st === 'stoppedup';
    return { state: 'completed', paused, seeding: !paused, finished: true };
  }
  if (st === 'pauseddl' || st === 'stoppeddl') {
    return { state: 'paused', paused: true, seeding: false, finished: false };
  }
  if (['metadl', 'forcedmetadl', 'allocating', 'checkingdl', 'checkingresumedata'].includes(st)) {
    return { state: 'initializing', paused: false, seeding: false, finished: false };
  }
  return { state: 'downloading', paused: false, seeding: false, finished: false };
}

function formatEta(etaSeconds) {
  const s = Number(etaSeconds);
  if (!Number.isFinite(s) || s <= 0 || s >= 8640000) return null;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

async function getQbMetaMap() {
  const res = await storageGet([QB_META_KEY]);
  return res[QB_META_KEY] || {};
}

async function saveQbMetaEntry(hash, meta) {
  if (!hash) return;
  const map = await getQbMetaMap();
  map[hash.toLowerCase()] = {
    ...(map[hash.toLowerCase()] || {}),
    ...(meta || {}),
    added_at_ms: (meta && meta.added_at_ms) || (map[hash.toLowerCase()] && map[hash.toLowerCase()].added_at_ms) || Date.now(),
  };
  await storageSet({ [QB_META_KEY]: map });
}

function extractHashFromMagnet(url) {
  const m = String(url || '').match(/urn:btih:([a-fA-F0-9]{40})/i);
  return m ? m[1].toLowerCase() : null;
}

async function getQbSnapshot(cfg) {
  const [infoRes, xferRes, prefsRes] = await Promise.all([
    qbFetch(cfg, '/api/v2/torrents/info?sort=added_on&reverse=true'),
    qbFetch(cfg, '/api/v2/transfer/info'),
    qbFetch(cfg, '/api/v2/app/defaultSavePath').catch(() => null),
  ]);

  if (!infoRes.ok) {
    throw new Error(`qBittorrent returned HTTP ${infoRes.status}`);
  }

  const list = await infoRes.json();
  const xfer = xferRes.ok ? await xferRes.json() : {};
  const defaultSavePath = prefsRes && prefsRes.ok ? await prefsRes.text() : '';
  const metaMap = await getQbMetaMap();

  const torrents = (Array.isArray(list) ? list : []).map((t, idx) => {
    const hash = String(t.hash || '').toLowerCase();
    const totalBytes = Number(t.total_size || t.size || 0);
    const progressBytes = Number(t.completed || t.downloaded || Math.round((t.progress || 0) * totalBytes));
    const amountLeft = Number(t.amount_left ?? Math.max(0, totalBytes - progressBytes));
    const mapped = mapQbState(t.state, progressBytes, totalBytes, amountLeft);
    const pct = totalBytes > 0 ? Math.min(100, Math.max(0, Number(t.progress || 0) * 100)) : mapped.finished ? 100 : 0;

    return {
      id: idx,
      info_hash: hash,
      name: t.name || `Torrent ${hash.slice(0, 8)}`,
      state: mapped.state,
      seeding: mapped.seeding,
      paused: mapped.paused,
      finished: mapped.finished,
      progress_bytes: progressBytes,
      total_bytes: totalBytes,
      uploaded_bytes: Number(t.uploaded || 0),
      progress_percent: pct,
      download_speed_bps: Number(t.dlspeed || 0),
      upload_speed_bps: Number(t.upspeed || 0),
      eta: mapped.finished ? null : formatEta(t.eta),
      peers_live: Number(t.num_leechs || 0),
      peers_connecting: 0,
      seeders_live: Number(t.num_seeds || 0),
      error: mapped.state === 'error' ? `qBittorrent state: ${t.state}` : null,
      output_folder: t.save_path || defaultSavePath || '',
      files: [],
      primary_video_path: t.content_path && isVideoName(t.content_path) ? t.content_path : null,
      meta: metaMap[hash] || null,
    };
  });

  torrents.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? 1 : -1;
    const at = (a.meta && a.meta.added_at_ms) || 0;
    const bt = (b.meta && b.meta.added_at_ms) || 0;
    return bt - at;
  });

  const activeCount = torrents.filter((t) => !t.finished).length;
  const completedCount = torrents.filter((t) => t.finished).length;

  return {
    backend: 'qbittorrent',
    download_dir: defaultSavePath || '',
    torrents,
    total_download_speed_bps: Number(xfer.dl_info_speed || 0),
    total_upload_speed_bps: Number(xfer.up_info_speed || 0),
    active_count: activeCount,
    completed_count: completedCount,
    ready: true,
    init_error: null,
  };
}

async function resolveBackend(cfg) {
  if (cfg.mode === 'desktop') {
    const d = await checkDesktopHealth(cfg.desktopPort);
    return { backend: d.reachable ? 'desktop' : 'none', desktop: d };
  }
  if (cfg.mode === 'qbittorrent') {
    return { backend: cfg.qbUrl ? 'qbittorrent' : 'none', desktop: { reachable: false, ready: false } };
  }
  const d = await checkDesktopHealth(cfg.desktopPort);
  if (d.reachable) return { backend: 'desktop', desktop: d };
  if (cfg.qbUrl) return { backend: 'qbittorrent', desktop: d };
  return { backend: 'none', desktop: d };
}

async function handleAction(action, payload = {}) {
  const cfg = await loadConfig();

  if (action === 'PING' || action === 'GET_STATUS') {
    const resolved = await resolveBackend(cfg);
    let qbConnected = false;
    let qbError = null;
    if (cfg.qbUrl && (resolved.backend === 'qbittorrent' || payload.probeQb)) {
      try {
        const res = await qbFetch(cfg, '/api/v2/app/version');
        qbConnected = res.ok;
        if (!res.ok) qbError = `HTTP ${res.status}`;
      } catch (err) {
        qbError = err && err.message ? err.message : 'Cannot reach qBittorrent';
      }
    }
    return {
      installed: true,
      version: '1.0.0',
      mode: cfg.mode,
      activeBackend: resolved.backend,
      desktopPort: cfg.desktopPort,
      desktopReachable: resolved.desktop.reachable,
      desktopReady: resolved.desktop.ready,
      qbConfigured: Boolean(cfg.qbUrl),
      qbUrl: cfg.qbUrl,
      qbUsername: cfg.qbUsername,
      hasQbPassword: Boolean(cfg.qbPassword),
      qbConnected,
      qbError,
    };
  }

  if (action === 'SAVE_CONFIG') {
    const next = await saveConfig(payload);
    return {
      mode: next.mode,
      desktopPort: next.desktopPort,
      qbUrl: next.qbUrl,
      qbUsername: next.qbUsername,
      hasQbPassword: Boolean(next.qbPassword),
    };
  }

  const { backend } = await resolveBackend(cfg);
  if (backend === 'none') {
    throw new Error(
      'Neither Watcher Desktop nor qBittorrent WebUI is connected. Open Watcher Companion settings to connect one.'
    );
  }

  if (backend === 'desktop') {
    switch (action) {
      case 'GET_DOWNLOADS': {
        const snap = await desktopRequest(cfg.desktopPort, '/downloads', 'GET');
        return { ...snap, backend: 'desktop' };
      }
      case 'ADD_DOWNLOAD':
        return await desktopRequest(cfg.desktopPort, '/downloads/add', 'POST', payload);
      case 'PAUSE_DOWNLOAD':
        return await desktopRequest(cfg.desktopPort, '/downloads/pause', 'POST', payload);
      case 'RESUME_DOWNLOAD':
        return await desktopRequest(cfg.desktopPort, '/downloads/resume', 'POST', payload);
      case 'REMOVE_DOWNLOAD':
        return await desktopRequest(cfg.desktopPort, '/downloads/remove', 'POST', payload);
      case 'GET_SETTINGS':
        return await desktopRequest(cfg.desktopPort, '/settings', 'GET');
      case 'SET_DOWNLOAD_DIR':
        return await desktopRequest(cfg.desktopPort, '/settings/dir', 'POST', payload);
      case 'OPEN_PATH':
        return await desktopRequest(cfg.desktopPort, '/open', 'POST', payload);
      default:
        throw new Error(`Unknown action: ${action}`);
    }
  }

  // qBittorrent WebUI backend
  switch (action) {
    case 'GET_DOWNLOADS':
      return await getQbSnapshot(cfg);

    case 'GET_TORRENT_FILES': {
      const hash = String(payload.hash || '').trim();
      const res = await qbFetch(cfg, `/api/v2/torrents/files?hash=${encodeURIComponent(hash)}`);
      if (!res.ok) throw new Error(`Failed reading files (${res.status})`);
      const list = await res.json();
      const savePath = String(payload.output_folder || '');
      return (Array.isArray(list) ? list : []).map((f, idx) => {
        const len = Number(f.size || 0);
        const pct = Math.min(100, Math.max(0, Number(f.progress || 0) * 100));
        const nameParts = String(f.name || '').split('/');
        const baseName = nameParts[nameParts.length - 1] || f.name;
        const sep = savePath.includes('\\') ? '\\' : '/';
        const fullPath = savePath
          ? `${savePath.replace(/[\\/]+$/, '')}${sep}${String(f.name || '').replace(/[\\/]+/g, sep)}`
          : f.name;
        return {
          index: f.index ?? idx,
          name: baseName,
          relative_path: f.name,
          full_path: fullPath,
          length: len,
          downloaded_bytes: Math.round((len * pct) / 100),
          progress_percent: pct,
          included: Number(f.priority ?? 1) > 0,
          is_video: isVideoName(baseName),
        };
      });
    }

    case 'ADD_DOWNLOAD': {
      const url = String(payload.magnet_or_url || '').trim();
      if (!url) throw new Error('Magnet or URL cannot be empty.');
      const hash = extractHashFromMagnet(url);
      if (hash && payload.meta) {
        await saveQbMetaEntry(hash, payload.meta);
      }
      const form = new FormData();
      form.append('urls', url);
      const res = await qbFetch(cfg, '/api/v2/torrents/add', { method: 'POST', body: form });
      const text = await res.text();
      if (!res.ok || text.trim() === 'Fails.') {
        throw new Error('qBittorrent rejected the torrent URL.');
      }
      return { ok: true, info_hash: hash || '' };
    }

    case 'PAUSE_DOWNLOAD': {
      const hash = String(payload.id_or_hash || '').trim();
      const form = new URLSearchParams({ hashes: hash });
      let res = await qbFetch(cfg, '/api/v2/torrents/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (res.status === 404) {
        res = await qbFetch(cfg, '/api/v2/torrents/pause', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        });
      }
      if (!res.ok) throw new Error(`Failed pausing torrent (${res.status})`);
      return { ok: true };
    }

    case 'RESUME_DOWNLOAD': {
      const hash = String(payload.id_or_hash || '').trim();
      const form = new URLSearchParams({ hashes: hash });
      let res = await qbFetch(cfg, '/api/v2/torrents/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (res.status === 404) {
        res = await qbFetch(cfg, '/api/v2/torrents/resume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        });
      }
      if (!res.ok) throw new Error(`Failed resuming torrent (${res.status})`);
      return { ok: true };
    }

    case 'REMOVE_DOWNLOAD': {
      const hash = String(payload.id_or_hash || '').trim();
      const form = new URLSearchParams({
        hashes: hash,
        deleteFiles: payload.delete_files ? 'true' : 'false',
      });
      const res = await qbFetch(cfg, '/api/v2/torrents/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (!res.ok) throw new Error(`Failed removing torrent (${res.status})`);
      const map = await getQbMetaMap();
      if (map[hash.toLowerCase()]) {
        delete map[hash.toLowerCase()];
        await storageSet({ [QB_META_KEY]: map });
      }
      return { ok: true };
    }

    case 'GET_SETTINGS': {
      const res = await qbFetch(cfg, '/api/v2/app/defaultSavePath');
      const dir = res.ok ? await res.text() : '';
      return { download_dir: dir, default_download_dir: dir };
    }

    case 'SET_DOWNLOAD_DIR': {
      const dir = String(payload.download_dir || '').trim();
      if (!dir) throw new Error('Download directory cannot be empty.');
      const form = new URLSearchParams({
        json: JSON.stringify({ save_path: dir }),
      });
      const res = await qbFetch(cfg, '/api/v2/app/setPreferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (!res.ok) throw new Error(`Failed updating qBittorrent save path (${res.status})`);
      return { download_dir: dir, default_download_dir: dir };
    }

    case 'OPEN_PATH':
      throw new Error('Opening local files directly from browser is supported with Watcher Desktop backend.');

    default:
      throw new Error(`Unknown action: ${action}`);
  }
}

ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object' || !message.action) return false;
  handleAction(message.action, message.payload)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) =>
      sendResponse({ ok: false, error: err && err.message ? err.message : 'Request failed' })
    );
  return true;
});

loadConfig().then((cfg) => {
  if (cfg.qbUrl) syncQbHeaderRule(cfg.qbUrl);
});
