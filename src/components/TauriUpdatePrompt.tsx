"use client";

import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, X } from 'lucide-react';
import {
  checkForUpdate,
  downloadAndInstallUpdate,
  isTauriApp,
  UpdateInfo,
} from '@/utils/tauriUpdater';

const DISMISSED_KEY = 'watcher_dismissed_tauri_update_v';

export default function TauriUpdatePrompt() {
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installedPendingRestart, setInstalledPendingRestart] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriApp()) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const result = await checkForUpdate();
      if (cancelled || !result.success || !result.info?.available || !result.info.version) {
        return;
      }

      try {
        if (window.sessionStorage.getItem(DISMISSED_KEY) === result.info.version) {
          return;
        }
      } catch {
        // sessionStorage unavailable
      }

      setUpdateInfo(result.info);
    }, 3500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  if (!updateInfo?.available || !updateInfo.version) {
    return null;
  }

  const handleDismiss = () => {
    try {
      window.sessionStorage.setItem(DISMISSED_KEY, updateInfo.version || '');
    } catch {
      // Ignore storage failures
    }
    setUpdateInfo(null);
  };

  const handleInstall = async () => {
    setInstalling(true);
    setProgress(0);
    setError(null);
    const result = await downloadAndInstallUpdate((downloaded, total) => {
      if (total && total > 0) {
        setProgress(Math.min(100, Math.round((downloaded / total) * 100)));
      }
    });
    setInstalling(false);
    if (!result.success) {
      setError(result.error || 'Failed to install update.');
      return;
    }
    setInstalledPendingRestart(true);
  };

  return (
    <aside className="tauri-update-toast" role="dialog" aria-label="App Update Available">
      <div className="tauri-update-header">
        <div className="tauri-update-badge">
          <RotateCcw size={14} />
          <span>Update Ready</span>
        </div>
        {!installing && (
          <button
            type="button"
            className="tauri-update-close"
            onClick={handleDismiss}
            aria-label="Dismiss update notification"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="tauri-update-title">
        Watcher v{updateInfo.version}
      </div>
      <p className="tauri-update-desc">
        {installedPendingRestart
          ? 'Update downloaded and installed. Restart Watcher to finish applying the new version.'
          : 'A signed desktop release is ready to download and install.'}
      </p>

      {installing && (
        <div className="tauri-update-progress-wrap">
          <div className="tauri-update-progress-track">
            <div className="tauri-update-progress-fill" style={{ width: `${progress}%` }} />
          </div>
          <span className="tauri-update-progress-label">Downloading installer... {progress}%</span>
        </div>
      )}

      {error && <p className="tauri-update-error">{error}</p>}

      {!installedPendingRestart && (
        <div className="tauri-update-actions">
          <button
            type="button"
            className="tauri-update-btn secondary"
            onClick={handleDismiss}
            disabled={installing}
          >
            Later
          </button>
          <button
            type="button"
            className="tauri-update-btn primary"
            onClick={handleInstall}
            disabled={installing}
          >
            <Download size={14} />
            <span>{installing ? 'Installing...' : 'Update Now'}</span>
          </button>
        </div>
      )}

      <style jsx>{`
        .tauri-update-toast {
          position: fixed;
          right: 20px;
          bottom: 20px;
          z-index: 9500;
          width: min(360px, calc(100vw - 32px));
          padding: 16px;
          border-radius: 16px;
          background: rgba(20, 20, 25, 0.94);
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
          backdrop-filter: blur(18px);
          color: #ffffff;
        }
        .tauri-update-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 8px;
        }
        .tauri-update-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 3px 9px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 700;
          color: #34c759;
          background: rgba(52, 199, 89, 0.14);
          border: 1px solid rgba(52, 199, 89, 0.28);
        }
        .tauri-update-close {
          background: transparent;
          border: none;
          color: rgba(255, 255, 255, 0.65);
          cursor: pointer;
          padding: 4px;
          border-radius: 8px;
          display: inline-flex;
        }
        .tauri-update-close:hover {
          color: #ffffff;
          background: rgba(255, 255, 255, 0.08);
        }
        .tauri-update-title {
          font-size: 15px;
          font-weight: 700;
          margin-bottom: 4px;
        }
        .tauri-update-desc {
          margin: 0 0 12px;
          font-size: 12.5px;
          line-height: 1.45;
          color: rgba(255, 255, 255, 0.72);
        }
        .tauri-update-progress-wrap {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin-bottom: 12px;
        }
        .tauri-update-progress-track {
          height: 6px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.14);
          overflow: hidden;
        }
        .tauri-update-progress-fill {
          height: 100%;
          background: linear-gradient(90deg, #34c759, #30d158);
          transition: width 0.2s ease;
        }
        .tauri-update-progress-label {
          font-size: 11.5px;
          color: #34c759;
          font-weight: 600;
        }
        .tauri-update-error {
          margin: 0 0 10px;
          font-size: 12px;
          color: #ff6b6b;
        }
        .tauri-update-actions {
          display: flex;
          justify-content: flex-end;
          gap: 8px;
        }
        .tauri-update-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 8px 13px;
          border-radius: 10px;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
          border: 1px solid transparent;
        }
        .tauri-update-btn:disabled {
          opacity: 0.6;
          cursor: default;
        }
        .tauri-update-btn.secondary {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(255, 255, 255, 0.12);
          color: rgba(255, 255, 255, 0.85);
        }
        .tauri-update-btn.primary {
          background: #e50914;
          color: #ffffff;
        }
      `}</style>
    </aside>
  );
}
