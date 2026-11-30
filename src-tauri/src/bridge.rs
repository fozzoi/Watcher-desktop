use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use crate::torrent::{open_downloaded_item, TorrentManager, WatcherTorrentMeta};

pub const BRIDGE_ADDR: &str = "127.0.0.1:47392";
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 1024 * 1024;

#[derive(Deserialize)]
struct AddBody {
  magnet_or_url: String,
  #[serde(default)]
  only_files: Option<Vec<usize>>,
  #[serde(default)]
  meta: Option<WatcherTorrentMeta>,
}

#[derive(Deserialize)]
struct IdBody {
  id_or_hash: String,
}

#[derive(Deserialize)]
struct RemoveBody {
  id_or_hash: String,
  #[serde(default)]
  delete_files: bool,
}

#[derive(Deserialize)]
struct DirBody {
  download_dir: String,
}

#[derive(Deserialize)]
struct OpenBody {
  path: String,
  #[serde(default)]
  reveal_only: bool,
}

#[derive(Serialize)]
struct OkPayload {
  ok: bool,
}

#[derive(Serialize)]
struct ErrorPayload {
  error: String,
}

#[derive(Serialize)]
struct HealthPayload {
  ok: bool,
  engine: &'static str,
  ready: bool,
  active_count: usize,
  completed_count: usize,
}

fn is_allowed_origin(origin: Option<&str>) -> bool {
  match origin {
    None => true,
    Some(o) => {
      let lower = o.trim().to_ascii_lowercase();
      lower.starts_with("chrome-extension://")
        || lower.starts_with("moz-extension://")
        || lower.starts_with("safari-web-extension://")
        || lower == "https://thewatchercom.vercel.app"
        || lower == "http://localhost:3000"
        || lower == "http://127.0.0.1:3000"
    }
  }
}

async fn write_http_response(
  stream: &mut TcpStream,
  status: &str,
  origin: Option<&str>,
  body: &str,
) {
  let allow_origin = origin.unwrap_or("https://thewatchercom.vercel.app");
  let headers = format!(
    "HTTP/1.1 {status}\r\n\
     Content-Type: application/json; charset=utf-8\r\n\
     Content-Length: {}\r\n\
     Access-Control-Allow-Origin: {allow_origin}\r\n\
     Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
     Access-Control-Allow-Headers: Content-Type\r\n\
     Vary: Origin\r\n\
     Connection: close\r\n\r\n",
    body.len()
  );
  let _ = stream.write_all(headers.as_bytes()).await;
  let _ = stream.write_all(body.as_bytes()).await;
}

fn json_err(msg: String) -> String {
  serde_json::to_string(&ErrorPayload { error: msg })
    .unwrap_or_else(|_| "{\"error\":\"Internal error\"}".to_string())
}

