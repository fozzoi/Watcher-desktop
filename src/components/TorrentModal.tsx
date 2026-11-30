"use client";

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  Copy,
  Download,
  FileDown,
  HardDriveDownload,
  Magnet,
  Play,
  Search,
  X,
} from 'lucide-react';
import PageLoading from '@/components/PageLoading';
import { searchTorrents, TorrentResult } from '@/utils/Scraper';
import { openExternalUrl } from '@/utils/browser';
import { isTauriApp } from '@/utils/tauriUpdater';
import {
  buildInAppTorrentPlayerHref,
  buildTorrentStreamUrl,
  downloadTorrentFile,
  enrichMagnetWithTrackers,
  extractInfoHash,
  extractQualityLabel,
  getErrorMessage,
  getTorrentDownloads,
  getTorrentFileUrl,
  startTorrentDownload,
  TorrentDownloadItem,
} from '@/utils/torrentManager';

interface TorrentModalProps {
  onClose: () => void;
  titleText: string;
  tmdbId?: number;
  mediaType?: string;
  posterPath?: string | null;
  torrents: TorrentResult[];
  setTorrents: React.Dispatch<React.SetStateAction<TorrentResult[]>>;
  loading: boolean;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
}

type QualityFilter = 'ALL' | '4K' | '1080p' | '720p';
const emptySubscribe = () => () => {};

