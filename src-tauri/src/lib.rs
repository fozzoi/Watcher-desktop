mod torrent;

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{Manager, PhysicalPosition, PhysicalSize, WindowEvent};

const WINDOW_STATE_FILE: &str = "window-state.json";
const MIN_WINDOW_WIDTH: u32 = 800;
const MIN_WINDOW_HEIGHT: u32 = 600;
const MAX_WINDOW_DIM: u32 = 16000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct WindowState {
  width: u32,
  height: u32,
  x: Option<i32>,
  y: Option<i32>,
  maximized: bool,
}

fn window_state_path(app: &tauri::AppHandle) -> Option<PathBuf> {
  app
    .path()
    .app_config_dir()
    .ok()
    .map(|dir| dir.join(WINDOW_STATE_FILE))
}

fn load_window_state(app: &tauri::AppHandle) -> Option<WindowState> {
  let path = window_state_path(app)?;
  let raw = fs::read_to_string(path).ok()?;
  let state: WindowState = serde_json::from_str(&raw).ok()?;
  if state.width < MIN_WINDOW_WIDTH
    || state.height < MIN_WINDOW_HEIGHT
    || state.width > MAX_WINDOW_DIM
    || state.height > MAX_WINDOW_DIM
  {
    return None;
  }
  Some(state)
}

fn save_window_state(app: &tauri::AppHandle, state: &WindowState) {
  if state.width < MIN_WINDOW_WIDTH || state.height < MIN_WINDOW_HEIGHT {
    return;
  }
  let Some(path) = window_state_path(app) else {
    return;
  };
  if let Some(parent) = path.parent() {
    let _ = fs::create_dir_all(parent);
  }
  if let Ok(json) = serde_json::to_string(state) {
    let _ = fs::write(path, json);
  }
}

fn is_position_on_any_monitor(window: &tauri::WebviewWindow, x: i32, y: i32, width: u32, height: u32) -> bool {
  let Ok(monitors) = window.available_monitors() else {
    return true;
  };
  if monitors.is_empty() {
    return true;
  }
  let win_right = x.saturating_add(width as i32);
  let win_bottom = y.saturating_add(height as i32);
  monitors.iter().any(|m| {
    let pos = m.position();
    let size = m.size();
    let mon_left = pos.x;
    let mon_top = pos.y;
    let mon_right = mon_left.saturating_add(size.width as i32);
    let mon_bottom = mon_top.saturating_add(size.height as i32);
    // Require at least a small portion (100x60px) visible so the user can always drag it back.
    let overlap_x = win_right.min(mon_right) - x.max(mon_left);
    let overlap_y = win_bottom.min(mon_bottom) - y.max(mon_top);
    overlap_x >= 100 && overlap_y >= 60
  })
}

fn restore_window_state(window: &tauri::WebviewWindow, saved: &WindowState) {
  let _ = window.set_size(PhysicalSize::new(saved.width, saved.height));
  if let (Some(x), Some(y)) = (saved.x, saved.y) {
    if is_position_on_any_monitor(window, x, y, saved.width, saved.height) {
      let _ = window.set_position(PhysicalPosition::new(x, y));
    }
  }
  if saved.maximized {
    let _ = window.maximize();
  }
}

fn capture_window_state(window: &tauri::Window, state: &mut WindowState) {
  let minimized = window.is_minimized().unwrap_or(false);
  if minimized {
    return;
  }
  let maximized = window.is_maximized().unwrap_or(false);
  state.maximized = maximized;
  if !maximized {
    if let Ok(size) = window.inner_size() {
      if size.width >= MIN_WINDOW_WIDTH
        && size.height >= MIN_WINDOW_HEIGHT
        && size.width <= MAX_WINDOW_DIM
        && size.height <= MAX_WINDOW_DIM
      {
        state.width = size.width;
        state.height = size.height;
      }
    }
    if let Ok(pos) = window.outer_position() {
      state.x = Some(pos.x);
      state.y = Some(pos.y);
    }
  }
}

#[tauri::command]
fn open_in_browser(url: String) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  {
    use std::process::Command;
    let _ = Command::new("cmd").args(["/c", "start", "", &url]).spawn();
  }
  #[cfg(target_os = "macos")]
  {
    use std::process::Command;
    let _ = Command::new("open").arg(&url).spawn();
  }
  #[cfg(target_os = "linux")]
  {
    use std::process::Command;
    let _ = Command::new("xdg-open").arg(&url).spawn();
  }
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let tracked_state = Arc::new(Mutex::new(WindowState::default()));
  let event_state = tracked_state.clone();

  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![
      open_in_browser,
      torrent::get_torrent_downloads,
      torrent::start_torrent_download,
      torrent::pause_torrent_download,
      torrent::resume_torrent_download,
      torrent::remove_torrent_download,
      torrent::get_torrent_settings,
      torrent::set_torrent_download_dir,
      torrent::open_downloaded_item,
    ])
    .plugin(tauri_plugin_updater::Builder::new().build())
    .on_window_event(move |window, event| {
      if window.label() != "main" {
        return;
      }
      match event {
        WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
          if let Ok(mut guard) = event_state.lock() {
            capture_window_state(window, &mut guard);
          }
        }
        WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => {
          let snapshot = {
            let Ok(mut guard) = event_state.lock() else {
              return;
            };
            capture_window_state(window, &mut guard);
            guard.clone()
          };
          save_window_state(window.app_handle(), &snapshot);
        }
        _ => {}
      }
    })
    .setup(move |app| {
      if let Some(main_window) = app.get_webview_window("main") {
        if let Some(saved) = load_window_state(app.handle()) {
          restore_window_state(&main_window, &saved);
          if let Ok(mut guard) = tracked_state.lock() {
            *guard = saved;
          }
        } else if let Ok(mut guard) = tracked_state.lock() {
          if let Ok(size) = main_window.inner_size() {
            guard.width = size.width;
            guard.height = size.height;
          }
          if let Ok(pos) = main_window.outer_position() {
            guard.x = Some(pos.x);
            guard.y = Some(pos.y);
          }
          guard.maximized = main_window.is_maximized().unwrap_or(false);
        }
      }

      let manager = torrent::TorrentManager::new(app.handle().clone());
      app.manage(manager.clone());
      tauri::async_runtime::spawn(async move {
        manager.warmup().await;
      });

      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