async fn handle_connection(mut stream: TcpStream, manager: TorrentManager) {
  let mut buf = Vec::with_capacity(2048);
  let mut temp = [0u8; 2048];
  let header_end;

  loop {
    let n = match stream.read(&mut temp).await {
      Ok(0) | Err(_) => return,
      Ok(n) => n,
    };
    buf.extend_from_slice(&temp[..n]);
    if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
      header_end = pos + 4;
      break;
    }
    if buf.len() >= MAX_HEADER_BYTES {
      write_http_response(
        &mut stream,
        "431 Request Header Fields Too Large",
        None,
        &json_err("Headers too large".to_string()),
      )
      .await;
      return;
    }
  }

  let head_str = String::from_utf8_lossy(&buf[..header_end]);
  let mut lines = head_str.lines();
  let request_line = match lines.next() {
    Some(l) => l,
    None => return,
  };
  let mut parts = request_line.split_whitespace();
  let method = parts.next().unwrap_or("");
  let raw_path = parts.next().unwrap_or("/");
  let path = raw_path.split('?').next().unwrap_or("/");

  let mut origin_header: Option<String> = None;
  let mut content_length: usize = 0;

  for line in lines {
    if let Some((k, v)) = line.split_once(':') {
      let key = k.trim();
      let val = v.trim();
      if key.eq_ignore_ascii_case("origin") {
        origin_header = Some(val.to_string());
      } else if key.eq_ignore_ascii_case("content-length") {
        content_length = val.parse::<usize>().unwrap_or(0);
      }
    }
  }

  if !is_allowed_origin(origin_header.as_deref()) {
    write_http_response(
      &mut stream,
      "403 Forbidden",
      None,
      &json_err("Origin not allowed".to_string()),
    )
    .await;
    return;
  }

  if method.eq_ignore_ascii_case("OPTIONS") {
    write_http_response(&mut stream, "204 No Content", origin_header.as_deref(), "").await;
    return;
  }

  if content_length > MAX_BODY_BYTES {
    write_http_response(
      &mut stream,
      "413 Payload Too Large",
      origin_header.as_deref(),
      &json_err("Body too large".to_string()),
    )
    .await;
    return;
  }

  let mut body_bytes = buf[header_end..].to_vec();
  while body_bytes.len() < content_length {
    let to_read = (content_length - body_bytes.len()).min(temp.len());
    let n = match stream.read(&mut temp[..to_read]).await {
      Ok(0) | Err(_) => break,
      Ok(n) => n,
    };
    body_bytes.extend_from_slice(&temp[..n]);
  }
  if body_bytes.len() > content_length {
    body_bytes.truncate(content_length);
  }

  let origin_ref = origin_header.as_deref();

  match (method, path) {
    ("GET", "/health") => match manager.snapshot().await {
      Ok(snap) => {
        let payload = HealthPayload {
          ok: true,
          engine: "watcher-desktop",
          ready: snap.ready,
          active_count: snap.active_count,
          completed_count: snap.completed_count,
        };
        let body = serde_json::to_string(&payload).unwrap_or_default();
        write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
      }
      Err(err) => {
        write_http_response(&mut stream, "500 Internal Server Error", origin_ref, &json_err(err)).await;
      }
    },
    ("GET", "/downloads") => match manager.snapshot().await {
      Ok(snap) => {
        let body = serde_json::to_string(&snap).unwrap_or_default();
        write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
      }
      Err(err) => {
        write_http_response(&mut stream, "500 Internal Server Error", origin_ref, &json_err(err)).await;
      }
    },
    ("POST", "/downloads/add") => match serde_json::from_slice::<AddBody>(&body_bytes) {
      Ok(req) => match manager.add_download(req.magnet_or_url, req.only_files, req.meta).await {
        Ok(item) => {
          let body = serde_json::to_string(&item).unwrap_or_default();
          write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
        }
        Err(err) => {
          write_http_response(&mut stream, "400 Bad Request", origin_ref, &json_err(err)).await;
        }
      },
      Err(err) => {
        write_http_response(
          &mut stream,
          "400 Bad Request",
          origin_ref,
          &json_err(format!("Invalid JSON body: {err}")),
        )
        .await;
      }
    },
    ("POST", "/downloads/pause") => match serde_json::from_slice::<IdBody>(&body_bytes) {
      Ok(req) => match manager.pause(req.id_or_hash).await {
        Ok(()) => {
          let body = serde_json::to_string(&OkPayload { ok: true }).unwrap_or_default();
          write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
        }
        Err(err) => {
          write_http_response(&mut stream, "400 Bad Request", origin_ref, &json_err(err)).await;
        }
      },
      Err(err) => {
        write_http_response(
          &mut stream,
          "400 Bad Request",
          origin_ref,
          &json_err(format!("Invalid JSON body: {err}")),
        )
        .await;
      }
    },
    ("POST", "/downloads/resume") => match serde_json::from_slice::<IdBody>(&body_bytes) {
      Ok(req) => match manager.resume(req.id_or_hash).await {
        Ok(()) => {
          let body = serde_json::to_string(&OkPayload { ok: true }).unwrap_or_default();
          write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
        }
        Err(err) => {
          write_http_response(&mut stream, "400 Bad Request", origin_ref, &json_err(err)).await;
        }
      },
      Err(err) => {
        write_http_response(
          &mut stream,
          "400 Bad Request",
          origin_ref,
          &json_err(format!("Invalid JSON body: {err}")),
        )
        .await;
      }
    },
    ("POST", "/downloads/remove") => match serde_json::from_slice::<RemoveBody>(&body_bytes) {
      Ok(req) => match manager.remove(req.id_or_hash, req.delete_files).await {
        Ok(()) => {
          let body = serde_json::to_string(&OkPayload { ok: true }).unwrap_or_default();
          write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
        }
        Err(err) => {
          write_http_response(&mut stream, "400 Bad Request", origin_ref, &json_err(err)).await;
        }
      },
      Err(err) => {
        write_http_response(
          &mut stream,
          "400 Bad Request",
          origin_ref,
          &json_err(format!("Invalid JSON body: {err}")),
        )
        .await;
      }
    },
    ("GET", "/settings") => {
      let settings = manager.settings().await;
      let body = serde_json::to_string(&settings).unwrap_or_default();
      write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
    }
    ("POST", "/settings/dir") => match serde_json::from_slice::<DirBody>(&body_bytes) {
      Ok(req) => match manager.set_download_dir(req.download_dir).await {
        Ok(settings) => {
          let body = serde_json::to_string(&settings).unwrap_or_default();
          write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
        }
        Err(err) => {
          write_http_response(&mut stream, "400 Bad Request", origin_ref, &json_err(err)).await;
        }
      },
      Err(err) => {
        write_http_response(
          &mut stream,
          "400 Bad Request",
          origin_ref,
          &json_err(format!("Invalid JSON body: {err}")),
        )
        .await;
      }
    },
    ("POST", "/open") => match serde_json::from_slice::<OpenBody>(&body_bytes) {
      Ok(req) => match open_downloaded_item(req.path, req.reveal_only) {
        Ok(()) => {
          let body = serde_json::to_string(&OkPayload { ok: true }).unwrap_or_default();
          write_http_response(&mut stream, "200 OK", origin_ref, &body).await;
        }
        Err(err) => {
          write_http_response(&mut stream, "400 Bad Request", origin_ref, &json_err(err)).await;
        }
      },
      Err(err) => {
        write_http_response(
          &mut stream,
          "400 Bad Request",
          origin_ref,
          &json_err(format!("Invalid JSON body: {err}")),
        )
        .await;
      }
    },
    _ => {
      write_http_response(
        &mut stream,
        "404 Not Found",
        origin_ref,
        &json_err("Endpoint not found".to_string()),
      )
      .await;
    }
  }
}

pub async fn serve(manager: TorrentManager) {
  let listener = match TcpListener::bind(BRIDGE_ADDR).await {
    Ok(l) => l,
    Err(err) => {
      log::warn!("Watcher loopback bridge skipped ({}): {}", BRIDGE_ADDR, err);
      return;
    }
  };
  log::info!("Watcher loopback bridge listening on http://{}", BRIDGE_ADDR);

  loop {
    match listener.accept().await {
      Ok((stream, _)) => {
        let mgr = manager.clone();
        tokio::spawn(async move {
          handle_connection(stream, mgr).await;
        });
      }
      Err(err) => {
        log::warn!("Loopback bridge accept error: {}", err);
      }
    }
  }
}
