"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  Film,
  Folder,
  FolderOpen,
  HardDriveDownload,
  Magnet,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { getImageUrl } from '@/utils/tmdb';
import { openExternalUrl } from '@/utils/browser';
import { isTauriApp } from '@/utils/tauriUpdater';
import {
  clearWebTorrentHistory,
  downloadTorrentFile,
  ExtensionBackendMode,
  ExtensionStatus,
  formatBytes,
  formatSpeed,
  getErrorMessage,
  getExtensionStatus,
  getExtensionTorrentFiles,
  getTorrentDownloads,
  getTorrentSettings,
  getWebTorrentHistory,
  openDownloadedItem,
  pauseTorrentDownload,
  removeTorrentDownload,
  removeWebTorrentHistoryItem,
  resumeTorrentDownload,
  saveExtensionConfig,
  setTorrentDownloadDir,
  startTorrentDownload,
  TorrentDownloadItem,
  TorrentFileItem,
  TorrentManagerSnapshot,
  WebTorrentHistoryItem,
} from '@/utils/torrentManager';
import PageLoading from '@/components/PageLoading';

type FilterTab = 'all' | 'downloading' | 'downloaded';
const emptySubscribe = () => () => {};

export default function DownloadsPage() {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const inTauri = mounted && isTauriApp();
  const [loading, setLoading] = useState(true);

  const [snapshot, setSnapshot] = useState<TorrentManagerSnapshot | null>(null);
  const [extStatus, setExtStatus] = useState<ExtensionStatus | null>(null);
  const [defaultDownloadDir, setDefaultDownloadDir] = useState('');
  const [webHistory, setWebHistory] = useState<WebTorrentHistoryItem[]>([]);

  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFiles, setExpandedFiles] = useState<Record<string, boolean>>({});
  const [loadedQbFiles, setLoadedQbFiles] = useState<Record<string, TorrentFileItem[]>>({});
  const [loadingFilesHash, setLoadingFilesHash] = useState<Record<string, boolean>>({});
  const [confirmRemoveHash, setConfirmRemoveHash] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<Record<string, string>>({});

  // Add Magnet / URL form
  const [showAddForm, setShowAddForm] = useState(false);
  const [magnetInput, setMagnetInput] = useState('');
  const [customTitleInput, setCustomTitleInput] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  // Download Folder Editor
  const [editingFolder, setEditingFolder] = useState(false);
  const [folderInput, setFolderInput] = useState('');
  const [savingFolder, setSavingFolder] = useState(false);

  // Extension Settings Panel (Web)
  const [showExtConfig, setShowExtConfig] = useState(false);
  const [extMode, setExtMode] = useState<ExtensionBackendMode>('auto');
  const [qbUrlInput, setQbUrlInput] = useState('http://127.0.0.1:8080');
  const [qbUserInput, setQbUserInput] = useState('');
  const [qbPassInput, setQbPassInput] = useState('');
  const [savingExtCfg, setSavingExtCfg] = useState(false);
  const extInputsSeededRef = useRef(false);

  // Feedback banner
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const pushFeedback = useCallback((type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setFeedback(null), 4500);
  }, []);

  const refreshData = useCallback(async () => {
    if (isTauriApp()) {
      try {
        const [snap, settings] = await Promise.all([
          getTorrentDownloads(),
          getTorrentSettings().catch(() => null),
        ]);
        setSnapshot(snap);
        if (settings) {
          setDefaultDownloadDir(settings.default_download_dir);
          setFolderInput((prev) => (prev ? prev : settings.download_dir));
        } else if (snap.download_dir) {
          setFolderInput((prev) => (prev ? prev : snap.download_dir));
        }
      } catch (err: unknown) {
        pushFeedback('err', getErrorMessage(err, 'Failed reading downloads'));
      } finally {
        setLoading(false);
      }
      return;
    }

    const status = await getExtensionStatus(false);
    setExtStatus(status);
    if (status && !extInputsSeededRef.current) {
      extInputsSeededRef.current = true;
      setExtMode(status.mode);
      if (status.qbUrl) setQbUrlInput(status.qbUrl);
      if (status.qbUsername) setQbUserInput(status.qbUsername);
      if (status.activeBackend === 'none') setShowExtConfig(true);
    }

    if (status?.installed && status.activeBackend !== 'none') {
      try {
        const snap = await getTorrentDownloads();
        setSnapshot(snap);
        if (snap.download_dir) {
          setFolderInput((prev) => (prev ? prev : snap.download_dir));
        }
      } catch (err: unknown) {
        pushFeedback('err', getErrorMessage(err, 'Failed loading extension downloads'));
      }
    } else {
      setSnapshot(null);
      setWebHistory(getWebTorrentHistory());
    }
    setLoading(false);
  }, [pushFeedback]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) return refreshData();
    });

    const onChange = () => {
      void refreshData();
    };
    window.addEventListener('watcher_torrents_changed', onChange);
    window.addEventListener('watcher_extension_ready', onChange);
    return () => {
      cancelled = true;
      window.removeEventListener('watcher_torrents_changed', onChange);
      window.removeEventListener('watcher_extension_ready', onChange);
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, [refreshData]);

  const bridgeConnected = Boolean(
    inTauri || (extStatus?.installed && extStatus.activeBackend !== 'none')
  );
  const canOpenLocalPaths = Boolean(
    inTauri || snapshot?.backend === 'desktop'
  );

  // Adaptive live polling for Tauri OR Extension-bridged Web
  useEffect(() => {
    if (!mounted || !bridgeConnected) return;
    const hasActiveTransfer = Boolean(
      snapshot?.torrents.some(
        (t) =>
          t.state === 'downloading' ||
          t.state === 'initializing' ||
          t.download_speed_bps > 0 ||
          t.seeding
      )
    );
    const delay = hasActiveTransfer ? 1000 : 2500;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshData();
    }, delay);
    return () => window.clearInterval(timer);
  }, [mounted, bridgeConnected, snapshot, refreshData]);

  const torrents = useMemo(() => snapshot?.torrents ?? [], [snapshot]);

  const counts = useMemo(() => {
    const downloading = torrents.filter((t) => !t.finished).length;
    const downloaded = torrents.filter((t) => t.finished).length;
    return { all: torrents.length, downloading, downloaded };
  }, [torrents]);

  const filteredTorrents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return torrents.filter((t) => {
      if (activeTab === 'downloading' && t.finished) return false;
      if (activeTab === 'downloaded' && !t.finished) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        (t.meta?.title || '').toLowerCase().includes(q) ||
        t.info_hash.toLowerCase().includes(q)
      );
    });
  }, [torrents, activeTab, searchQuery]);

  const filteredWebHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return webHistory;
    return webHistory.filter(
      (w) =>
        w.name.toLowerCase().includes(q) ||
        (w.title || '').toLowerCase().includes(q) ||
        w.info_hash.toLowerCase().includes(q)
    );
  }, [webHistory, searchQuery]);

  const handleAddMagnet = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = magnetInput.trim();
    if (!raw) return;

    if (!bridgeConnected) {
      if (raw.startsWith('magnet:?') || /^[a-fA-F0-9]{40}$/.test(raw)) {
        const res = await downloadTorrentFile(raw, customTitleInput.trim() || undefined);
        if (res.ok) {
          pushFeedback('ok', 'Downloaded .torrent file from mirror.');
        } else {
          await openExternalUrl(raw);
          pushFeedback('ok', 'Opened magnet link.');
        }
      } else {
        await openExternalUrl(raw);
      }
      setMagnetInput('');
      setCustomTitleInput('');
      setShowAddForm(false);
      return;
    }

    setIsAdding(true);
    try {
      await startTorrentDownload(
        raw,
        customTitleInput.trim() ? { title: customTitleInput.trim() } : undefined
      );
      setMagnetInput('');
      setCustomTitleInput('');
      setShowAddForm(false);
      setActiveTab('downloading');
      pushFeedback('ok', 'Download added to queue.');
      await refreshData();
    } catch (err: unknown) {
      pushFeedback('err', getErrorMessage(err, 'Could not start torrent download'));
    } finally {
      setIsAdding(false);
    }
  };

  const handleSaveFolder = async () => {
    const trimmed = folderInput.trim();
    if (!trimmed) return;
    setSavingFolder(true);
    try {
      const updated = await setTorrentDownloadDir(trimmed);
      setFolderInput(updated.download_dir);
      setEditingFolder(false);
      pushFeedback('ok', `Download folder updated to ${updated.download_dir}`);
      await refreshData();
    } catch (err: unknown) {
      pushFeedback('err', getErrorMessage(err, 'Failed updating download folder'));
    } finally {
      setSavingFolder(false);
    }
  };

  const handleSaveExtensionSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingExtCfg(true);
    try {
      await saveExtensionConfig({
        mode: extMode,
        qbUrl: qbUrlInput.trim(),
        qbUsername: qbUserInput.trim(),
        ...(qbPassInput !== '' ? { qbPassword: qbPassInput } : {}),
      });
      setQbPassInput('');
      const probe = await getExtensionStatus(true);
      setExtStatus(probe);
      if (probe?.activeBackend !== 'none') {
        setShowExtConfig(false);
        pushFeedback(
          'ok',
          probe?.activeBackend === 'desktop'
            ? 'Connected to Watcher Desktop via Companion Extension.'
            : 'Connected to qBittorrent WebUI via Companion Extension.'
        );
      } else {
        pushFeedback(
          'err',
          probe?.qbError || 'Saved settings, but no local backend is reachable yet.'
        );
      }
      await refreshData();
    } catch (err: unknown) {
      pushFeedback('err', getErrorMessage(err, 'Failed saving extension settings'));
    } finally {
      setSavingExtCfg(false);
    }
  };

  const handleToggleFiles = async (item: TorrentDownloadItem) => {
    const hash = item.info_hash;
    const nextOpen = !expandedFiles[hash];
    setExpandedFiles((prev) => ({ ...prev, [hash]: nextOpen }));

    if (
      nextOpen &&
      item.files.length === 0 &&
      !loadedQbFiles[hash] &&
      snapshot?.backend === 'qbittorrent'
    ) {
      setLoadingFilesHash((prev) => ({ ...prev, [hash]: true }));
      try {
        const files = await getExtensionTorrentFiles(hash, item.output_folder);
        setLoadedQbFiles((prev) => ({ ...prev, [hash]: files }));
      } catch (err: unknown) {
        pushFeedback('err', getErrorMessage(err, 'Failed loading torrent files'));
      } finally {
        setLoadingFilesHash((prev) => ({ ...prev, [hash]: false }));
      }
    }
  };

  const runTorrentAction = async (
    item: TorrentDownloadItem,
    action: 'pause' | 'resume' | 'remove' | 'delete'
  ) => {
    const targetId = snapshot?.backend === 'qbittorrent' ? item.info_hash : item.id;
    setBusyAction((prev) => ({ ...prev, [item.info_hash]: action }));
    try {
      if (action === 'pause') await pauseTorrentDownload(targetId);
      else if (action === 'resume') await resumeTorrentDownload(targetId);
      else if (action === 'remove') await removeTorrentDownload(targetId, false);
      else if (action === 'delete') await removeTorrentDownload(targetId, true);
      setConfirmRemoveHash(null);
      await refreshData();
    } catch (err: unknown) {
      pushFeedback('err', getErrorMessage(err, `Action ${action} failed`));
    } finally {
      setBusyAction((prev) => {
        const copy = { ...prev };
        delete copy[item.info_hash];
        return copy;
      });
    }
  };

  const handleOpenPath = async (path: string, revealOnly: boolean) => {
    try {
      await openDownloadedItem(path, revealOnly);
    } catch (err: unknown) {
      pushFeedback('err', getErrorMessage(err, 'File or folder is not available on disk yet.'));
    }
  };

  const handleCopyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedHash(key);
    window.setTimeout(() => setCopiedHash(null), 2000);
  };

  const getStateMeta = (item: TorrentDownloadItem) => {
    if (item.state === 'error' || item.error) {
      return { label: 'Error', cls: 'badge-error' };
    }
    if (item.finished) {
      return {
        label: item.seeding ? 'Downloaded · Seeding' : 'Downloaded',
        cls: 'badge-done',
      };
    }
    if (item.paused) {
      return { label: 'Paused', cls: 'badge-paused' };
    }
    if (item.state === 'initializing') {
      return { label: 'Fetching Metadata', cls: 'badge-init' };
    }
    return { label: 'Downloading', cls: 'badge-active' };
  };

  const renderEngineBadge = () => {
    if (inTauri) {
      return (
        <span className={`engine-pill ${snapshot?.ready ? 'ready' : 'pending'}`}>
          {snapshot?.ready ? 'Built-in Rust Engine' : 'Starting Engine...'}
        </span>
      );
    }
    if (extStatus?.installed) {
      if (extStatus.activeBackend === 'desktop') {
        return <span className="engine-pill ready">Extension · Watcher Desktop</span>;
      }
      if (extStatus.activeBackend === 'qbittorrent') {
        return <span className="engine-pill ready">Extension · qBittorrent WebUI</span>;
      }
      return <span className="engine-pill pending">Extension · Setup Needed</span>;
    }
    return <span className="engine-pill web">Web History</span>;
  };

  if (!mounted || loading) {
    return <PageLoading label="Loading Download Manager" className="min-h-screen" />;
  }

  return (
    <div className="downloads-page animate-fade-in">
      {/* Header */}
      <header className="downloads-header">
        <div className="header-left">
          <div className="header-emblem">
            <HardDriveDownload size={24} />
          </div>
          <div>
            <div className="header-title-row">
              <h1>Downloads</h1>
              {renderEngineBadge()}
            </div>
            <p className="header-subtitle">
              {inTauri
                ? 'Manage currently downloading transfers and completed media stored directly on your device.'
                : bridgeConnected
                ? 'Live downloads synced from your browser Companion Extension.'
                : 'Connect the Chrome / Firefox Companion Extension to download directly from Watcher Web.'}
            </p>
          </div>
        </div>

        <div className="header-actions">
          {!inTauri && extStatus?.installed && (
            <button
              type="button"
              className="btn-secondary dm-btn"
              onClick={() => setShowExtConfig((v) => !v)}
            >
              <Settings size={15} />
              <span>Bridge Settings</span>
            </button>
          )}
          {bridgeConnected && (
            <>
              <button
                type="button"
                className="btn-secondary dm-btn"
                onClick={() => setShowAddForm((v) => !v)}
              >
                <Plus size={16} />
                <span>Add Magnet</span>
              </button>
              {canOpenLocalPaths && snapshot?.download_dir && (
                <button
                  type="button"
                  className="btn-secondary dm-btn"
                  onClick={() => handleOpenPath(snapshot.download_dir, false)}
                  title="Open download folder"
                >
                  <FolderOpen size={16} />
                  <span>Open Folder</span>
                </button>
              )}
              <button
                type="button"
                className="btn-secondary dm-icon-btn"
                onClick={() => refreshData()}
                title="Refresh"
                aria-label="Refresh downloads"
              >
                <RefreshCw size={16} />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Feedback Toast */}
      {feedback && (
        <div className={`feedback-banner ${feedback.type === 'err' ? 'err' : 'ok'}`}>
          {feedback.type === 'err' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Engine Init Error */}
      {bridgeConnected && snapshot?.init_error && (
        <div className="feedback-banner err">
          <AlertCircle size={16} />
          <span>Engine notice: {snapshot.init_error}</span>
        </div>
      )}

      {/* Web Extension Setup Form (when extension installed) */}
      {!inTauri && extStatus?.installed && showExtConfig && (
        <form className="add-magnet-card" onSubmit={handleSaveExtensionSettings}>
          <div className="add-card-head">
            <h3>Watcher Companion Extension Backend</h3>
            <button
              type="button"
              className="dm-icon-btn"
              onClick={() => setShowExtConfig(false)}
              aria-label="Close bridge setup"
            >
              <X size={16} />
            </button>
          </div>
          <p className="header-subtitle" style={{ marginTop: 0 }}>
            Use <strong>Watcher Desktop</strong> (built-in Rust downloader, zero qBittorrent) or connect your local/LAN <strong>qBittorrent WebUI</strong> (zero CORS/CSRF tweaks needed).
          </p>
          <div className="ext-grid">
            <label className="ext-field">
              <span>Preferred Mode</span>
              <select
                value={extMode}
                onChange={(e) => setExtMode(e.target.value as ExtensionBackendMode)}
                className="dm-input"
              >
                <option value="auto">Auto (Watcher Desktop first, then qBittorrent)</option>
                <option value="desktop">Watcher Desktop (127.0.0.1:47392)</option>
                <option value="qbittorrent">qBittorrent WebUI</option>
              </select>
            </label>
            <label className="ext-field">
              <span>qBittorrent WebUI URL</span>
              <input
                type="text"
                value={qbUrlInput}
                onChange={(e) => setQbUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:8080"
                className="dm-input"
              />
            </label>
            <label className="ext-field">
              <span>qBittorrent Username</span>
              <input
                type="text"
                value={qbUserInput}
                onChange={(e) => setQbUserInput(e.target.value)}
                placeholder="admin"
                className="dm-input"
              />
            </label>
            <label className="ext-field">
              <span>qBittorrent Password</span>
              <input
                type="password"
                value={qbPassInput}
                onChange={(e) => setQbPassInput(e.target.value)}
                placeholder={extStatus.hasQbPassword ? 'Saved (leave blank to keep)' : 'password'}
                className="dm-input"
              />
            </label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="submit" className="btn-primary dm-btn" disabled={savingExtCfg}>
              <Check size={15} />
              <span>{savingExtCfg ? 'Testing...' : 'Save & Connect'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Active Manager Metrics + Folder Strip */}
      {bridgeConnected && (
        <>
          <section className="stats-grid">
            <div className="stat-card">
              <span className="stat-label">Downloading</span>
              <span className="stat-value accent">{counts.downloading}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Downloaded</span>
              <span className="stat-value green">{counts.downloaded}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Download Speed</span>
              <span className="stat-value">
                <ArrowDown size={15} className="inline-icon accent" />
                {formatSpeed(snapshot?.total_download_speed_bps ?? 0)}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Upload Speed</span>
              <span className="stat-value">
                <ArrowUp size={15} className="inline-icon muted" />
                {formatSpeed(snapshot?.total_upload_speed_bps ?? 0)}
              </span>
            </div>
          </section>

          <section className="folder-bar">
            <div className="folder-info">
              <Folder size={16} className="folder-icon" />
              <span className="folder-label">Save Folder:</span>
              {editingFolder ? (
                <div className="folder-edit-row">
                  <input
                    type="text"
                    value={folderInput}
                    onChange={(e) => setFolderInput(e.target.value)}
                    placeholder="Enter folder path..."
                    className="dm-input folder-input"
                  />
                  <button
                    type="button"
                    className="btn-primary dm-btn"
                    onClick={handleSaveFolder}
                    disabled={savingFolder}
                  >
                    <Check size={14} />
                    <span>{savingFolder ? 'Saving...' : 'Save'}</span>
                  </button>
                  {defaultDownloadDir && (
                    <button
                      type="button"
                      className="btn-secondary dm-btn"
                      onClick={() => setFolderInput(defaultDownloadDir)}
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary dm-icon-btn"
                    onClick={() => {
                      setFolderInput(snapshot?.download_dir || '');
                      setEditingFolder(false);
                    }}
                    aria-label="Cancel folder edit"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <code className="folder-path">
                    {snapshot?.download_dir || 'Default Downloads/Watcher'}
                  </code>
                  <button
                    type="button"
                    className="folder-change-btn"
                    onClick={() => {
                      setFolderInput(snapshot?.download_dir || defaultDownloadDir || '');
                      setEditingFolder(true);
                    }}
                  >
                    Change
                  </button>
                </>
              )}
            </div>
          </section>
        </>
      )}

      {/* Web Extension Install Card (only when extension NOT installed on Web) */}
      {!inTauri && !extStatus?.installed && (
        <section className="web-banner">
          <div className="web-banner-copy">
            <h3>Enable In-Browser Downloads (Chrome &amp; Firefox Extension)</h3>
            <p>
              Install <strong>Watcher Companion</strong> to bridge Chrome or Firefox directly to{' '}
              <strong>Watcher Desktop</strong> (no qBittorrent required) or your{' '}
              <strong>qBittorrent WebUI</strong> (zero CORS/Mixed-Content setup).
            </p>
            <div className="ext-install-steps">
              <span>1. Download &amp; unzip the extension</span>
              <span>
                2. Chrome/Edge: <code>chrome://extensions</code> → Developer mode → Load unpacked
              </span>
              <span>
                3. Firefox (121+): <code>about:debugging</code> → Load Temporary Add-on (
                <code>manifest.json</code>)
              </span>
            </div>
          </div>
          <div className="web-banner-actions">
            <a
              href="/watcher-companion-extension.zip"
              download="watcher-companion-extension.zip"
              className="btn-primary dm-btn"
            >
              <FileDown size={16} />
              <span>Chrome / Firefox Extension (.zip)</span>
            </a>
            <Link href="/download" className="btn-secondary dm-btn">
              <Download size={16} />
              <span>Get Watcher Desktop</span>
            </Link>
          </div>
        </section>
      )}

      {/* Add Magnet / URL Drawer */}
      {showAddForm && (
        <form className="add-magnet-card" onSubmit={handleAddMagnet}>
          <div className="add-card-head">
            <h3>Start New Torrent Download</h3>
            <button
              type="button"
              className="dm-icon-btn"
              onClick={() => setShowAddForm(false)}
              aria-label="Close add magnet form"
            >
              <X size={16} />
            </button>
          </div>
          <div className="add-form-fields">
            <input
              type="text"
              required
              value={magnetInput}
              onChange={(e) => setMagnetInput(e.target.value)}
              placeholder="Paste magnet:?xt=urn:btih:... or .torrent URL"
              className="dm-input"
            />
            <input
              type="text"
              value={customTitleInput}
              onChange={(e) => setCustomTitleInput(e.target.value)}
              placeholder="Optional display title (e.g. Interstellar 2014 4K)"
              className="dm-input add-title-input"
            />
            <button type="submit" className="btn-primary dm-btn" disabled={isAdding}>
              <Download size={15} />
              <span>{isAdding ? 'Starting...' : 'Download'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Tabs + Filter */}
      <div className="toolbar-row">
        {bridgeConnected ? (
          <div className="tabs-group" role="tablist">
            {(
              [
                { key: 'all', label: 'All', count: counts.all },
                { key: 'downloading', label: 'Downloading', count: counts.downloading },
                { key: 'downloaded', label: 'Downloaded', count: counts.downloaded },
              ] as { key: FilterTab; label: string; count: number }[]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                className={`tab-btn ${activeTab === tab.key ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <span>{tab.label}</span>
                <span className="tab-count">{tab.count}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="tabs-group">
            <span className="tab-btn active">
              <span>Recent Web Torrents</span>
              <span className="tab-count">{webHistory.length}</span>
            </span>
            {webHistory.length > 0 && (
              <button
                type="button"
                className="btn-secondary dm-btn"
                onClick={() => {
                  clearWebTorrentHistory();
                  setWebHistory([]);
                }}
              >
                <Trash2 size={14} />
                <span>Clear History</span>
              </button>
            )}
          </div>
        )}

        <div className="search-box">
          <Search size={15} className="search-icon" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter downloads..."
            className="search-input"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="clear-search-btn"
              aria-label="Clear filter"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Download List */}
      {bridgeConnected ? (
        filteredTorrents.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <HardDriveDownload size={36} />
            </div>
            <h3>
              {torrents.length === 0
                ? 'No downloads yet'
                : activeTab === 'downloading'
                ? 'No active downloads'
                : activeTab === 'downloaded'
                ? 'No completed downloads yet'
                : 'No matching downloads'}
            </h3>
            <p>
              {torrents.length === 0
                ? 'Open any movie or TV show and click Torrents -> Download, or paste a magnet link above.'
                : 'Try switching tabs or clearing your filter query.'}
            </p>
            {torrents.length === 0 && (
              <div className="empty-actions">
                <button
                  type="button"
                  className="btn-primary dm-btn"
                  onClick={() => setShowAddForm(true)}
                >
                  <Plus size={16} />
                  <span>Add Magnet Link</span>
                </button>
                <Link href="/search" className="btn-secondary dm-btn">
                  <Search size={16} />
                  <span>Browse Movies</span>
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div className="download-list">
            {filteredTorrents.map((item) => {
              const stateMeta = getStateMeta(item);
              const isExpanded = Boolean(expandedFiles[item.info_hash]);
              const displayFiles =
                item.files.length > 0 ? item.files : loadedQbFiles[item.info_hash] || [];
              const isLoadingFiles = Boolean(loadingFilesHash[item.info_hash]);
              const isConfirming = confirmRemoveHash === item.info_hash;
              const currentBusy = busyAction[item.info_hash];
              const pctText = item.progress_percent.toFixed(1);
              const detailHref =
                item.meta?.tmdb_id && item.meta?.media_type
                  ? `/detail?id=${item.meta.tmdb_id}&type=${item.meta.media_type}`
                  : null;

              return (
                <article
                  key={item.info_hash}
                  className={`download-card ${item.finished ? 'is-completed' : ''}`}
                >
                  <div className="card-main">
                    {/* Poster or Emblem */}
                    {item.meta?.poster_path ? (
                      detailHref ? (
                        <Link href={detailHref} className="poster-thumb-link">
                          <img
                            src={getImageUrl(item.meta.poster_path, 'w185')}
                            alt={item.meta.title || item.name}
                            className="poster-thumb"
                          />
                        </Link>
                      ) : (
                        <img
                          src={getImageUrl(item.meta.poster_path, 'w185')}
                          alt={item.meta.title || item.name}
                          className="poster-thumb"
                        />
                      )
                    ) : (
                      <div className="poster-placeholder">
                        <Film size={24} />
                      </div>
                    )}

                    {/* Core Content */}
                    <div className="card-body">
                      <div className="card-top-row">
                        <div className="card-title-wrap">
                          {detailHref ? (
                            <Link href={detailHref} className="card-title-link">
                              <h3>{item.meta?.title || item.name}</h3>
                            </Link>
                          ) : (
                            <h3>{item.name}</h3>
                          )}
                          {item.meta?.title && item.meta.title !== item.name && (
                            <p className="torrent-subname" title={item.name}>
                              {item.name}
                            </p>
                          )}
                        </div>

                        <div className="card-badges">
                          {item.meta?.quality && (
                            <span className="meta-badge quality">{item.meta.quality}</span>
                          )}
                          {item.meta?.source && (
                            <span className="meta-badge">{item.meta.source}</span>
                          )}
                          <span className={`state-badge ${stateMeta.cls}`}>
                            {stateMeta.label}
                          </span>
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="progress-track">
                        <div
                          className={`progress-fill ${
                            item.finished ? 'done' : item.paused ? 'paused' : item.error ? 'err' : ''
                          }`}
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(item.finished ? 100 : 0, item.progress_percent)
                            )}%`,
                          }}
                        />
                      </div>

                      {/* Metrics Row */}
                      <div className="card-metrics">
                        <span className="metric-strong">
                          {item.total_bytes > 0
                            ? `${formatBytes(item.progress_bytes)} / ${formatBytes(item.total_bytes)} (${pctText}%)`
                            : item.finished
                            ? 'Completed'
                            : 'Waiting for metadata...'}
                        </span>

                        {!item.finished && !item.paused && (
                          <>
                            <span className="metric-chip down">
                              <ArrowDown size={13} />
                              {formatSpeed(item.download_speed_bps)}
                            </span>
                            {item.eta && (
                              <span className="metric-chip">
                                <Clock size={13} />
                                ETA {item.eta}
                              </span>
                            )}
                          </>
                        )}

                        {item.upload_speed_bps > 0 && (
                          <span className="metric-chip">
                            <ArrowUp size={13} />
                            {formatSpeed(item.upload_speed_bps)}
                          </span>
                        )}

                        <span className="metric-chip">
                          {item.peers_live} peers ({item.seeders_live} seeds)
                        </span>
                      </div>

                      {item.error && <p className="error-line">{item.error}</p>}

                      {/* Action Controls */}
                      <div className="card-actions-row">
                        <div className="primary-actions">
                          {canOpenLocalPaths && item.primary_video_path && item.finished && (
                            <button
                              type="button"
                              className="btn-primary dm-btn"
                              onClick={() => handleOpenPath(item.primary_video_path!, false)}
                            >
                              <Play size={14} />
                              <span>Play Video</span>
                            </button>
                          )}

                          {canOpenLocalPaths && (
                            <button
                              type="button"
                              className="btn-secondary dm-btn"
                              onClick={() =>
                                handleOpenPath(item.primary_video_path || item.output_folder, true)
                              }
                              title="Reveal in folder"
                            >
                              <FolderOpen size={14} />
                              <span>Folder</span>
                            </button>
                          )}

                          {item.paused ? (
                            <button
                              type="button"
                              className="btn-secondary dm-btn"
                              disabled={Boolean(currentBusy)}
                              onClick={() => runTorrentAction(item, 'resume')}
                            >
                              <Play size={14} />
                              <span>{item.finished ? 'Seed' : 'Resume'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn-secondary dm-btn"
                              disabled={Boolean(currentBusy)}
                              onClick={() => runTorrentAction(item, 'pause')}
                            >
                              <Pause size={14} />
                              <span>Pause</span>
                            </button>
                          )}

                          {(item.files.length > 0 || snapshot?.backend === 'qbittorrent') && (
                            <button
                              type="button"
                              className="btn-secondary dm-btn"
                              onClick={() => handleToggleFiles(item)}
                            >
                              {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              <span>
                                Files{item.files.length > 0 ? ` (${item.files.length})` : ''}
                              </span>
                            </button>
                          )}
                        </div>

                        {/* Safe Remove / Delete */}
                        {isConfirming ? (
                          <div className="confirm-delete-row">
                            <button
                              type="button"
                              className="btn-secondary dm-btn"
                              disabled={Boolean(currentBusy)}
                              onClick={() => runTorrentAction(item, 'remove')}
                            >
                              Keep Files
                            </button>
                            <button
                              type="button"
                              className="btn-danger dm-btn"
                              disabled={Boolean(currentBusy)}
                              onClick={() => runTorrentAction(item, 'delete')}
                            >
                              <Trash2 size={14} />
                              <span>Delete Files</span>
                            </button>
                            <button
                              type="button"
                              className="btn-secondary dm-icon-btn"
                              onClick={() => setConfirmRemoveHash(null)}
                              aria-label="Cancel removal"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn-secondary dm-icon-btn danger-hover"
                            onClick={() => setConfirmRemoveHash(item.info_hash)}
                            title="Remove torrent"
                            aria-label="Remove torrent"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Expanded File List */}
                  {isExpanded && (
                    <div className="files-drawer">
                      {isLoadingFiles ? (
                        <div className="file-meta">Loading files...</div>
                      ) : displayFiles.length === 0 ? (
                        <div className="file-meta">Metadata not available yet.</div>
                      ) : (
                        displayFiles.map((file) => {
                          const fileDone =
                            file.length > 0 && file.downloaded_bytes >= file.length;
                          return (
                            <div key={file.index} className="file-row">
                              <div className="file-info">
                                <span className="file-name" title={file.relative_path}>
                                  {file.relative_path}
                                </span>
                                <span className="file-meta">
                                  {formatBytes(file.downloaded_bytes)} / {formatBytes(file.length)} (
                                  {file.progress_percent.toFixed(0)}%)
                                </span>
                              </div>
                              {canOpenLocalPaths && (
                                <div className="file-actions">
                                  {fileDone && (
                                    <button
                                      type="button"
                                      className="btn-secondary dm-btn-xs"
                                      onClick={() => handleOpenPath(file.full_path, false)}
                                    >
                                      {file.is_video ? <Play size={12} /> : <ExternalLink size={12} />}
                                      <span>{file.is_video ? 'Play' : 'Open'}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn-secondary dm-btn-xs"
                                    onClick={() => handleOpenPath(file.full_path, true)}
                                    title="Show in folder"
                                  >
                                    <FolderOpen size={12} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : filteredWebHistory.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <HardDriveDownload size={36} />
          </div>
          <h3>No web torrent history yet</h3>
          <p>
            Install the Chrome / Firefox Companion Extension above for in-page downloads, or click{' '}
            <strong>.torrent</strong> / <strong>Magnet</strong> on any title.
          </p>
          <Link href="/search" className="btn-secondary dm-btn">
            <Search size={16} />
            <span>Explore Titles</span>
          </Link>
        </div>
      ) : (
        <div className="download-list">
          {filteredWebHistory.map((item) => (
            <article key={item.info_hash} className="download-card">
              <div className="card-main">
                {item.poster_path ? (
                  <img
                    src={getImageUrl(item.poster_path, 'w185')}
                    alt={item.title || item.name}
                    className="poster-thumb"
                  />
                ) : (
                  <div className="poster-placeholder">
                    <Film size={24} />
                  </div>
                )}

                <div className="card-body">
                  <div className="card-top-row">
                    <div className="card-title-wrap">
                      <h3>{item.title || item.name}</h3>
                      {item.title && item.title !== item.name && (
                        <p className="torrent-subname">{item.name}</p>
                      )}
                    </div>
                    <div className="card-badges">
                      {item.quality && <span className="meta-badge quality">{item.quality}</span>}
                      {item.size && <span className="meta-badge">{item.size}</span>}
                      {item.source && <span className="meta-badge">{item.source}</span>}
                    </div>
                  </div>

                  <div className="card-actions-row">
                    <div className="primary-actions">
                      <button
                        type="button"
                        className="btn-primary dm-btn"
                        onClick={async () => {
                          const res = await downloadTorrentFile(
                            item.magnet,
                            item.title || item.name
                          );
                          pushFeedback(
                            res.ok ? 'ok' : 'err',
                            res.ok ? 'Downloaded .torrent file.' : res.error || 'Mirror unavailable'
                          );
                        }}
                      >
                        <FileDown size={14} />
                        <span>.torrent File</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary dm-btn"
                        onClick={() => openExternalUrl(item.magnet)}
                      >
                        <Magnet size={14} />
                        <span>Open Magnet</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary dm-icon-btn"
                        onClick={() => handleCopyText(item.info_hash, item.magnet)}
                        title="Copy Magnet"
                      >
                        {copiedHash === item.info_hash ? (
                          <Check size={14} color="#30D158" />
                        ) : (
                          <Copy size={14} />
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      className="btn-secondary dm-icon-btn danger-hover"
                      onClick={() => {
                        removeWebTorrentHistoryItem(item.info_hash);
                        setWebHistory(getWebTorrentHistory());
                      }}
                      title="Remove from history"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <style jsx>{`
        .downloads-page {
          max-width: 1080px;
          margin: 0 auto;
          padding-bottom: 80px;
          display: flex;
          flex-direction: column;
          gap: 18px;
        }

        .downloads-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
        }

        .header-left {
          display: flex;
          align-items: center;
          gap: 14px;
        }

        .header-emblem {
          width: 48px;
          height: 48px;
          border-radius: 14px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: linear-gradient(145deg, rgba(229, 9, 20, 0.22), rgba(229, 9, 20, 0.08));
          border: 1px solid rgba(229, 9, 20, 0.35);
          color: var(--primary);
          flex-shrink: 0;
        }

        .header-title-row {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }

        .header-title-row h1 {
          font-size: 26px;
          font-weight: 800;
          letter-spacing: -0.4px;
          color: var(--foreground);
        }

        .header-subtitle {
          margin-top: 4px;
          font-size: 13.5px;
          color: var(--foreground-muted);
        }

        .engine-pill {
          font-size: 11px;
          font-weight: 700;
          padding: 3px 9px;
          border-radius: 999px;
          border: 1px solid var(--card-border);
        }

        .engine-pill.ready {
          background: rgba(48, 209, 88, 0.14);
          border-color: rgba(48, 209, 88, 0.35);
          color: #30d158;
        }

        .engine-pill.pending {
          background: rgba(255, 184, 0, 0.14);
          border-color: rgba(255, 184, 0, 0.35);
          color: #ffb800;
        }

        .engine-pill.web {
          background: rgba(56, 189, 248, 0.14);
          border-color: rgba(56, 189, 248, 0.35);
          color: #38bdf8;
        }

        .header-actions {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }

        .dm-btn {
          padding: 8px 14px;
          font-size: 13px;
          border-radius: 12px;
          gap: 7px;
        }

        .dm-btn-xs {
          padding: 5px 9px;
          font-size: 12px;
          border-radius: 8px;
          gap: 5px;
        }

        .dm-icon-btn {
          padding: 8px 10px;
          border-radius: 11px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }

        .btn-danger {
          background: rgba(239, 68, 68, 0.18);
          color: #f87171;
          border: 1px solid rgba(239, 68, 68, 0.4);
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
        }

        .btn-danger:hover {
          background: rgba(239, 68, 68, 0.28);
        }

        .danger-hover:hover {
          color: #f87171;
          border-color: rgba(239, 68, 68, 0.4);
        }

        .feedback-banner {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 14px;
          border-radius: 12px;
          font-size: 13px;
          font-weight: 500;
        }

        .feedback-banner span {
          flex: 1;
        }

        .feedback-banner button {
          background: none;
          border: none;
          color: inherit;
          cursor: pointer;
          opacity: 0.8;
        }

        .feedback-banner.ok {
          background: rgba(48, 209, 88, 0.14);
          border: 1px solid rgba(48, 209, 88, 0.32);
          color: #4ade80;
        }

        .feedback-banner.err {
          background: rgba(239, 68, 68, 0.14);
          border: 1px solid rgba(239, 68, 68, 0.35);
          color: #f87171;
        }

        .ext-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }

        @media (max-width: 640px) {
          .ext-grid {
            grid-template-columns: 1fr;
          }
        }

        .ext-field {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .ext-field span {
          font-size: 12px;
          font-weight: 600;
          color: var(--foreground-muted);
        }

        .stats-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
        }

        @media (max-width: 768px) {
          .stats-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        .stat-card {
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          border-radius: 14px;
          padding: 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          backdrop-filter: blur(16px);
        }

        .stat-label {
          font-size: 11.5px;
          font-weight: 700;
          letter-spacing: 0.4px;
          text-transform: uppercase;
          color: var(--foreground-muted);
        }

        .stat-value {
          font-size: 20px;
          font-weight: 800;
          color: var(--foreground);
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }

        .stat-value.accent,
        .inline-icon.accent {
          color: var(--primary);
        }

        .stat-value.green {
          color: #30d158;
        }

        .inline-icon.muted {
          color: var(--foreground-muted);
        }

        .folder-bar {
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          border-radius: 14px;
          padding: 12px 16px;
        }

        .folder-info {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }

        .folder-icon {
          color: var(--primary);
          flex-shrink: 0;
        }

        .folder-label {
          font-size: 13px;
          font-weight: 700;
          color: var(--foreground);
        }

        .folder-path {
          font-size: 12.5px;
          padding: 4px 8px;
          border-radius: 8px;
          background: var(--input-bg);
          border: 1px solid var(--input-border);
          color: var(--foreground-muted);
          word-break: break-all;
        }

        .folder-change-btn {
          background: transparent;
          border: 1px solid var(--input-border);
          color: var(--foreground);
          border-radius: 8px;
          padding: 4px 10px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          margin-left: auto;
        }

        .folder-edit-row {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: 1;
          flex-wrap: wrap;
        }

        .dm-input {
          background: var(--input-bg);
          border: 1px solid var(--input-border);
          border-radius: 11px;
          padding: 9px 12px;
          color: var(--foreground);
          font-size: 13px;
          outline: none;
          min-width: 180px;
          flex: 1;
        }

        .dm-input:focus {
          border-color: var(--primary);
          background: var(--input-focus-bg);
        }

        .web-banner {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          padding: 18px 20px;
          border-radius: 16px;
          background: linear-gradient(135deg, rgba(229, 9, 20, 0.14), rgba(20, 20, 28, 0.8));
          border: 1px solid rgba(229, 9, 20, 0.3);
        }

        .web-banner-copy {
          flex: 1;
          min-width: 260px;
        }

        .web-banner-copy h3 {
          font-size: 16px;
          font-weight: 700;
          color: var(--foreground);
        }

        .web-banner-copy p {
          margin-top: 4px;
          font-size: 13px;
          color: var(--foreground-muted);
          line-height: 1.5;
        }

        .ext-install-steps {
          margin-top: 10px;
          display: flex;
          flex-direction: column;
          gap: 4px;
          font-size: 12px;
          color: var(--foreground-muted);
        }

        .ext-install-steps code {
          padding: 1px 6px;
          border-radius: 5px;
          background: rgba(255, 255, 255, 0.08);
          color: var(--foreground);
        }

        .web-banner-actions {
          display: flex;
          flex-direction: column;
          gap: 8px;
          flex-shrink: 0;
        }

        .add-magnet-card {
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          border-radius: 16px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .add-card-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        .add-card-head h3 {
          font-size: 15px;
          font-weight: 700;
        }

        .add-form-fields {
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
        }

        .add-title-input {
          max-width: 280px;
        }

        .toolbar-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }

        .tabs-group {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }

        .tab-btn {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 8px 14px;
          border-radius: 12px;
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          color: var(--foreground-muted);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .tab-btn:hover {
          color: var(--foreground);
        }

        .tab-btn.active {
          color: #fff;
          background: linear-gradient(135deg, rgba(229, 9, 20, 0.22), rgba(229, 9, 20, 0.1));
          border-color: rgba(229, 9, 20, 0.45);
        }

        .tab-count {
          font-size: 11px;
          font-weight: 700;
          padding: 1px 7px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.1);
        }

        .search-box {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 0 12px;
          height: 38px;
          border-radius: 12px;
          background: var(--input-bg);
          border: 1px solid var(--input-border);
          min-width: 240px;
        }

        .search-icon {
          color: var(--foreground-muted);
        }

        .search-input {
          background: transparent;
          border: none;
          outline: none;
          color: var(--foreground);
          font-size: 13px;
          width: 100%;
        }

        .clear-search-btn {
          background: none;
          border: none;
          color: var(--foreground-muted);
          cursor: pointer;
        }

        .empty-state {
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          border-radius: 18px;
          padding: 56px 24px;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
        }

        .empty-icon {
          width: 68px;
          height: 68px;
          border-radius: 20px;
          background: var(--input-bg);
          border: 1px solid var(--input-border);
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--primary);
          margin-bottom: 4px;
        }

        .empty-state h3 {
          font-size: 18px;
          font-weight: 700;
        }

        .empty-state p {
          max-width: 460px;
          font-size: 13.5px;
          color: var(--foreground-muted);
          line-height: 1.5;
        }

        .empty-actions {
          display: flex;
          gap: 10px;
          margin-top: 8px;
        }

        .download-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .download-card {
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          border-radius: 16px;
          padding: 16px;
          backdrop-filter: blur(18px);
          transition: border-color 0.2s ease;
        }

        .download-card.is-completed {
          border-color: rgba(48, 209, 88, 0.28);
        }

        .card-main {
          display: flex;
          gap: 16px;
          align-items: flex-start;
        }

        .poster-thumb-link {
          flex-shrink: 0;
        }

        .poster-thumb {
          width: 68px;
          height: 100px;
          border-radius: 10px;
          object-fit: cover;
          display: block;
          border: 1px solid var(--card-border);
          flex-shrink: 0;
        }

        .poster-placeholder {
          width: 68px;
          height: 100px;
          border-radius: 10px;
          background: var(--input-bg);
          border: 1px solid var(--input-border);
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--foreground-muted);
          flex-shrink: 0;
        }

        .card-body {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .card-top-row {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }

        .card-title-wrap {
          min-width: 0;
          flex: 1;
        }

        .card-title-link {
          text-decoration: none;
          color: inherit;
        }

        .card-title-wrap h3 {
          font-size: 16px;
          font-weight: 700;
          color: var(--foreground);
          word-break: break-word;
        }

        .card-title-link:hover h3 {
          color: var(--primary);
        }

        .torrent-subname {
          font-size: 12px;
          color: var(--foreground-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-top: 2px;
        }

        .card-badges {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }

        .meta-badge,
        .state-badge {
          font-size: 11px;
          font-weight: 700;
          padding: 3px 8px;
          border-radius: 8px;
          border: 1px solid var(--card-border);
          background: var(--badge-bg);
          color: var(--foreground-muted);
        }

        .meta-badge.quality {
          color: var(--foreground);
          background: rgba(255, 255, 255, 0.08);
        }

        .state-badge.badge-active {
          background: rgba(229, 9, 20, 0.16);
          border-color: rgba(229, 9, 20, 0.35);
          color: #ff5b69;
        }

        .state-badge.badge-done {
          background: rgba(48, 209, 88, 0.16);
          border-color: rgba(48, 209, 88, 0.35);
          color: #30d158;
        }

        .state-badge.badge-paused {
          background: rgba(255, 184, 0, 0.14);
          border-color: rgba(255, 184, 0, 0.32);
          color: #fbbf24;
        }

        .state-badge.badge-init {
          background: rgba(56, 189, 248, 0.14);
          border-color: rgba(56, 189, 248, 0.32);
          color: #38bdf8;
        }

        .state-badge.badge-error {
          background: rgba(239, 68, 68, 0.16);
          border-color: rgba(239, 68, 68, 0.35);
          color: #f87171;
        }

        .progress-track {
          height: 7px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.08);
          overflow: hidden;
        }

        .progress-fill {
          height: 100%;
          border-radius: 999px;
          background: var(--primary-gradient);
          transition: width 0.35s ease;
        }

        .progress-fill.done {
          background: linear-gradient(90deg, #22c55e, #30d158);
        }

        .progress-fill.paused {
          background: #f59e0b;
        }

        .progress-fill.err {
          background: #ef4444;
        }

        .card-metrics {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          font-size: 12.5px;
          color: var(--foreground-muted);
        }

        .metric-strong {
          color: var(--foreground);
          font-weight: 600;
        }

        .metric-chip {
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }

        .metric-chip.down {
          color: #ff6b78;
          font-weight: 600;
        }

        .error-line {
          font-size: 12px;
          color: #f87171;
        }

        .card-actions-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
        }

        .primary-actions,
        .confirm-delete-row {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }

        .files-drawer {
          margin-top: 14px;
          padding-top: 12px;
          border-top: 1px solid var(--card-border);
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .file-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 8px 10px;
          border-radius: 10px;
          background: var(--input-bg);
        }

        .file-info {
          min-width: 0;
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .file-name {
          font-size: 12.5px;
          font-weight: 600;
          color: var(--foreground);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .file-meta {
          font-size: 11.5px;
          color: var(--foreground-muted);
        }

        .file-actions {
          display: flex;
          align-items: center;
          gap: 6px;
        }
      `}</style>
    </div>
  );
}
