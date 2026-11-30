use std::collections::HashMap;
use std::net::Ipv4Addr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use librqbit::api::{ApiTorrentListOpts, TorrentDetailsResponse, TorrentIdOrHash};
use librqbit::dht::DhtPersistenceConfig;
use librqbit::{
  AddTorrent, AddTorrentOptions, Api, DhtSessionConfig, ListenerMode, ListenerOptions, Session,
  SessionOptions, SessionPersistenceConfig, TorrentStatsState,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::sync::{Mutex, RwLock};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct WatcherTorrentMeta {
  pub tmdb_id: Option<i64>,
  pub media_type: Option<String>,
  pub title: Option<String>,
  pub poster_path: Option<String>,
  pub source: Option<String>,
  pub quality: Option<String>,
  pub size_label: Option<String>,
  pub added_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TorrentConfig {
  pub download_dir: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TorrentSettings {
  pub download_dir: String,
  pub default_download_dir: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TorrentFileItem {
  pub index: usize,
  pub name: String,
  pub relative_path: String,
  pub full_path: String,
  pub length: u64,
  pub downloaded_bytes: u64,
  pub progress_percent: f64,
  pub included: bool,
  pub is_video: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TorrentDownloadItem {
  pub id: usize,
  pub info_hash: String,
  pub name: String,
  pub state: String,
  pub seeding: bool,
  pub paused: bool,
  pub finished: bool,
  pub progress_bytes: u64,
  pub total_bytes: u64,
  pub uploaded_bytes: u64,
  pub progress_percent: f64,
  pub download_speed_bps: u64,
  pub upload_speed_bps: u64,
  pub eta: Option<String>,
  pub peers_live: u32,
  pub peers_connecting: u32,
  pub seeders_live: u32,
  pub error: Option<String>,
  pub output_folder: String,
  pub files: Vec<TorrentFileItem>,
  pub primary_video_path: Option<String>,
  pub meta: Option<WatcherTorrentMeta>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TorrentManagerSnapshot {
  pub download_dir: String,
  pub torrents: Vec<TorrentDownloadItem>,
  pub total_download_speed_bps: u64,
  pub total_upload_speed_bps: u64,
  pub active_count: usize,
  pub completed_count: usize,
  pub ready: bool,
  pub init_error: Option<String>,
}

#[derive(Clone)]
pub struct TorrentManager {
  inner: Arc<TorrentManagerInner>,
}

struct TorrentManagerInner {
  app: AppHandle,
  api_lock: Mutex<Option<Api>>,
  meta_lock: RwLock<HashMap<String, WatcherTorrentMeta>>,
  download_dir_lock: RwLock<String>,
  init_error_lock: RwLock<Option<String>>,
}

fn now_ms() -> u64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}

fn is_video_file(name: &str) -> bool {
  let lower = name.to_ascii_lowercase();
  [
    ".mp4", ".mkv", ".avi", ".mov", ".webm", ".m4v", ".ts", ".wmv", ".flv",
  ]
  .iter()
  .any(|ext| lower.ends_with(ext))
}

fn resolve_app_data_dir(app: &AppHandle) -> PathBuf {
  app
    .path()
    .app_data_dir()
    .unwrap_or_else(|_| std::env::temp_dir().join("watcher-torrent"))
}

fn resolve_default_download_dir(app: &AppHandle) -> PathBuf {
  if let Ok(downloads) = app.path().download_dir() {
    return downloads.join("Watcher");
  }
  resolve_app_data_dir(app).join("downloads")
}

fn read_saved_config(app: &AppHandle) -> TorrentConfig {
  let config_path = resolve_app_data_dir(app).join("torrent_config.json");
  if let Ok(raw) = std::fs::read_to_string(&config_path) {
    if let Ok(cfg) = serde_json::from_str::<TorrentConfig>(&raw) {
      let trimmed = cfg.download_dir.trim();
      if !trimmed.is_empty() {
        return TorrentConfig {
          download_dir: trimmed.to_string(),
        };
      }
    }
  }
  TorrentConfig {
    download_dir: resolve_default_download_dir(app)
      .to_string_lossy()
      .into_owned(),
  }
}

fn write_saved_config(app: &AppHandle, config: &TorrentConfig) -> Result<(), String> {
  let app_data = resolve_app_data_dir(app);
  std::fs::create_dir_all(&app_data)
    .map_err(|e| format!("Failed creating app data directory: {e}"))?;
  let config_path = app_data.join("torrent_config.json");
  let payload = serde_json::to_string_pretty(config)
    .map_err(|e| format!("Failed serializing torrent config: {e}"))?;
  std::fs::write(config_path, payload)
    .map_err(|e| format!("Failed saving torrent config: {e}"))?;
  Ok(())
}

fn read_saved_meta(app: &AppHandle) -> HashMap<String, WatcherTorrentMeta> {
  let meta_path = resolve_app_data_dir(app).join("torrent_meta.json");
  if let Ok(raw) = std::fs::read_to_string(&meta_path) {
    if let Ok(map) = serde_json::from_str::<HashMap<String, WatcherTorrentMeta>>(&raw) {
      return map;
    }
  }
  HashMap::new()
}

fn write_saved_meta(
  app: &AppHandle,
  map: &HashMap<String, WatcherTorrentMeta>,
) -> Result<(), String> {
  let app_data = resolve_app_data_dir(app);
  std::fs::create_dir_all(&app_data)
    .map_err(|e| format!("Failed creating app data directory: {e}"))?;
  let meta_path = app_data.join("torrent_meta.json");
  let payload = serde_json::to_string_pretty(map)
    .map_err(|e| format!("Failed serializing torrent metadata: {e}"))?;
  std::fs::write(meta_path, payload)
    .map_err(|e| format!("Failed saving torrent metadata: {e}"))?;
  Ok(())
}

async fn create_session_api(app: &AppHandle, download_dir: &Path) -> Result<Api, String> {
  std::fs::create_dir_all(download_dir).map_err(|e| {
    format!(
      "Failed creating download directory '{}': {e}",
      download_dir.display()
    )
  })?;

  let app_data = resolve_app_data_dir(app);
  let session_dir = app_data.join("torrent_session");
  std::fs::create_dir_all(&session_dir)
    .map_err(|e| format!("Failed creating torrent session directory: {e}"))?;

  let dht_path = app_data.join("torrent_dht.json");

  let opts = SessionOptions {
    dht: Some(DhtSessionConfig {
      persistence: Some(DhtPersistenceConfig {
        config_filename: Some(dht_path),
        ..Default::default()
      }),
      ..Default::default()
    }),
    fastresume: true,
    persistence: Some(SessionPersistenceConfig::Json {
      folder: Some(session_dir),
    }),
    listen: Some(ListenerOptions {
      mode: ListenerMode::TcpAndUtp,
      listen_addr: (Ipv4Addr::UNSPECIFIED, 0).into(),
      enable_upnp_port_forwarding: true,
      ..Default::default()
    }),
    ..Default::default()
  };

  let session = Session::new_with_opts(download_dir.to_path_buf(), opts)
    .await
    .map_err(|e| format!("Failed starting built-in torrent engine: {e:#}"))?;

  Ok(Api::new(session, None))
}

fn map_torrent_item(
  api: &Api,
  details: TorrentDetailsResponse,
  meta_map: &HashMap<String, WatcherTorrentMeta>,
) -> TorrentDownloadItem {
  let id = details.id.unwrap_or(0);
  let info_hash_lower = details.info_hash.to_ascii_lowercase();
  let meta = meta_map.get(&info_hash_lower).cloned();

  let full_details = api.api_torrent_details(TorrentIdOrHash::Id(id)).ok();
  let raw_files = full_details
    .as_ref()
    .and_then(|d| d.files.as_ref())
    .or(details.files.as_ref());

  let stats = details.stats;
  let (
    state,
    seeding,
    paused,
    finished,
    progress_bytes,
    total_bytes,
    uploaded_bytes,
    download_speed_bps,
    upload_speed_bps,
    eta,
    peers_live,
    peers_connecting,
    seeders_live,
    error,
    file_progress,
  ) = if let Some(s) = stats {
    let live_ref = s.live.as_ref();
    let dl_bps = live_ref.map(|l| l.download_speed.as_bytes()).unwrap_or(0);
    let ul_bps = live_ref.map(|l| l.upload_speed.as_bytes()).unwrap_or(0);
    let eta = live_ref.and_then(|l| l.time_remaining.as_ref().map(|d| d.to_string()));
    let (live_p, conn_p, seed_p) = live_ref
      .map(|l| {
        (
          l.snapshot.peer_stats.live,
          l.snapshot.peer_stats.connecting,
          l.snapshot.peer_stats.live_seeders,
        )
      })
      .unwrap_or((0, 0, 0));

    let (state_str, is_paused, is_seeding) = if s.error.is_some()
      || matches!(s.state, TorrentStatsState::Error)
    {
      ("error".to_string(), false, false)
    } else if s.finished {
      let live_now = matches!(s.state, TorrentStatsState::Live);
      ("completed".to_string(), !live_now, live_now)
    } else {
      match s.state {
        TorrentStatsState::Initializing { paused: p } => (
          if p {
            "paused".to_string()
          } else {
            "initializing".to_string()
          },
          p,
          false,
        ),
        TorrentStatsState::Live => ("downloading".to_string(), false, false),
        TorrentStatsState::Paused => ("paused".to_string(), true, false),
        TorrentStatsState::Error => ("error".to_string(), false, false),
      }
    };

    (
      state_str,
      is_seeding,
      is_paused,
      s.finished,
      s.progress_bytes,
      s.total_bytes,
      s.uploaded_bytes,
      dl_bps,
      ul_bps,
      eta,
      live_p,
      conn_p,
      seed_p,
      s.error,
      s.file_progress,
    )
  } else {
    (
      "initializing".to_string(),
      false,
      false,
      false,
      0,
      0,
      0,
      0,
      0,
      None,
      0,
      0,
      0,
      None,
      Vec::new(),
    )
  };

  let progress_percent = if total_bytes > 0 {
    ((progress_bytes as f64 / total_bytes as f64) * 100.0).clamp(0.0, 100.0)
  } else if finished {
    100.0
  } else {
    0.0
  };

  let base_out = PathBuf::from(&details.output_folder);
  let files: Vec<TorrentFileItem> = raw_files
    .map(|list| {
      list
        .iter()
        .enumerate()
        .map(|(idx, f)| {
          let downloaded = file_progress.get(idx).copied().unwrap_or(0);
          let file_pct = if f.length > 0 {
            ((downloaded as f64 / f.length as f64) * 100.0).clamp(0.0, 100.0)
          } else {
            0.0
          };
          let mut full_path = base_out.clone();
          if f.components.is_empty() {
            full_path.push(&f.name);
          } else {
            for part in &f.components {
              full_path.push(part);
            }
          }
          let is_vid = is_video_file(&f.name);
          TorrentFileItem {
            index: idx,
            name: f.name.clone(),
            relative_path: if f.components.is_empty() {
              f.name.clone()
            } else {
              f.components.join("/")
            },
            full_path: full_path.to_string_lossy().into_owned(),
            length: f.length,
            downloaded_bytes: downloaded,
            progress_percent: file_pct,
            included: f.included,
            is_video: is_vid,
          }
        })
        .collect()
    })
    .unwrap_or_default();

  let primary_video_path = files
    .iter()
    .filter(|f| f.included && f.is_video)
    .max_by_key(|f| f.length)
    .map(|f| f.full_path.clone());

  let display_name = details
    .name
    .filter(|n| !n.trim().is_empty())
    .or_else(|| meta.as_ref().and_then(|m| m.title.clone()))
    .unwrap_or_else(|| format!("Torrent {}", &details.info_hash));

  TorrentDownloadItem {
    id,
    info_hash: details.info_hash,
    name: display_name,
    state,
    seeding,
    paused,
    finished,
    progress_bytes,
    total_bytes,
    uploaded_bytes,
    progress_percent,
    download_speed_bps,
    upload_speed_bps,
    eta,
    peers_live,
    peers_connecting,
    seeders_live,
    error,
    output_folder: details.output_folder,
    files,
    primary_video_path,
    meta,
  }
}

impl TorrentManager {
  pub fn new(app: AppHandle) -> Self {
    let config = read_saved_config(&app);
    let meta = read_saved_meta(&app);
    Self {
      inner: Arc::new(TorrentManagerInner {
        app,
        api_lock: Mutex::new(None),
        meta_lock: RwLock::new(meta),
        download_dir_lock: RwLock::new(config.download_dir),
        init_error_lock: RwLock::new(None),
      }),
    }
  }

  pub async fn warmup(&self) {
    if let Err(err) = self.ensure_api().await {
      log::warn!("Torrent engine background init failed: {}", err);
    }
  }

  async fn ensure_api(&self) -> Result<Api, String> {
    let mut guard = self.inner.api_lock.lock().await;
    if let Some(existing) = guard.as_ref() {
      return Ok(existing.clone());
    }

    let download_dir = self.inner.download_dir_lock.read().await.clone();
    match create_session_api(&self.inner.app, Path::new(&download_dir)).await {
      Ok(api) => {
        *self.inner.init_error_lock.write().await = None;
        *guard = Some(api.clone());
        Ok(api)
      }
      Err(err) => {
        *self.inner.init_error_lock.write().await = Some(err.clone());
        Err(err)
      }
    }
  }

  pub async fn snapshot(&self) -> Result<TorrentManagerSnapshot, String> {
    let download_dir = self.inner.download_dir_lock.read().await.clone();
    let api = match self.ensure_api().await {
      Ok(a) => a,
      Err(err) => {
        return Ok(TorrentManagerSnapshot {
          download_dir,
          torrents: Vec::new(),
          total_download_speed_bps: 0,
          total_upload_speed_bps: 0,
          active_count: 0,
          completed_count: 0,
          ready: false,
          init_error: Some(err),
        });
      }
    };

    let list = api.api_torrent_list_ext(ApiTorrentListOpts { with_stats: true });
    let meta_map = self.inner.meta_lock.read().await.clone();

    let mut torrents: Vec<TorrentDownloadItem> = list
      .torrents
      .into_iter()
      .map(|details| map_torrent_item(&api, details, &meta_map))
      .collect();

    torrents.sort_by(|a, b| {
      let a_done = a.finished;
      let b_done = b.finished;
      if a_done != b_done {
        return a_done.cmp(&b_done);
      }
      let a_ts = a.meta.as_ref().and_then(|m| m.added_at_ms).unwrap_or(0);
      let b_ts = b.meta.as_ref().and_then(|m| m.added_at_ms).unwrap_or(0);
      b_ts.cmp(&a_ts).then_with(|| b.id.cmp(&a.id))
    });

    let mut total_dl = 0u64;
    let mut total_ul = 0u64;
    let mut active_count = 0usize;
    let mut completed_count = 0usize;

    for item in &torrents {
      total_dl = total_dl.saturating_add(item.download_speed_bps);
      total_ul = total_ul.saturating_add(item.upload_speed_bps);
      if item.finished {
        completed_count += 1;
      } else {
        active_count += 1;
      }
    }

    Ok(TorrentManagerSnapshot {
      download_dir,
      torrents,
      total_download_speed_bps: total_dl,
      total_upload_speed_bps: total_ul,
      active_count,
      completed_count,
      ready: true,
      init_error: None,
    })
  }

  pub async fn add_download(
    &self,
    magnet_or_url: String,
    only_files: Option<Vec<usize>>,
    meta: Option<WatcherTorrentMeta>,
  ) -> Result<TorrentDownloadItem, String> {
    let trimmed = magnet_or_url.trim().to_string();
    if trimmed.is_empty() {
      return Err("Magnet link or torrent URL cannot be empty".to_string());
    }

    let api = self.ensure_api().await?;
    let opts = AddTorrentOptions {
      overwrite: true,
      only_files,
      ..Default::default()
    };

    let response = api
      .api_add_torrent(AddTorrent::from_url(trimmed), Some(opts))
      .await
      .map_err(|e| format!("Failed adding torrent: {e:?}"))?;

    let info_hash_lower = response.details.info_hash.to_ascii_lowercase();
    {
      let mut meta_guard = self.inner.meta_lock.write().await;
      let existing_ts = meta_guard
        .get(&info_hash_lower)
        .and_then(|m| m.added_at_ms);
      let mut merged = meta.unwrap_or_else(|| {
        meta_guard
          .get(&info_hash_lower)
          .cloned()
          .unwrap_or_default()
      });
      if merged.added_at_ms.is_none() {
        merged.added_at_ms = Some(existing_ts.unwrap_or_else(now_ms));
      }
      meta_guard.insert(info_hash_lower.clone(), merged);
      let _ = write_saved_meta(&self.inner.app, &meta_guard);
    }

    let meta_map = self.inner.meta_lock.read().await.clone();
    let id_opt = response.id;
    let fresh_details = id_opt
      .and_then(|id| {
        let mut details = api.api_torrent_details(TorrentIdOrHash::Id(id)).ok()?;
        details.stats = api.api_stats_v1(TorrentIdOrHash::Id(id)).ok();
        Some(details)
      })
      .unwrap_or(response.details);

    Ok(map_torrent_item(&api, fresh_details, &meta_map))
  }

  pub async fn pause(&self, id_or_hash: String) -> Result<(), String> {
    let idx = TorrentIdOrHash::parse(id_or_hash.trim())
      .map_err(|e| format!("Invalid torrent ID or hash: {e:#}"))?;
    let api = self.ensure_api().await?;
    api
      .api_torrent_action_pause(idx)
      .await
      .map_err(|e| format!("Failed pausing torrent: {e:?}"))?;
    Ok(())
  }

  pub async fn resume(&self, id_or_hash: String) -> Result<(), String> {
    let idx = TorrentIdOrHash::parse(id_or_hash.trim())
      .map_err(|e| format!("Invalid torrent ID or hash: {e:#}"))?;
    let api = self.ensure_api().await?;
    api
      .api_torrent_action_start(idx)
      .await
      .map_err(|e| format!("Failed resuming torrent: {e:?}"))?;
    Ok(())
  }

  pub async fn remove(&self, id_or_hash: String, delete_files: bool) -> Result<(), String> {
    let idx = TorrentIdOrHash::parse(id_or_hash.trim())
      .map_err(|e| format!("Invalid torrent ID or hash: {e:#}"))?;
    let api = self.ensure_api().await?;
    let hash_lower = api
      .mgr_handle(idx)
      .ok()
      .map(|h| h.shared().info_hash.as_string().to_ascii_lowercase());

    if delete_files {
      api
        .api_torrent_action_delete(idx)
        .await
        .map_err(|e| format!("Failed deleting torrent and files: {e:?}"))?;
    } else {
      api
        .api_torrent_action_forget(idx)
        .await
        .map_err(|e| format!("Failed removing torrent: {e:?}"))?;
    }

    if let Some(h) = hash_lower {
      let mut meta_guard = self.inner.meta_lock.write().await;
      if meta_guard.remove(&h).is_some() {
        let _ = write_saved_meta(&self.inner.app, &meta_guard);
      }
    }
    Ok(())
  }

  pub async fn settings(&self) -> TorrentSettings {
    let current = self.inner.download_dir_lock.read().await.clone();
    let default_dir = resolve_default_download_dir(&self.inner.app)
      .to_string_lossy()
      .into_owned();
    TorrentSettings {
      download_dir: current,
      default_download_dir: default_dir,
    }
  }

  pub async fn set_download_dir(&self, new_dir: String) -> Result<TorrentSettings, String> {
    let trimmed = new_dir.trim();
    if trimmed.is_empty() {
      return Err("Download folder path cannot be empty".to_string());
    }
    let target_path = PathBuf::from(trimmed);
    std::fs::create_dir_all(&target_path)
      .map_err(|e| format!("Cannot use download directory '{}': {e}", target_path.display()))?;

    let mut api_guard = self.inner.api_lock.lock().await;
    if let Some(old_api) = api_guard.take() {
      old_api.session().stop().await;
    }

    let cfg = TorrentConfig {
      download_dir: trimmed.to_string(),
    };
    write_saved_config(&self.inner.app, &cfg)?;
    *self.inner.download_dir_lock.write().await = trimmed.to_string();

    let new_api = create_session_api(&self.inner.app, &target_path).await?;
    *self.inner.init_error_lock.write().await = None;
    *api_guard = Some(new_api);

    Ok(TorrentSettings {
      download_dir: trimmed.to_string(),
      default_download_dir: resolve_default_download_dir(&self.inner.app)
        .to_string_lossy()
        .into_owned(),
    })
  }
}

#[tauri::command]
pub async fn get_torrent_downloads(
  manager: tauri::State<'_, TorrentManager>,
) -> Result<TorrentManagerSnapshot, String> {
  manager.snapshot().await
}

#[tauri::command]
pub async fn start_torrent_download(
  manager: tauri::State<'_, TorrentManager>,
  magnet_or_url: String,
  only_files: Option<Vec<usize>>,
  meta: Option<WatcherTorrentMeta>,
) -> Result<TorrentDownloadItem, String> {
  manager.add_download(magnet_or_url, only_files, meta).await
}

#[tauri::command]
pub async fn pause_torrent_download(
  manager: tauri::State<'_, TorrentManager>,
  id_or_hash: String,
) -> Result<(), String> {
  manager.pause(id_or_hash).await
}

#[tauri::command]
pub async fn resume_torrent_download(
  manager: tauri::State<'_, TorrentManager>,
  id_or_hash: String,
) -> Result<(), String> {
  manager.resume(id_or_hash).await
}

#[tauri::command]
pub async fn remove_torrent_download(
  manager: tauri::State<'_, TorrentManager>,
  id_or_hash: String,
  delete_files: bool,
) -> Result<(), String> {
  manager.remove(id_or_hash, delete_files).await
}

#[tauri::command]
pub async fn get_torrent_settings(
  manager: tauri::State<'_, TorrentManager>,
) -> Result<TorrentSettings, String> {
  Ok(manager.settings().await)
}

#[tauri::command]
pub async fn set_torrent_download_dir(
  manager: tauri::State<'_, TorrentManager>,
  download_dir: String,
) -> Result<TorrentSettings, String> {
  manager.set_download_dir(download_dir).await
}

#[tauri::command]
pub fn open_downloaded_item(path: String, reveal_only: bool) -> Result<(), String> {
  let target = PathBuf::from(path.trim());
  if !target.exists() {
    return Err("Downloaded file or folder does not exist yet".to_string());
  }

  #[cfg(target_os = "windows")]
  {
    use std::process::Command;
    if reveal_only && target.is_file() {
      let arg = format!("/select,{}", target.display());
      Command::new("explorer")
        .arg(arg)
        .spawn()
        .map_err(|e| format!("Failed opening Explorer: {e}"))?;
    } else if target.is_dir() {
      Command::new("explorer")
        .arg(&target)
        .spawn()
        .map_err(|e| format!("Failed opening folder: {e}"))?;
    } else {
      let target_str = target.to_string_lossy();
      Command::new("cmd")
        .args(["/c", "start", "", target_str.as_ref()])
        .spawn()
        .map_err(|e| format!("Failed opening file: {e}"))?;
    }
  }

  #[cfg(target_os = "macos")]
  {
    use std::process::Command;
    let mut cmd = Command::new("open");
    if reveal_only && target.is_file() {
      cmd.arg("-R");
    }
    cmd
      .arg(&target)
      .spawn()
      .map_err(|e| format!("Failed opening path: {e}"))?;
  }

  #[cfg(target_os = "linux")]
  {
    use std::process::Command;
    let open_target = if reveal_only && target.is_file() {
      target.parent().unwrap_or(&target).to_path_buf()
    } else {
      target
    };
    Command::new("xdg-open")
      .arg(&open_target)
      .spawn()
      .map_err(|e| format!("Failed opening path: {e}"))?;
  }

  #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
  {
    let _ = reveal_only;
    return Err("Opening local files is only supported on desktop platforms".to_string());
  }

  Ok(())
}
