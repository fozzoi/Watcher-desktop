# Watcher Companion Extension (Chrome & Firefox)

Single Manifest V3 browser extension for Chrome/Edge/Brave and Firefox (v121+) that unlocks direct in-page downloads inside **Watcher Web** (`https://thewatchercom.vercel.app`) without Mixed-Content, CORS, or qBittorrent CSRF errors.

## Backends Supported
1. **Watcher Desktop (`127.0.0.1:47392`)** — Built-in Rust (`librqbit`) downloader inside Watcher Desktop (no qBittorrent required).
2. **qBittorrent WebUI (`http://127.0.0.1:8080` or LAN/HTTPS)** — Supports both qBittorrent v4.x and v5.x APIs, rewrites `Origin`/`Referer` automatically via `declarativeNetRequest`, and syncs live speeds/progress to Watcher Web `/downloads`.

## Install
- **Chrome / Edge / Brave**: Open `chrome://extensions` -> enable **Developer mode** -> **Load unpacked** -> select the extracted `extension` folder.
- **Firefox (121+)**: Open `about:debugging#/runtime/this-firefox` -> **Load Temporary Add-on...** -> select `manifest.json` (or install signed `.xpi` when packaged).
