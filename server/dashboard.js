"use strict";

function renderDashboardHtml(version) {
    const safeVersion = String(version || "3.3.0").replace(/[^0-9a-zA-Z.-]/g, "");
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Spotify x Wallpaper Engine Sync — Diagnostics</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b0e14;
      --card: rgba(20, 25, 36, 0.88);
      --border: rgba(255, 255, 255, 0.12);
      --text: #f3f6fb;
      --muted: #9aa6bc;
      --accent: #1ed760;
      --warn: #f5b942;
      --err: #ff6b6b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      background: radial-gradient(circle at top right, rgba(30, 215, 96, 0.14), transparent 42%), var(--bg);
      color: var(--text);
      min-height: 100vh;
      padding: 20px;
    }
    .wrap { max-width: 1060px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .topbar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      padding: 16px 20px; border-radius: 14px; background: var(--card); border: 1px solid var(--border);
    }
    .title-group { display: flex; align-items: center; gap: 10px; }
    .title-group h1 { margin: 0; font-size: 18px; font-weight: 700; }
    .badge {
      padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700;
      background: rgba(30, 215, 96, 0.16); color: var(--accent); border: 1px solid rgba(30, 215, 96, 0.35);
    }
    .status-pill {
      display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px;
      border-radius: 999px; font-size: 12px; font-weight: 600;
      background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border);
    }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--warn); }
    .dot.ok { background: var(--accent); box-shadow: 0 0 8px rgba(30, 215, 96, 0.7); }
    .dot.err { background: var(--err); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button {
      padding: 8px 14px; border-radius: 9px; border: 1px solid var(--border);
      background: rgba(255, 255, 255, 0.07); color: var(--text); font-size: 12.5px; font-weight: 600;
      cursor: pointer; transition: background 0.15s, border-color 0.15s;
    }
    button:hover { background: rgba(255, 255, 255, 0.14); border-color: rgba(255, 255, 255, 0.25); }
    button.primary { background: rgba(30, 215, 96, 0.2); border-color: rgba(30, 215, 96, 0.48); color: #d8ffe6; }
    button.primary:hover { background: rgba(30, 215, 96, 0.32); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
    .card {
      padding: 16px 18px; border-radius: 14px; background: var(--card); border: 1px solid var(--border);
      display: flex; flex-direction: column; gap: 12px;
    }
    .card h2 { margin: 0; font-size: 14px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .kv { display: grid; grid-template-columns: 130px 1fr; gap: 8px 10px; font-size: 13px; }
    .kv dt { color: var(--muted); }
    .kv dd { margin: 0; overflow-wrap: anywhere; word-break: normal; font-family: Consolas, monospace; font-size: 12px; }
    .media-frame {
      position: relative; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden;
      background: #06080d; border: 1px solid var(--border); display: grid; place-items: center;
    }
    .media-frame img, .media-frame video { width: 100%; height: 100%; object-fit: cover; display: block; }
    .media-empty { color: var(--muted); font-size: 12.5px; text-align: center; padding: 16px; }
    .cat-row { display: flex; align-items: center; gap: 14px; }
    .cat-box {
      width: 68px; height: 68px; border-radius: 10px; background: #06080d; border: 1px solid var(--border);
      display: grid; place-items: center; overflow: hidden; flex: none;
    }
    .cat-box video { width: 56px; height: 56px; object-fit: contain; }
    .audio-meters { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 10px; background: #06080d; border: 1px solid var(--border); }
    .meter-row { display: grid; grid-template-columns: 52px 1fr 44px; align-items: center; gap: 8px; font-size: 11.5px; font-family: Consolas, monospace; color: var(--muted); }
    .meter-track { height: 7px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
    .meter-fill { height: 100%; width: 0%; border-radius: 999px; background: linear-gradient(90deg, #1ed760, #00f0ff); transition: width 0.06s linear; }
    .meter-meta { display: flex; justify-content: space-between; font-size: 11.5px; font-family: Consolas, monospace; color: #c7d4ea; margin-top: 2px; }
    .log-box {
      margin: 0; padding: 12px; border-radius: 10px; background: #06080d; border: 1px solid var(--border);
      font-family: Consolas, monospace; font-size: 11.5px; line-height: 1.45; color: #c7d4ea;
      max-height: 175px; overflow: auto; white-space: pre-wrap; word-break: break-word;
      scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.22) transparent;
    }
    .log-box::-webkit-scrollbar { width: 6px; height: 6px; }
    .log-box::-webkit-scrollbar-track { background: transparent; }
    .log-box::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.22); border-radius: 999px; }
    .log-box::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.38); }
    .banner {
      padding: 10px 14px; border-radius: 10px; font-size: 12.5px;
      background: rgba(30, 215, 96, 0.12); border: 1px solid rgba(30, 215, 96, 0.35); color: #d8ffe6;
      display: none;
    }
    .banner.visible { display: block; }
    .banner.warn { background: rgba(245, 185, 66, 0.14); border-color: rgba(245, 185, 66, 0.4); color: #ffe7b3; }
  </style>
</head>
<body>
  <main class="wrap">
    <header class="topbar">
      <div class="title-group">
        <h1>Spotify x Wallpaper Engine Sync</h1>
        <span class="badge">v${safeVersion}</span>
      </div>
      <div class="status-pill" id="wsPill" aria-live="polite">
        <span class="dot" id="wsDot"></span>
        <span id="wsText">Connecting WebSocket...</span>
      </div>
      <div class="actions">
        <button type="button" class="primary" id="btnRefresh">Refresh Status</button>
        <button type="button" id="btnReconnect">Reconnect WS</button>
        <button type="button" id="btnDryRun">Dry-Run Healer Check</button>
        <button type="button" id="btnCopy">Copy Status JSON</button>
      </div>
    </header>

    <div class="banner" id="actionBanner" role="status" aria-live="polite"></div>

    <section class="grid">
      <article class="card">
        <h2>Bridge Telemetry</h2>
        <dl class="kv">
          <dt>Server Health</dt><dd id="valHealth">Loading...</dd>
          <dt>Wallpaper Engine</dt><dd id="valWeRunning">—</dd>
          <dt>Media Type</dt><dd id="valMediaType">—</dd>
          <dt>WS Clients</dt><dd id="valClients">—</dd>
          <dt>Audio Bridge</dt><dd id="valAudioBridge">—</dd>
          <dt>Active Wallpaper</dt><dd id="valWallpaper">—</dd>
          <dt>Resolved Media</dt><dd id="valResolved">—</dd>
        </dl>
        <div class="audio-meters" id="audioMeters">
          <div class="meter-row"><span>BASS</span><div class="meter-track"><div class="meter-fill" id="meterBass"></div></div><span id="valBass">0.00</span></div>
          <div class="meter-row"><span>MID</span><div class="meter-track"><div class="meter-fill" id="meterMid"></div></div><span id="valMid">0.00</span></div>
          <div class="meter-row"><span>TREBLE</span><div class="meter-track"><div class="meter-fill" id="meterTreble"></div></div><span id="valTreble">0.00</span></div>
          <div class="meter-meta"><span id="valAudioBpm">BPM: —</span><span id="valAudioRms">RMS: 0.00 | Kick: 0.00</span></div>
        </div>
        <div class="cat-row">
          <div class="cat-box">
            <video id="catVideo" src="/catjam.webm" autoplay loop muted playsinline></video>
          </div>
          <div>
            <strong style="font-size:13px;">Cat-Jam Stream Check</strong>
            <div id="catStatus" style="font-size:12px;color:var(--muted);margin-top:3px;">Checking /catjam.webm HTTP 206 stream...</div>
          </div>
        </div>
      </article>

      <article class="card">
        <h2>Live Wallpaper Preview</h2>
        <div class="media-frame" id="mediaFrame">
          <div class="media-empty">Waiting for active wallpaper payload...</div>
        </div>
      </article>
    </section>

    <section class="card">
      <h2>Status JSON & Event Log</h2>
      <pre class="log-box" id="statusJson">Loading /status...</pre>
      <pre class="log-box" id="eventLog"></pre>
    </section>
  </main>

  <script>
    (function () {
      "use strict";
      let ws = null;
      let latestStatus = null;
      let statusFetchInFlight = null;
      let hasConnectedOnce = false;
      let lastPreviewKey = "";
      const logs = [];

      const wsDot = document.getElementById("wsDot");
      const wsText = document.getElementById("wsText");
      const actionBanner = document.getElementById("actionBanner");
      const statusJsonEl = document.getElementById("statusJson");
      const eventLogEl = document.getElementById("eventLog");
      const mediaFrame = document.getElementById("mediaFrame");
      const catVideo = document.getElementById("catVideo");
      const catStatus = document.getElementById("catStatus");
      const valAudioBridge = document.getElementById("valAudioBridge");
      const meterBass = document.getElementById("meterBass");
      const meterMid = document.getElementById("meterMid");
      const meterTreble = document.getElementById("meterTreble");
      const valBass = document.getElementById("valBass");
      const valMid = document.getElementById("valMid");
      const valTreble = document.getElementById("valTreble");
      const valAudioBpm = document.getElementById("valAudioBpm");
      const valAudioRms = document.getElementById("valAudioRms");
      let lastAudioUiMs = 0;

      function updateAudioMeters(frame) {
        if (!frame) return;
        const bass = Math.max(0, Math.min(1, Number(frame.bass) || 0));
        const mid = Math.max(0, Math.min(1, Number(frame.mid) || 0));
        const treble = Math.max(0, Math.min(1, Number(frame.treble) || 0));
        const rms = Math.max(0, Math.min(1, Number(frame.rms) || 0));
        const kick = Math.max(0, Math.min(1, Number(frame.kick) || 0));
        const bpm = Number(frame.bpm) || 0;
        meterBass.style.width = Math.round(bass * 100) + "%";
        meterMid.style.width = Math.round(mid * 100) + "%";
        meterTreble.style.width = Math.round(treble * 100) + "%";
        valBass.textContent = bass.toFixed(2);
        valMid.textContent = mid.toFixed(2);
        valTreble.textContent = treble.toFixed(2);
        valAudioBpm.textContent = "BPM: " + (bpm > 0 ? bpm.toFixed(1) : "—");
        valAudioRms.textContent = "RMS: " + rms.toFixed(2) + " | Kick: " + kick.toFixed(2);
      }

      function logEvent(msg) {
        const ts = new Date().toLocaleTimeString([], { hour12: false });
        logs.unshift("[" + ts + "] " + msg);
        if (logs.length > 25) logs.length = 25;
        eventLogEl.textContent = logs.join("\\n");
      }

      function showBanner(text, warn) {
        actionBanner.textContent = text;
        actionBanner.className = "banner visible" + (warn ? " warn" : "");
      }

      function setWsState(state, text) {
        wsDot.className = "dot" + (state === "ok" ? " ok" : state === "err" ? " err" : "");
        wsText.textContent = text;
      }

      function renderPreview(data) {
        const type = data && (data.mediaType || data.type);
        const mediaUrl = data && (data.mediaUrl || data.url);
        const previewUrl = data && data.previewUrl;
        const targetSrc = type === "video" ? mediaUrl : (previewUrl || mediaUrl || "");
        const previewKey = (type || "none") + "|" + String(targetSrc).split("?")[0];
        if (previewKey === lastPreviewKey && mediaFrame.children.length > 0) {
          return;
        }
        lastPreviewKey = previewKey;
        mediaFrame.textContent = "";

        if (!mediaUrl || type === "none") {
          const empty = document.createElement("div");
          empty.className = "media-empty";
          empty.textContent = "No active wallpaper detected yet. Start Wallpaper Engine or set WE_SYNC_CONFIG_PATH.";
          mediaFrame.appendChild(empty);
          return;
        }

        if (type === "video") {
          const vid = document.createElement("video");
          vid.src = mediaUrl;
          vid.autoplay = true;
          vid.loop = true;
          vid.muted = true;
          vid.playsInline = true;
          vid.onerror = function () {
            if (previewUrl && previewUrl !== mediaUrl) {
              const img = document.createElement("img");
              img.src = previewUrl;
              img.alt = "Wallpaper preview";
              mediaFrame.textContent = "";
              mediaFrame.appendChild(img);
            }
          };
          mediaFrame.appendChild(vid);
        } else {
          const img = document.createElement("img");
          img.src = previewUrl || mediaUrl;
          img.alt = "Active wallpaper preview";
          img.onerror = function () {
            const empty = document.createElement("div");
            empty.className = "media-empty";
            empty.textContent = "Preview media unavailable for current source.";
            mediaFrame.textContent = "";
            mediaFrame.appendChild(empty);
          };
          mediaFrame.appendChild(img);
        }
      }

      function applyTelemetry(data) {
        latestStatus = data;
        document.getElementById("valWeRunning").textContent = data.weRunning ? "Running" : "Idle / Fallback";
        document.getElementById("valMediaType").textContent = data.mediaType || data.type || "none";
        document.getElementById("valClients").textContent = String(data.clients !== undefined ? data.clients : "—");
        if (data.audio) {
          const a = data.audio;
          const label = a.state === "running"
            ? ("Running (" + (a.fps || 0) + " Hz, PID " + (a.pid || "—") + ")")
            : (a.state === "disabled" ? "Disabled (WE_SYNC_DISABLE_AUDIO)" : (a.state || "idle") + (a.lastError ? " — " + a.lastError : " (0% idle CPU)"));
          valAudioBridge.textContent = label;
          if (a.lastMetrics) updateAudioMeters(a.lastMetrics);
        }
        document.getElementById("valWallpaper").textContent = data.wallpaper || "(none)";
        document.getElementById("valResolved").textContent = data.resolvedMedia || "(none)";
        statusJsonEl.textContent = JSON.stringify(data, null, 2);
        renderPreview(data);
      }

      async function fetchStatus() {
        if (statusFetchInFlight) return statusFetchInFlight;
        statusFetchInFlight = (async () => {
          try {
            const [statusRes, healthRes] = await Promise.all([
              fetch("/status", { cache: "no-store" }),
              fetch("/health", { cache: "no-store" })
            ]);
            const statusData = await statusRes.json();
            const healthData = await healthRes.json();
            document.getElementById("valHealth").textContent =
              (healthData.ok ? "OK" : "Degraded") + " (port " + healthData.port + ", uptime " + healthData.uptimeSec + "s)";
            applyTelemetry(statusData);
            logEvent("Fetched /status and /health (" + statusData.mediaType + ")");
          } catch (err) {
            document.getElementById("valHealth").textContent = "Error: " + err.message;
            logEvent("Status fetch failed: " + err.message);
          } finally {
            statusFetchInFlight = null;
          }
        })();
        return statusFetchInFlight;
      }

      function connectWs() {
        if (ws) {
          try { ws.close(); } catch (_) {}
          ws = null;
        }
        setWsState("pending", "Connecting WebSocket...");
        const proto = location.protocol === "https:" ? "wss://" : "ws://";
        ws = new WebSocket(proto + location.host + "/");
        ws.onopen = function () {
          setWsState("ok", "WebSocket Connected (" + location.host + ")");
          logEvent("WebSocket connected");
          if (hasConnectedOnce) {
            fetchStatus();
          }
          hasConnectedOnce = true;
        };
        ws.onmessage = function (ev) {
          try {
            const payload = JSON.parse(ev.data);
            if (payload && payload.type === "audio") {
              const now = performance.now();
              if (now - lastAudioUiMs >= 45) {
                lastAudioUiMs = now;
                updateAudioMeters(payload);
              }
              return;
            }
            logEvent("WS push: type=" + (payload.type || "none"));
            const merged = Object.assign({}, latestStatus || {}, {
              weRunning: payload.weRunning,
              mediaType: payload.type,
              mediaUrl: payload.url,
              previewUrl: payload.previewUrl,
              wallpaper: payload.wallpaper,
              resolvedMedia: payload.resolvedMedia
            });
            if (typeof payload.clients === "number") merged.clients = payload.clients;
            if (typeof payload.port === "number") merged.port = payload.port;
            applyTelemetry(merged);
          } catch (_) {}
        };
        ws.onerror = function () {
          setWsState("err", "WebSocket Error");
        };
        ws.onclose = function () {
          setWsState("err", "WebSocket Disconnected");
          logEvent("WebSocket closed");
        };
      }

      catVideo.addEventListener("loadeddata", function () {
        catStatus.textContent = "Streaming OK (HTTP 206 WebM)";
      });
      catVideo.addEventListener("error", function () {
        catStatus.textContent = "Cat-Jam asset unavailable";
      });

      document.getElementById("btnRefresh").addEventListener("click", function () {
        fetchStatus();
        showBanner("Status refreshed from local bridge.", false);
      });

      document.getElementById("btnReconnect").addEventListener("click", function () {
        connectWs();
        showBanner("Reconnecting WebSocket client...", false);
      });

      document.getElementById("btnDryRun").addEventListener("click", async function () {
        try {
          const res = await fetch("/check-update?dryRun=1", { cache: "no-store" });
          const data = await res.json();
          const msg = "Dry-Run Healer: [" + data.status + "] " + (data.message || "");
          showBanner(msg, data.status !== "ok");
          logEvent(msg);
        } catch (err) {
          showBanner("Dry-Run failed: " + err.message, true);
        }
      });

      document.getElementById("btnCopy").addEventListener("click", async function () {
        const text = statusJsonEl.textContent || "";
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          }
          showBanner("Copied current /status JSON to clipboard.", false);
        } catch (_) {
          showBanner("Clipboard write unavailable in this context.", true);
        }
      });

      fetchStatus();
      connectWs();
    })();
  </script>
</body>
</html>`;
}

module.exports = { renderDashboardHtml };
