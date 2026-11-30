// src/utils/torrentManager.ts
"use client";

import { isTauriApp } from './tauriUpdater';

const API_BASE_URL = 'https://watcher-api-rho.vercel.app';
const WEB_TORRENT_HISTORY_KEY = 'watcher.web.torrents.v1';
const EXT_REQ_CHANNEL = 'WATCHER_EXT_REQ_V1';
const EXT_RES_CHANNEL = 'WATCHER_EXT_RES_V1';

const PUBLIC_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.bittor.pw:1337/announce',
];

export interface WatcherTorrentMetaInput {
  tmdb_id?: number;
  media_type?: string;
  title?: string;
  poster_path?: string | null;
  source?: string;
  quality?: string;
  size_label?: string;
  added_at_ms?: number;
}

export interface TorrentFileItem {
  index: number;
  name: string;
  relative_path: string;
  full_path: string;
  length: number;
  downloaded_bytes: number;
  progress_percent: number;
  included: boolean;
  is_video: boolean;
}

export type TorrentDownloadState =
  | 'initializing'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'error';

export interface TorrentDownloadItem {
  id: number;
  info_hash: string;
  name: string;
  state: TorrentDownloadState;
  seeding: boolean;
  paused: boolean;
  finished: boolean;
  progress_bytes: number;
  total_bytes: number;
  uploaded_bytes: number;
  progress_percent: number;
  download_speed_bps: number;
  upload_speed_bps: number;
  eta: string | null;
  peers_live: number;
  peers_connecting: number;
  seeders_live: number;
  error: string | null;
  output_folder: string;
  files: TorrentFileItem[];
  primary_video_path: string | null;
  meta: WatcherTorrentMetaInput | null;
}

export interface TorrentManagerSnapshot {
  backend?: 'tauri' | 'desktop' | 'qbittorrent';
  download_dir: string;
  torrents: TorrentDownloadItem[];
  total_download_speed_bps: number;
  total_upload_speed_bps: number;
  active_count: number;
  completed_count: number;
  ready: boolean;
  init_error: string | null;
}

export interface TorrentSettings {
  download_dir: string;
  default_download_dir: string;
}

export type ExtensionBackendMode = 'auto' | 'desktop' | 'qbittorrent';

export interface ExtensionStatus {
  installed: boolean;
  version: string;
  mode: ExtensionBackendMode;
  activeBackend: 'desktop' | 'qbittorrent' | 'none';
  desktopPort: number;
  desktopReachable: boolean;
  desktopReady: boolean;
  qbConfigured: boolean;
  qbUrl: string;
  qbUsername: string;
  hasQbPassword: boolean;
  qbConnected: boolean;
  qbError: string | null;
}

export interface SaveExtensionConfigInput {
  mode: ExtensionBackendMode;
  qbUrl?: string;
  qbUsername?: string;
  qbPassword?: string;
  clearQbPassword?: boolean;
}

export interface WebTorrentHistoryItem {
  info_hash: string;
  name: string;
  magnet: string;
  source?: string;
  size?: string;
  quality?: string;
  tmdb_id?: number;
  media_type?: string;
  title?: string;
  poster_path?: string | null;
  action: 'torrent-file' | 'magnet';
  created_at_ms: number;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32ToHex(input: string): string | null {
  const clean = input.toUpperCase().replace(/=+$/, '');
  if (!/^[A-Z2-7]+$/.test(clean)) return null;
  let bits = '';
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    bits += idx.toString(2).padStart(5, '0');
  }
  let hex = '';
  for (let i = 0; i + 4 <= bits.length; i += 4) {
    hex += Number.parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex.length === 40 ? hex.toLowerCase() : null;
}

export function extractInfoHash(urlOrHash: string): string | null {
  const trimmed = String(urlOrHash || '').trim();
  if (!trimmed) return null;

  if (/^[a-fA-F0-9]{40}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^[a-zA-Z2-7]{32}$/.test(trimmed)) {
    return base32ToHex(trimmed);
  }

  const hexMatch = trimmed.match(/urn:btih:([a-fA-F0-9]{40})/i);
  if (hexMatch) return hexMatch[1].toLowerCase();

  const b32Match = trimmed.match(/urn:btih:([a-zA-Z2-7]{32})/i);
  if (b32Match) return base32ToHex(b32Match[1]);

  return null;
}

export function extractQualityLabel(name: string): string | undefined {
  const upper = (name || '').toUpperCase();
  if (upper.includes('2160P') || /\b4K\b/.test(upper)) return '4K';
  if (upper.includes('1080P')) return '1080p';
  if (upper.includes('720P')) return '720p';
  if (upper.includes('480P')) return '480p';
  if (upper.includes('REMUX')) return 'REMUX';
  if (upper.includes('HDR')) return 'HDR';
  return undefined;
}

export function enrichMagnetWithTrackers(url: string): string {
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith('magnet:?')) return trimmed;
  if (trimmed.includes('&tr=') || trimmed.includes('?tr=')) return trimmed;
  const trackers = PUBLIC_TRACKERS.map((tr) => `tr=${encodeURIComponent(tr)}`).join('&');
  return `${trimmed}&${trackers}`;
}

