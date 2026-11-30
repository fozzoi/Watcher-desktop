mod bridge;
mod torrent;

use tauri::Manager;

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
    .setup(|app| {
      let manager = torrent::TorrentManager::new(app.handle().clone());
      app.manage(manager.clone());
      let mgr_warmup = manager.clone();
      tauri::async_runtime::spawn(async move {
        mgr_warmup.warmup().await;
      });
      tauri::async_runtime::spawn(async move {
        bridge::serve(manager).await;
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