export default function TorrentModal({
  onClose,
  titleText,
  tmdbId,
  mediaType,
  posterPath,
  torrents,
  setTorrents,
  loading,
  setLoading,
}: TorrentModalProps) {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const inTauri = mounted && isTauriApp();
  const router = useRouter();

  const handleStreamTorrent = useCallback(
    (torrent: TorrentResult) => {
      const streamHref = buildTorrentStreamUrl(torrent.url, torrent.name);
      if (!streamHref) return;
      if (typeof document !== 'undefined' && !document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
      const targetHref = buildInAppTorrentPlayerHref({
        streamUrl: streamHref,
        title: titleText || torrent.name,
        tmdbId,
        mediaType,
        posterPath,
      });
      onClose();
      router.push(targetHref);
    },
    [mediaType, onClose, posterPath, router, titleText, tmdbId]
  );

  const [searchInput, setSearchInput] = useState(titleText);
  const [qualityFilter, setQualityFilter] = useState<QualityFilter>('ALL');
  const [copiedMagnet, setCopiedMagnet] = useState<string | null>(null);
  const [startingMap, setStartingMap] = useState<Record<string, boolean>>({});
  const [torrentFileBusy, setTorrentFileBusy] = useState<Record<string, boolean>>({});
  const [activeByHash, setActiveByHash] = useState<Record<string, TorrentDownloadItem>>({});
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const refreshActiveDownloads = useCallback(async () => {
    if (!isTauriApp()) return;
    try {
      const snap = await getTorrentDownloads();
      const map: Record<string, TorrentDownloadItem> = {};
      for (const item of snap.torrents) {
        map[item.info_hash.toLowerCase()] = item;
      }
      setActiveByHash(map);
    } catch {}
  }, []);

  useEffect(() => {
    if (!inTauri) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) return refreshActiveDownloads();
    });
    const timer = window.setInterval(() => {
      if (!cancelled) void refreshActiveDownloads();
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [inTauri, refreshActiveDownloads]);

  const filteredTorrents = useMemo(() => {
    if (qualityFilter === 'ALL') return torrents;
    return torrents.filter((t) => {
      const upper = t.name.toUpperCase();
      if (qualityFilter === '4K') return upper.includes('2160P') || /\b4K\b/.test(upper);
      if (qualityFilter === '1080p') return upper.includes('1080P');
      if (qualityFilter === '720p') return upper.includes('720P');
      return true;
    });
  }, [torrents, qualityFilter]);

  const handleRefineSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchInput.trim();
    if (!query || loading) return;
    setLoading(true);
    setNotice(null);
    try {
      const results = await searchTorrents(query);
      setTorrents(results);
    } catch (err: unknown) {
      setNotice({ type: 'err', text: getErrorMessage(err, 'Search failed') });
    } finally {
      setLoading(false);
    }
  };

  const handleCopyMagnet = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedMagnet(url);
    window.setTimeout(() => setCopiedMagnet(null), 2000);
  };

  const handleStartInApp = async (t: TorrentResult) => {
    const hash = extractInfoHash(t.url) || String(t.id);
    setStartingMap((prev) => ({ ...prev, [hash]: true }));
    setNotice(null);
    try {
      await startTorrentDownload(t.url, {
        tmdb_id: tmdbId,
        media_type: mediaType,
        title: titleText,
        poster_path: posterPath ?? null,
        source: t.source,
        quality: extractQualityLabel(t.name),
        size_label: t.size,
      });
      await refreshActiveDownloads();
      setNotice({ type: 'ok', text: `Downloading "${titleText || t.name}" inside Watcher.` });
    } catch (err: unknown) {
      setNotice({ type: 'err', text: getErrorMessage(err, 'Could not start download.') });
    } finally {
      setStartingMap((prev) => ({ ...prev, [hash]: false }));
    }
  };

  const handleDownloadTorrentFileTauri = async (t: TorrentResult) => {
    const hash = extractInfoHash(t.url) || String(t.id);
    setTorrentFileBusy((prev) => ({ ...prev, [hash]: true }));
    setNotice(null);
    try {
      const res = await downloadTorrentFile(t.url, titleText || t.name);
      if (res.ok) {
        setNotice({ type: 'ok', text: 'Saved .torrent file.' });
      } else {
        setNotice({ type: 'err', text: res.error || 'Mirror did not have .torrent file.' });
      }
    } finally {
      setTorrentFileBusy((prev) => ({ ...prev, [hash]: false }));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="torrent-modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Download size={20} style={{ color: 'var(--accent)' }} />
            <h3>Torrents for &ldquo;{titleText}&rdquo;</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {inTauri && (
              <Link href="/downloads" className="btn-secondary modal-dl-link" onClick={onClose}>
                <HardDriveDownload size={14} />
                <span>Downloads</span>
              </Link>
            )}
            <button type="button" className="panel-close-btn" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="torrent-toolbar">
          <form className="torrent-search-form" onSubmit={handleRefineSearch}>
            <Search size={14} className="torrent-search-icon" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Refine torrent query..."
              className="torrent-search-input"
            />
            <button type="submit" className="btn-secondary torrent-search-btn" disabled={loading}>
              Search
            </button>
          </form>

          <div className="quality-chips">
            {(['ALL', '4K', '1080p', '720p'] as QualityFilter[]).map((q) => (
              <button
                key={q}
                type="button"
                className={`q-chip ${qualityFilter === q ? 'active' : ''}`}
                onClick={() => setQualityFilter(q)}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div className={`modal-notice ${notice.type === 'err' ? 'err' : 'ok'}`}>
            <span>{notice.text}</span>
            {inTauri && notice.type === 'ok' && (
              <Link href="/downloads" className="notice-link" onClick={onClose}>
                Open Manager →
              </Link>
            )}
          </div>
        )}

        <div className="torrent-modal-body">
          {loading ? (
            <PageLoading label="Loading torrent sources" />
          ) : filteredTorrents.length > 0 ? (
            <div className="torrent-list">
              {filteredTorrents.map((t) => {
                const hash = extractInfoHash(t.url) || '';
                const key = hash || String(t.id);
                const quality = extractQualityLabel(t.name);
                const activeItem = hash ? activeByHash[hash] : undefined;
                const isStarting = Boolean(startingMap[key]);
                const isSavingFile = Boolean(torrentFileBusy[key]);
                const magnetHref = enrichMagnetWithTrackers(t.url);
                const torrentFileHref = getTorrentFileUrl(t.url);

                return (
                  <div key={t.id} className="torrent-item">
                    <div className="torrent-meta">
                      <span className="torrent-name" title={t.name}>
                        {t.name}
                      </span>
                      <div className="torrent-badges">
                        {quality && <span className="t-badge quality">{quality}</span>}
                        <span className="t-badge source">{t.source}</span>
                        <span className="t-badge size">{t.size}</span>
                        <span className="t-badge seeds">🟢 {t.seeds} seeds</span>
                        <span className="t-badge peers">🔴 {t.peers} peers</span>
                      </div>

                      {inTauri && activeItem && (
                        <div className="inline-dl-progress">
                          <div className="inline-dl-bar">
                            <div
                              className={`inline-dl-fill ${activeItem.finished ? 'done' : ''}`}
                              style={{
                                width: `${activeItem.finished ? 100 : activeItem.progress_percent}%`,
                              }}
                            />
                          </div>
                          <span>
                            {activeItem.finished
                              ? 'Downloaded'
                              : activeItem.paused
                              ? `Paused · ${activeItem.progress_percent.toFixed(0)}%`
                              : `Downloading · ${activeItem.progress_percent.toFixed(0)}%`}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="torrent-actions">
                      {(() => {
                        const streamHref = buildTorrentStreamUrl(t.url, t.name);
                        return inTauri ? (
                          <>
                            {activeItem ? (
                              <Link
                                href="/downloads"
                                className="btn-primary t-action-btn"
                                onClick={onClose}
                              >
                                <HardDriveDownload size={14} />
                                <span>{activeItem.finished ? 'Downloaded' : 'In Queue'}</span>
                              </Link>
                            ) : (
                              <button
                                type="button"
                                className="btn-primary t-action-btn"
                                disabled={isStarting}
                                onClick={() => handleStartInApp(t)}
                              >
                                <HardDriveDownload size={14} />
                                <span>{isStarting ? 'Adding...' : 'Download'}</span>
                              </button>
                            )}

                            {streamHref && (
                              <button
                                type="button"
                                className="btn-secondary t-action-btn"
                                onClick={() => handleStreamTorrent(t)}
                                title="Stream torrent in fullscreen player"
                              >
                                <Play size={14} />
                                <span>Stream</span>
                              </button>
                            )}

                            <button
                              type="button"
                              className="btn-secondary t-action-btn"
                              disabled={isSavingFile}
                              onClick={() => handleDownloadTorrentFileTauri(t)}
                              title="Save .torrent file"
                            >
                              <FileDown size={14} />
                              <span>{isSavingFile ? 'Saving...' : '.torrent'}</span>
                            </button>

                            <button
                              type="button"
                              className="btn-secondary t-action-btn"
                              onClick={() => openExternalUrl(magnetHref)}
                              title="Open Magnet Link"
                            >
                              <Magnet size={14} />
                              <span>Magnet</span>
                            </button>
                          </>
                        ) : (
                          <>
                            {streamHref && (
                              <button
                                type="button"
                                className="btn-primary t-action-btn"
                                onClick={() => handleStreamTorrent(t)}
                                title="Stream torrent in fullscreen player"
                              >
                                <Play size={14} />
                                <span>Stream</span>
                              </button>
                            )}

                            <a
                              href={magnetHref}
                              className="btn-secondary t-action-btn"
                              title="Open Magnet Link"
                            >
                              <Magnet size={14} />
                              <span>Magnet</span>
                            </a>

                            {torrentFileHref && (
                              <a
                                href={torrentFileHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-secondary t-action-btn"
                                title="Download .torrent file"
                              >
                                <FileDown size={14} />
                                <span>.torrent</span>
                              </a>
                            )}
                          </>
                        );
                      })()}

                      <button
                        type="button"
                        className="btn-secondary t-action-icon"
                        onClick={() => handleCopyMagnet(magnetHref)}
                        title="Copy Magnet Link"
                      >
                        {copiedMagnet === magnetHref ? (
                          <Check size={14} color="#30D158" />
                        ) : (
                          <Copy size={14} />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="empty-text">
              {torrents.length > 0
                ? 'No torrents match this quality filter. Try selecting ALL.'
                : 'No torrent results found. Try adjusting the search query above.'}
            </p>
          )}
        </div>
      </div>

      <style jsx>{`
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.8);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 100;
          padding: 20px;
        }
        .torrent-modal-content {
          width: 100%;
          max-width: 820px;
          max-height: 84vh;
          display: flex;
          flex-direction: column;
          border-radius: var(--border-radius-md);
          overflow: hidden;
          border: 1px solid var(--tint-border-strong, var(--card-border));
          background: color-mix(in srgb, var(--accent) 12%, rgba(14, 14, 18, 0.97));
          color: #fff;
        }
        .modal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 14px 18px;
          border-bottom: 1px solid var(--tint-border, rgba(255, 255, 255, 0.1));
        }
        .modal-header h3 {
          font-size: 16px;
          font-weight: 700;
        }
        .modal-dl-link {
          padding: 6px 10px;
          font-size: 12px;
          border-radius: 10px;
          gap: 6px;
        }
        .torrent-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 12px 18px;
          border-bottom: 1px solid var(--tint-border, rgba(255, 255, 255, 0.08));
          flex-wrap: wrap;
        }
        .torrent-search-form {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: 1;
          min-width: 220px;
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 10px;
          padding: 4px 6px 4px 10px;
        }
        .torrent-search-icon {
          color: rgba(255, 255, 255, 0.55);
          flex-shrink: 0;
        }
        .torrent-search-input {
          background: transparent;
          border: none;
          outline: none;
          color: #fff;
          font-size: 13px;
          flex: 1;
          min-width: 0;
        }
        .torrent-search-btn {
          padding: 5px 10px;
          font-size: 12px;
          border-radius: 7px;
        }
        .quality-chips {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .q-chip {
          padding: 5px 10px;
          border-radius: 8px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.05);
          color: rgba(255, 255, 255, 0.75);
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .q-chip.active {
          background: var(--accent, #e50914);
          border-color: var(--accent, #e50914);
          color: #fff;
        }
        .modal-notice {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 8px 18px;
          font-size: 12.5px;
          font-weight: 600;
        }
        .modal-notice.ok {
          background: rgba(48, 209, 88, 0.15);
          color: #4ade80;
        }
        .modal-notice.err {
          background: rgba(239, 68, 68, 0.16);
          color: #f87171;
        }
        .notice-link {
          color: #fff;
          text-decoration: underline;
        }
        .torrent-modal-body {
          padding: 16px 18px;
          overflow-y: auto;
        }
        .torrent-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .torrent-item {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 12px 14px;
          border-radius: 12px;
          gap: 14px;
          background: var(--tint, rgba(255, 255, 255, 0.05));
          border: 1px solid var(--tint-border, rgba(255, 255, 255, 0.1));
          flex-wrap: wrap;
        }
        .torrent-meta {
          flex: 1;
          min-width: 240px;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .torrent-name {
          font-size: 13px;
          font-weight: 600;
          word-break: break-word;
        }
        .torrent-badges {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .t-badge {
          font-size: 11px;
          padding: 2px 7px;
          border-radius: 6px;
          background: var(--tint-strong, rgba(255, 255, 255, 0.1));
        }
        .t-badge.quality {
          background: rgba(229, 9, 20, 0.25);
          color: #fff;
          font-weight: 700;
        }
        .inline-dl-progress {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 11.5px;
          color: rgba(255, 255, 255, 0.85);
          margin-top: 2px;
        }
        .inline-dl-bar {
          width: 110px;
          height: 5px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.14);
          overflow: hidden;
        }
        .inline-dl-fill {
          height: 100%;
          background: var(--accent, #e50914);
        }
        .inline-dl-fill.done {
          background: #30d158;
        }
        .torrent-actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .t-action-btn {
          padding: 6px 11px;
          font-size: 12px;
          border-radius: 9px;
          gap: 5px;
          text-decoration: none;
        }
        .t-action-icon {
          padding: 6px 9px;
          border-radius: 9px;
        }
        .empty-text {
          text-align: center;
          color: rgba(255, 255, 255, 0.7);
          padding: 28px 12px;
          font-size: 13.5px;
        }
      `}</style>
    </div>
  );
}
