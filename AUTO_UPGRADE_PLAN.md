# Spotify x Wallpaper Engine Sync — Auto Upgrade Plan (`agy-auto-upgrade`)

Date: 2026-12-28
Branch: `agy-auto-upgrade`

## Audit Summary
`spotify-wallpaper-engine-sync` (v3.1.1) provides a zero-dependency Node HTTP/WebSocket bridge (`WESyncServer.js` + `server/*.js`) and a Spicetify client script (`we-sync.js`). All 6 existing unit/integration tests pass. Auditing the HTTP/WS server and client script uncovered port/config hardcoding, unsafe side effects on `GET /check-update`, missing security headers, and a 404 dead-end on `/`.

## Priority Plan

### P0 — Runtime Isolation, Port Accuracy & Safe `/check-update`
1. **Dynamic Port & Config Overrides (`WESyncServer.js`)**:
   - `PORT = 8989` is hardcoded and embedded directly into `mediaUrl` / `previewUrl` inside `getActiveWallpaperPayload()`, breaking payloads whenever the server binds to a custom or ephemeral port.
   - Startup always probes host Registry/Steam and triggers `checkAndHealSpotifyUpdate()` with no dry-run or env override.
   - **Fix**: Support validated `WE_SYNC_PORT`, `WE_SYNC_CONFIG_PATH`, `WE_SYNC_CACHE_DIR`, `WE_SYNC_FALLBACK_WALLPAPER`, and `WE_SYNC_DISABLE_HEAL=1`. Derive emitted URLs from the actual bound socket port (`getListeningPort()`).
2. **Dry-Run Support & Guard on `/check-update` (`WESyncServer.js`)**:
   - `GET /check-update` invokes `taskkill /f /im spotify.exe` and `spicetify restore` without a safe dry-run mode.
   - **Fix**: Support `?dryRun=1` (and honor `WE_SYNC_DISABLE_HEAL=1`) to return a safe read-only diagnostic check without terminating processes or modifying Spicetify.

### P1 — HTTP Security Headers, `/favicon.ico` & Client Reset Guard
3. **Security Headers & Clean Browser Handling (`WESyncServer.js`)**:
   - Add `X-Content-Type-Options: nosniff` and `Cache-Control: no-store` on JSON/API responses, plus clean `204` handling for `/favicon.ico` and `GET /health` endpoint.
   - Enforce RFC 6455 `Sec-WebSocket-Version: 13` on WS upgrade when the header is provided.
4. **2-Step Reset Confirmation (`we-sync.js`)**:
   - Clicking `Khôi Phục Mặc Định` wipes all studio settings on a single click.
   - **Fix**: Add a 2-step confirmation state (`Xác nhận đặt lại?`, 4s auto-reset) and avoid `innerHTML` for live connection status updates.

### P2 — High-Impact Upgrades & Expanded Verification
5. **Live Local Diagnostics & Preview Dashboard at `/` (`server/dashboard.js`)**:
   - Replace the `404` root response with a clean, self-contained dark glass Diagnostics & Preview UI served at `/` (guarded by `isCrossSiteBrowserRequest`): live WebSocket connection status & event log, active wallpaper metadata + media preview, Cat-Jam WebM HTTP 206 streaming check, Refresh / Reconnect / Copy JSON / Dry-Run Health Check buttons, and mobile-responsive layout (zero external CDN calls, zero `innerHTML` with untrusted strings).
6. **Expanded Automated Tests (`tests/server.test.mjs`)**:
   - Add tests verifying `/`, `/health`, `/favicon.ico`, `GET /check-update?dryRun=1`, dynamic port URLs in `/status`, `X-Content-Type-Options: nosniff`, and isolated `WE_SYNC_CONFIG_PATH` fixture loading.

## Verification Plan
- Run `npm test` + `node --check` on all `.js` files (`0` failures).
- Start `WESyncServer.js` in strict safe/isolated test mode (`WE_SYNC_PORT=18989`, `WE_SYNC_DISABLE_HEAL=1`, temp `config.json` + mock wallpaper PNG under `D:\Temp\agy-sweep\we-sync-test\`), open `http://127.0.0.1:18989/` in an isolated Chrome window, drive real-screen `/computer-use` clicks (Refresh Status, Dry-Run Check, Reconnect WS, Copy JSON, narrow viewport resize), inspect screenshots and DevTools Console (`0` errors).