export function getTorrentFileUrl(magnetOrHash: string): string | null {
  const hash = extractInfoHash(magnetOrHash);
  if (!hash) return null;
  return `${API_BASE_URL}/api/torrent-file?hash=${encodeURIComponent(hash)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 B/s';
  return `${formatBytes(bps)}/s`;
}

export function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}

function notifyTorrentStateChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('watcher_torrents_changed'));
  }
}

export function hasExtensionMarker(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.documentElement?.dataset?.watcherExtension);
}

let reqSeq = 0;

function callExtension<T>(
  action: string,
  payload?: Record<string, unknown>,
  timeoutMs = 5000
): Promise<T> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Extension bridge unavailable during SSR'));
  }

  const requestId = `wr_${Date.now()}_${++reqSeq}`;

  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('Watcher Companion extension did not respond.'));
    }, timeoutMs);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      const msg = event.data as
        | {
            channel?: string;
            requestId?: string;
            ok?: boolean;
            data?: T;
            error?: string;
          }
        | undefined;
      if (!msg || msg.channel !== EXT_RES_CHANNEL || msg.requestId !== requestId) return;

      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      if (msg.ok) {
        resolve(msg.data as T);
      } else {
        reject(new Error(msg.error || 'Extension action failed'));
      }
    }

    window.addEventListener('message', onMessage);
    window.postMessage(
      { channel: EXT_REQ_CHANNEL, requestId, action, payload: payload ?? {} },
      window.location.origin
    );
  });
}

export async function getExtensionStatus(probeQb = false): Promise<ExtensionStatus | null> {
  if (isTauriApp() || typeof window === 'undefined') return null;
  try {
    return await callExtension<ExtensionStatus>('GET_STATUS', { probeQb }, probeQb ? 4500 : 1200);
  } catch {
    return null;
  }
}

export async function saveExtensionConfig(input: SaveExtensionConfigInput): Promise<void> {
  await callExtension('SAVE_CONFIG', input as unknown as Record<string, unknown>, 4000);
  notifyTorrentStateChanged();
}

export async function getExtensionTorrentFiles(
  hash: string,
  outputFolder: string
): Promise<TorrentFileItem[]> {
  return callExtension<TorrentFileItem[]>('GET_TORRENT_FILES', {
    hash,
    output_folder: outputFolder,
  });
}

export async function getTorrentDownloads(): Promise<TorrentManagerSnapshot> {
  if (isTauriApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const res = await invoke<TorrentManagerSnapshot>('get_torrent_downloads');
    return { ...res, backend: 'tauri' };
  }

  try {
    return await callExtension<TorrentManagerSnapshot>('GET_DOWNLOADS', undefined, 5000);
  } catch (err) {
    return {
      download_dir: '',
      torrents: [],
      total_download_speed_bps: 0,
      total_upload_speed_bps: 0,
      active_count: 0,
      completed_count: 0,
      ready: false,
      init_error: getErrorMessage(err, 'Watcher Companion extension not connected'),
    };
  }
}

export async function startTorrentDownload(
  magnetOrUrl: string,
  meta?: WatcherTorrentMetaInput,
  onlyFiles?: number[]
): Promise<TorrentDownloadItem> {
  const enriched = enrichMagnetWithTrackers(magnetOrUrl);
  const metaPayload = meta
    ? {
        tmdb_id: meta.tmdb_id ?? null,
        media_type: meta.media_type ?? null,
        title: meta.title ?? null,
        poster_path: meta.poster_path ?? null,
        source: meta.source ?? null,
        quality: meta.quality ?? null,
        size_label: meta.size_label ?? null,
        added_at_ms: meta.added_at_ms ?? Date.now(),
      }
    : null;

  if (isTauriApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const res = await invoke<TorrentDownloadItem>('start_torrent_download', {
      magnetOrUrl: enriched,
      onlyFiles: onlyFiles ?? null,
      meta: metaPayload,
    });
    notifyTorrentStateChanged();
    return res;
  }

  const res = await callExtension<TorrentDownloadItem>(
    'ADD_DOWNLOAD',
    {
      magnet_or_url: enriched,
      only_files: onlyFiles ?? null,
      meta: metaPayload,
    },
    10000
  );
  notifyTorrentStateChanged();
  return res;
}

export async function pauseTorrentDownload(idOrHash: number | string): Promise<void> {
  if (isTauriApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('pause_torrent_download', { idOrHash: String(idOrHash) });
    notifyTorrentStateChanged();
    return;
  }
  await callExtension('PAUSE_DOWNLOAD', { id_or_hash: String(idOrHash) });
  notifyTorrentStateChanged();
}

export async function resumeTorrentDownload(idOrHash: number | string): Promise<void> {
  if (isTauriApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('resume_torrent_download', { idOrHash: String(idOrHash) });
    notifyTorrentStateChanged();
    return;
  }
  await callExtension('RESUME_DOWNLOAD', { id_or_hash: String(idOrHash) });
  notifyTorrentStateChanged();
}

export async function removeTorrentDownload(
  idOrHash: number | string,
  deleteFiles: boolean
): Promise<void> {
  if (isTauriApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('remove_torrent_download', { idOrHash: String(idOrHash), deleteFiles });
    notifyTorrentStateChanged();
    return;
  }
  await callExtension('REMOVE_DOWNLOAD', {
    id_or_hash: String(idOrHash),
    delete_files: deleteFiles,
  });
  notifyTorrentStateChanged();
}

export async function getTorrentSettings(): Promise<TorrentSettings> {
  if (isTauriApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<TorrentSettings>('get_torrent_settings');
  }
  return callExtension<TorrentSettings>('GET_SETTINGS');
}

export async function setTorrentDownloadDir(downloadDir: string): Promise<TorrentSettings> {
  if (isTauriApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const res = await invoke<TorrentSettings>('set_torrent_download_dir', { downloadDir });
    notifyTorrentStateChanged();
    return res;
  }
  const res = await callExtension<TorrentSettings>('SET_DOWNLOAD_DIR', { download_dir: downloadDir });
  notifyTorrentStateChanged();
  return res;
}

export async function openDownloadedItem(path: string, revealOnly: boolean): Promise<void> {
  if (isTauriApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_downloaded_item', { path, revealOnly });
    return;
  }
  await callExtension('OPEN_PATH', { path, reveal_only: revealOnly });
}

export async function downloadTorrentFile(
  magnetOrHash: string,
  suggestedName?: string
): Promise<{ ok: boolean; error?: string }> {
  const url = getTorrentFileUrl(magnetOrHash);
  if (!url) {
    return { ok: false, error: 'Could not extract infohash for .torrent mirror.' };
  }

  try {
    const response = await fetch(url);
    if (!response.ok) {
      if (response.status === 404) {
        return {
          ok: false,
          error: 'Not cached in .torrent mirrors yet — use Magnet instead.',
        };
      }
      return { ok: false, error: `Torrent mirror returned ${response.status}.` };
    }

    const blob = await response.blob();
    if (blob.size < 40) {
      return { ok: false, error: 'Invalid .torrent file response.' };
    }

    const cleanName = (suggestedName || extractInfoHash(magnetOrHash) || 'watcher')
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
      .trim()
      .slice(0, 80);

    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${cleanName || 'watcher'}.torrent`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);

    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: getErrorMessage(err, 'Failed downloading .torrent file.') };
  }
}

export function getWebTorrentHistory(): WebTorrentHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WEB_TORRENT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordWebTorrentHistory(entry: Omit<WebTorrentHistoryItem, 'created_at_ms'>) {
  if (typeof window === 'undefined') return;
  const existing = getWebTorrentHistory().filter(
    (item) => item.info_hash !== entry.info_hash
  );
  const next: WebTorrentHistoryItem[] = [
    { ...entry, created_at_ms: Date.now() },
    ...existing,
  ].slice(0, 60);
  try {
    window.localStorage.setItem(WEB_TORRENT_HISTORY_KEY, JSON.stringify(next));
    notifyTorrentStateChanged();
  } catch {}
}

export function removeWebTorrentHistoryItem(infoHash: string) {
  if (typeof window === 'undefined') return;
  const next = getWebTorrentHistory().filter((item) => item.info_hash !== infoHash);
  try {
    window.localStorage.setItem(WEB_TORRENT_HISTORY_KEY, JSON.stringify(next));
    notifyTorrentStateChanged();
  } catch {}
}

export function clearWebTorrentHistory() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(WEB_TORRENT_HISTORY_KEY);
    notifyTorrentStateChanged();
  } catch {}
}
