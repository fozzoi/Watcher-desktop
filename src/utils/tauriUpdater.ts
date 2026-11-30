// src/utils/tauriUpdater.ts
// Safe wrapper around @tauri-apps/plugin-updater.
// Only runs when the app is inside the Tauri shell — gracefully no-ops on web.

export interface UpdateInfo {
  available: boolean;
  currentVersion?: string;
  version?: string;
  date?: string;
  body?: string;
}

export interface UpdateResult {
  success: boolean;
  info?: UpdateInfo;
  error?: string;
}

/**
 * Returns true when running inside the Tauri desktop shell.
 */
export function isTauriApp(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Return the bundled Tauri application version (e.g. "3.0.44") or null outside desktop.
 */
export async function getDesktopAppVersion(): Promise<string | null> {
  if (!isTauriApp()) return null;
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return await getVersion();
  } catch {
    return null;
  }
}

/**
 * Check GitHub Releases for a newer version of the app.
 * Returns null outside the Tauri shell (web/vercel).
 */
export async function checkForUpdate(): Promise<UpdateResult> {
  if (!isTauriApp()) {
    return { success: false, error: 'Not running in Tauri' };
  }

  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();

    if (!update) {
      return { success: true, info: { available: false } };
    }

    return {
      success: true,
      info: {
        available: true,
        currentVersion: update.currentVersion,
        version: update.version,
        date: update.date ?? undefined,
        body: update.body ?? undefined,
      },
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err || 'Update check failed');
    console.error('[TauriUpdater] Check failed:', msg);
    return { success: false, error: msg || 'Update check failed' };
  }
}

/**
 * Download and install the latest update.
 * On Windows, launches the signed installer in passive mode and exits automatically.
 * On macOS/Linux, writes the updated binary and expects an app restart.
 */
export async function downloadAndInstallUpdate(
  onProgress?: (downloaded: number, total: number | null) => void
): Promise<{ success: boolean; error?: string }> {
  if (!isTauriApp()) {
    return { success: false, error: 'Not running in Tauri' };
  }

  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();

    if (!update) {
      return { success: false, error: 'No update available' };
    }

    let downloaded = 0;
    let total: number | null = null;

    await update.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        total = event.data.contentLength ?? null;
      } else if (event.event === 'Progress') {
        downloaded += event.data.chunkLength;
        onProgress?.(downloaded, total);
      } else if (event.event === 'Finished') {
        onProgress?.(total ?? downloaded, total ?? (downloaded || 1));
      }
    });

    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err || 'Update installation failed');
    console.error('[TauriUpdater] Install failed:', msg);
    return { success: false, error: msg || 'Update installation failed' };
  }
}
