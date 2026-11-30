// src/utils/torrentManager.ts
"use client";

import { isTauriApp } from './tauriUpdater';

const API_BASE_URL = 'https://watcher-api-rho.vercel.app';

const PUBLIC_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.bittor.pw:1337/announce',
  'udp://public.popcorn-tracker.org:6969/announce',
];

const WEBTORRENT_TRACKERS = [
  'wss://wstracker.online',
  'wss://asdxwqw.com',
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
];

const UTORRENT_LITE_PLAYER_URL = 'https://lite.utorrent.com/player';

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

function appendMissingTrackers(magnet: string, trackersToEnsure: string[]): string {
  const existing = new Set<string>();
  const matches = magnet.matchAll(/[?&]tr=([^&]+)/gi);
  for (const m of matches) {
    try {
      existing.add(decodeURIComponent(m[1]).toLowerCase());
    } catch {
      existing.add(m[1].toLowerCase());
    }
  }

  const additions = trackersToEnsure.filter((tr) => !existing.has(tr.toLowerCase()));
  if (additions.length === 0) return magnet;
  const separator = magnet.includes('?') ? '&' : '?';
  const encoded = additions.map((tr) => `tr=${encodeURIComponent(tr)}`).join('&');
  return `${magnet}${separator}${encoded}`;
}

export function enrichMagnetWithTrackers(url: string): string {
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith('magnet:?')) return trimmed;
  if (trimmed.includes('&tr=') || trimmed.includes('?tr=')) return trimmed;
  return appendMissingTrackers(trimmed, PUBLIC_TRACKERS);
}

function encodeBase64Ascii(input: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let i = 0; i < input.length; i += 3) {
    const b1 = input.charCodeAt(i) & 0xff;
    const hasB2 = i + 1 < input.length;
    const hasB3 = i + 2 < input.length;
    const b2 = hasB2 ? input.charCodeAt(i + 1) & 0xff : 0;
    const b3 = hasB3 ? input.charCodeAt(i + 2) & 0xff : 0;
    const triplet = (b1 << 16) | (b2 << 8) | b3;
    output += alphabet[(triplet >> 18) & 0x3f];
    output += alphabet[(triplet >> 12) & 0x3f];
    output += hasB2 ? alphabet[(triplet >> 6) & 0x3f] : '=';
    output += hasB3 ? alphabet[triplet & 0x3f] : '=';
  }
  return output;
}

/**
 * Build a µTorrent Lite WebTorrent streaming URL (`https://lite.utorrent.com/player?m=...&i=0`)
 * ensuring both UDP and WebSocket (`wss://`) trackers are present and the payload is ASCII-safe for `atob()`.
 */
export function buildTorrentStreamUrl(
  magnetUrl: string,
  fallbackName?: string,
  fileIndex: number = 0
): string | null {
  const trimmed = magnetUrl.trim();
  if (!trimmed.toLowerCase().startsWith('magnet:?')) return null;

  let enriched = enrichMagnetWithTrackers(trimmed);
  if (fallbackName && !/[?&]dn=/i.test(enriched)) {
    enriched = `${enriched}&dn=${encodeURIComponent(fallbackName)}`;
  }
  enriched = appendMissingTrackers(enriched, WEBTORRENT_TRACKERS);

  // lite.utorrent.com decodes `m` via window.atob(), so ensure every character is 7-bit ASCII.
  const asciiMagnet = enriched.replace(/[^\x00-\x7F]+/g, (segment) => encodeURIComponent(segment));
  const encodedMagnet = encodeBase64Ascii(asciiMagnet);
  const params = new URLSearchParams({
    m: encodedMagnet,
    i: String(fileIndex),
  });
  return `${UTORRENT_LITE_PLAYER_URL}?${params.toString()}`;
}

export function parseSafeTorrentPlayerUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'lite.utorrent.com') {
      return null;
    }
    if (!parsed.pathname.startsWith('/player')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function buildInAppTorrentPlayerHref({
  streamUrl,
  title,
  tmdbId,
  mediaType,
  posterPath,
}: {
  streamUrl: string;
  title?: string;
  tmdbId?: number;
  mediaType?: string;
  posterPath?: string | null;
}): string {
  const params = new URLSearchParams({
    id: String(tmdbId && Number.isFinite(tmdbId) && tmdbId > 0 ? tmdbId : 0),
    type: mediaType === 'tv' ? 'tv' : 'movie',
    title: title?.trim() || 'Torrent Stream',
    torrentUrl: streamUrl,
  });
  if (posterPath) {
    params.set('poster', posterPath);
  }
  return `/player?${params.toString()}`;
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

export async function getTorrentDownloads(): Promise<TorrentManagerSnapshot> {
  if (!isTauriApp()) {
    return {
      download_dir: '',
      torrents: [],
      total_download_speed_bps: 0,
      total_upload_speed_bps: 0,
      active_count: 0,
      completed_count: 0,
      ready: false,
      init_error: 'Not running inside Watcher Desktop',
    };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<TorrentManagerSnapshot>('get_torrent_downloads');
}

export async function startTorrentDownload(
  magnetOrUrl: string,
  meta?: WatcherTorrentMetaInput,
  onlyFiles?: number[]
): Promise<TorrentDownloadItem> {
  if (!isTauriApp()) {
    throw new Error('Built-in torrent downloads are only available in Watcher Desktop.');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const enriched = enrichMagnetWithTrackers(magnetOrUrl);
  const res = await invoke<TorrentDownloadItem>('start_torrent_download', {
    magnetOrUrl: enriched,
    onlyFiles: onlyFiles ?? null,
    meta: meta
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
      : null,
  });
  notifyTorrentStateChanged();
  return res;
}

export async function pauseTorrentDownload(idOrHash: number | string): Promise<void> {
  if (!isTauriApp()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('pause_torrent_download', { idOrHash: String(idOrHash) });
  notifyTorrentStateChanged();
}

export async function resumeTorrentDownload(idOrHash: number | string): Promise<void> {
  if (!isTauriApp()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('resume_torrent_download', { idOrHash: String(idOrHash) });
  notifyTorrentStateChanged();
}

export async function removeTorrentDownload(
  idOrHash: number | string,
  deleteFiles: boolean
): Promise<void> {
  if (!isTauriApp()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('remove_torrent_download', { idOrHash: String(idOrHash), deleteFiles });
  notifyTorrentStateChanged();
}

export async function getTorrentSettings(): Promise<TorrentSettings> {
  if (!isTauriApp()) {
    return { download_dir: '', default_download_dir: '' };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<TorrentSettings>('get_torrent_settings');
}

export async function setTorrentDownloadDir(downloadDir: string): Promise<TorrentSettings> {
  if (!isTauriApp()) {
    throw new Error('Download directory setting is only available in Watcher Desktop.');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const res = await invoke<TorrentSettings>('set_torrent_download_dir', { downloadDir });
  notifyTorrentStateChanged();
  return res;
}

export async function openDownloadedItem(path: string, revealOnly: boolean): Promise<void> {
  if (!isTauriApp()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_downloaded_item', { path, revealOnly });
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
