import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parseByteRange } = require("../server/range.js");
const { createWsTextFrame } = require("../server/ws_frames.js");
const { parseWeConfigJson, extractMonitorWallpaperPath } = require("../server/we_config.js");
const { extractPkgTexture } = require("../server/pkg_parser.js");
const { isAllowedOrigin, isCrossSiteBrowserRequest, resolveSafeChildPath } = require("../server/security.js");
const {
  server,
  parsePort,
  renderDashboardHtml
} = require("../WESyncServer.js");

function httpRequest(port, method, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: reqPath,
      agent: false,
      headers: { Connection: "close", ...headers }
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({
        statusCode: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks)
      }));
    });
    req.on("error", reject);
    req.end();
  });
}

function rawUpgradeRequest(port, headers) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: "127.0.0.1", port }, () => {
      const lines = ["GET / HTTP/1.1", `Host: 127.0.0.1:${port}`];
      for (const [k, v] of Object.entries(headers)) {
        lines.push(`${k}: ${v}`);
      }
      socket.write(lines.join("\r\n") + "\r\n\r\n");
    });

    let buf = Buffer.alloc(0);
    const finish = () => {
      const str = buf.toString("latin1");
      const headerEnd = str.indexOf("\r\n\r\n");
      const headerPart = headerEnd >= 0 ? str.slice(0, headerEnd) : str;
      socket.destroy();
      resolve(headerPart);
    };

    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.includes("\r\n\r\n")) {
        finish();
      }
    });
    socket.on("end", finish);
    socket.on("error", reject);
  });
}

test("parseByteRange parses explicit, open-ended, suffix, and invalid ranges", () => {
  assert.deepEqual(parseByteRange("bytes=0-499", 1000), { invalid: false, start: 0, end: 499 });
  assert.deepEqual(parseByteRange("bytes=250-", 1000), { invalid: false, start: 250, end: 999 });
  assert.deepEqual(parseByteRange("bytes=-100", 1000), { invalid: false, start: 900, end: 999 });
  assert.deepEqual(parseByteRange("bytes=-5000", 1000), { invalid: false, start: 0, end: 999 });
  assert.equal(parseByteRange("bytes=1000-1200", 1000).invalid, true);
  assert.equal(parseByteRange("bytes=-", 1000).invalid, true);
  assert.equal(parseByteRange("bytes=0-10", 0).invalid, true);
  assert.equal(parseByteRange("bytes=0-10", Number.NaN).invalid, true);
  assert.equal(parseByteRange("bytes=99999999999999999999-", 1000).invalid, true);
});

test("createWsTextFrame encodes short and extended RFC 6455 text frames", () => {
  const shortFrame = createWsTextFrame("hi");
  assert.equal(shortFrame[0], 0x81);
  assert.equal(shortFrame[1], 2);
  assert.equal(shortFrame.subarray(2).toString("utf8"), "hi");

  const mediumPayload = "a".repeat(200);
  const mediumFrame = createWsTextFrame(mediumPayload);
  assert.equal(mediumFrame[0], 0x81);
  assert.equal(mediumFrame[1], 126);
  assert.equal(mediumFrame.readUInt16BE(2), 200);
  assert.equal(mediumFrame.subarray(4).toString("utf8"), mediumPayload);
});

test("extractMonitorWallpaperPath prefers Monitor0 and strips UTF-8 BOM", () => {
  const cfg = parseWeConfigJson('\uFEFF{"user":{"general":{"wallpaperconfig":{"selectedwallpapers":{"Monitor1":{"file":"D:/wp/other.mp4"},"Monitor0":{"file":"D:/wp/main.webm"}}}}}}');
  assert.equal(extractMonitorWallpaperPath(cfg), "D:\\wp\\main.webm");

  const fallbackCfg = { user: { general: { wallpaperconfig: { selectedwallpapers: { Monitor2: { file: "E:/wp/alt.png" } } } } } };
  assert.equal(extractMonitorWallpaperPath(fallbackCfg), "E:\\wp\\alt.png");
});

test("extractPkgTexture extracts embedded PNG and JPEG from scene.pkg and handles EOF boundaries", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "we_pkg_test_"));
  try {
    // 1. Valid PNG extraction
    const pngPkg = path.join(tmpDir, "scene.pkg");
    const pngHeader = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    const pngBody = Buffer.alloc(128, 0x41);
    const pngEnd = Buffer.from([0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82]);
    fs.writeFileSync(pngPkg, Buffer.concat([Buffer.from("PKGV0001"), pngHeader, pngBody, pngEnd]));

    const outPng = extractPkgTexture(pngPkg, tmpDir, 10);
    assert.ok(outPng.endsWith(".png"));
    assert.ok(fs.existsSync(outPng));
    assert.equal(fs.statSync(outPng).size, pngHeader.length + pngBody.length + pngEnd.length);

    // 2. Valid JPEG extraction + truncated PNG (missing IEND CRC) ignored
    const jpgDir = path.join(tmpDir, "wp dir!@#");
    fs.mkdirSync(jpgDir);
    const jpgPkg = path.join(jpgDir, "scene.pkg");
    const truncatedPng = Buffer.concat([pngHeader, Buffer.alloc(64, 0x42), Buffer.from([0x49, 0x45, 0x4E, 0x44])]);
    const jpgData = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(100, 0x55), Buffer.from([0xFF, 0xD9])]);
    fs.writeFileSync(jpgPkg, Buffer.concat([jpgData, truncatedPng]));

    const outJpg = extractPkgTexture(jpgPkg, tmpDir, 10);
    assert.ok(outJpg.endsWith(".jpg"));
    assert.ok(!path.basename(outJpg).includes("!"));
    assert.equal(fs.statSync(outJpg).size, jpgData.length);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("security helpers enforce origin allowlist, CSRF guard, and path traversal containment", () => {
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin(""), true);
  assert.equal(isAllowedOrigin("https://xpui.app.spotify.com"), true);
  assert.equal(isAllowedOrigin("https://open.spotify.com"), true);
  assert.equal(isAllowedOrigin("http://127.0.0.1:8989"), true);
  assert.equal(isAllowedOrigin("http://localhost:3000"), true);
  assert.equal(isAllowedOrigin("sp://xpui"), true);
  assert.equal(isAllowedOrigin("https://evil.example"), false);
  assert.equal(isAllowedOrigin("https://spotify.com.evil.example"), false);
  assert.equal(isAllowedOrigin("null"), false);

  assert.equal(isCrossSiteBrowserRequest({}), false);
  assert.equal(isCrossSiteBrowserRequest({ origin: "https://xpui.app.spotify.com", "sec-fetch-site": "cross-site" }), false);
  assert.equal(isCrossSiteBrowserRequest({ "sec-fetch-site": "cross-site" }), true);
  assert.equal(isCrossSiteBrowserRequest({ origin: "https://evil.example" }), true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "we_sec_test_"));
  try {
    const insideFile = path.join(tmpDir, "preview.jpg");
    fs.writeFileSync(insideFile, "ok");

    assert.equal(resolveSafeChildPath(tmpDir, "preview.jpg"), path.resolve(insideFile));
    assert.equal(resolveSafeChildPath(tmpDir, "../outside.jpg"), "");
    assert.equal(resolveSafeChildPath(tmpDir, "..\\..\\Windows\\win.ini"), "");
    assert.equal(resolveSafeChildPath(tmpDir, "C:\\Windows\\win.ini"), "");
    assert.equal(resolveSafeChildPath(tmpDir, "/etc/passwd"), "");
    assert.equal(resolveSafeChildPath(tmpDir, "bad\0file.png"), "");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("WESyncServer HTTP/WS enforces CORS/PNA, CSRF protection, Range on catjam.webm, and WS Origin check", async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    // 1. Allowed Spotify preflight gets CORS + PNA headers
    const okPreflight = await httpRequest(port, "OPTIONS", "/status", {
      Origin: "https://xpui.app.spotify.com",
      "Access-Control-Request-Private-Network": "true"
    });
    assert.equal(okPreflight.statusCode, 204);
    assert.equal(okPreflight.headers["access-control-allow-origin"], "https://xpui.app.spotify.com");
    assert.equal(okPreflight.headers["access-control-allow-private-network"], "true");

    // 2. Disallowed origin preflight is blocked without CORS headers
    const badPreflight = await httpRequest(port, "OPTIONS", "/status", {
      Origin: "https://evil.example"
    });
    assert.equal(badPreflight.statusCode, 403);
    assert.equal(badPreflight.headers["access-control-allow-origin"], undefined);

    // 3. Cross-site browser requests to /check-update and /status are blocked
    const csrfUpdate = await httpRequest(port, "GET", "/check-update", {
      "Sec-Fetch-Site": "cross-site"
    });
    assert.equal(csrfUpdate.statusCode, 403);

    const badStatus = await httpRequest(port, "GET", "/status", {
      Origin: "https://evil.example"
    });
    assert.equal(badStatus.statusCode, 403);

    // 4. Unsupported HTTP methods return 405
    const postRes = await httpRequest(port, "POST", "/status");
    assert.equal(postRes.statusCode, 405);

    // 5. /catjam.webm supports HEAD, 206 byte range, and 416 invalid range
    const catHead = await httpRequest(port, "HEAD", "/catjam.webm");
    assert.equal(catHead.statusCode, 200);
    assert.equal(catHead.headers["accept-ranges"], "bytes");
    assert.equal(catHead.body.length, 0);
    assert.ok(Number(catHead.headers["content-length"]) > 16);

    const catRange = await httpRequest(port, "GET", "/catjam.webm", { Range: "bytes=0-15" });
    assert.equal(catRange.statusCode, 206);
    assert.equal(catRange.body.length, 16);
    assert.ok(catRange.headers["content-range"].startsWith("bytes 0-15/"));

    const catBadRange = await httpRequest(port, "GET", "/catjam.webm", { Range: "bytes=999999999-" });
    assert.equal(catBadRange.statusCode, 416);

    // 6. WebSocket upgrade rejects untrusted origin and accepts Spotify origin
    const wsKey = crypto.randomBytes(16).toString("base64");
    const badWs = await rawUpgradeRequest(port, {
      Upgrade: "websocket",
      Connection: "Upgrade",
      "Sec-WebSocket-Key": wsKey,
      "Sec-WebSocket-Version": "13",
      Origin: "https://evil.example"
    });
    assert.ok(badWs.startsWith("HTTP/1.1 403 Forbidden"));

    const okWs = await rawUpgradeRequest(port, {
      Upgrade: "websocket",
      Connection: "Upgrade",
      "Sec-WebSocket-Key": wsKey,
      "Sec-WebSocket-Version": "13",
      Origin: "https://xpui.app.spotify.com"
    });
    const expectedAccept = crypto.createHash("sha1").update(wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    assert.ok(okWs.startsWith("HTTP/1.1 101 Switching Protocols"));
    assert.ok(okWs.includes(`Sec-WebSocket-Accept: ${expectedAccept}`));

    // 7. Root dashboard (/), /health, /favicon.ico, and nosniff headers
    const rootRes = await httpRequest(port, "GET", "/");
    assert.equal(rootRes.statusCode, 200);
    assert.equal(rootRes.headers["x-content-type-options"], "nosniff");
    assert.ok(rootRes.headers["content-type"].includes("text/html"));
    assert.ok(rootRes.body.toString("utf8").includes("Spotify x Wallpaper Engine Sync"));

    const healthRes = await httpRequest(port, "GET", "/health");
    assert.equal(healthRes.statusCode, 200);
    assert.equal(healthRes.headers["cache-control"], "no-store");
    const healthJson = JSON.parse(healthRes.body.toString("utf8"));
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.port, port);

    const favRes = await httpRequest(port, "GET", "/favicon.ico");
    assert.equal(favRes.statusCode, 204);

    // 8. /status emits URLs matching actual bound port & honors WE_SYNC_CONFIG_PATH + WE_SYNC_DISABLE_HEAL
    const tmpCfgDir = fs.mkdtempSync(path.join(os.tmpdir(), "we_cfg_test_"));
    const prevCfg = process.env.WE_SYNC_CONFIG_PATH;
    const prevHeal = process.env.WE_SYNC_DISABLE_HEAL;
    try {
      const mockImg = path.join(tmpCfgDir, "mock_wp.png");
      fs.writeFileSync(mockImg, Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x49, 0x45, 0x4E, 0x44]));
      const mockCfg = path.join(tmpCfgDir, "config.json");
      fs.writeFileSync(mockCfg, JSON.stringify({
        testuser: { general: { wallpaperconfig: { selectedwallpapers: { Monitor0: { file: mockImg } } } } }
      }));
      process.env.WE_SYNC_CONFIG_PATH = mockCfg;
      process.env.WE_SYNC_DISABLE_HEAL = "1";

      const stRes = await httpRequest(port, "GET", "/status");
      assert.equal(stRes.statusCode, 200);
      const stJson = JSON.parse(stRes.body.toString("utf8"));
      assert.equal(stJson.port, port);
      assert.equal(stJson.mediaType, "image");
      assert.ok(stJson.mediaUrl.startsWith(`http://127.0.0.1:${port}/image/`));

      const dryHeal = await httpRequest(port, "GET", "/check-update?dryRun=1");
      assert.equal(dryHeal.statusCode, 200);
      const dryJson = JSON.parse(dryHeal.body.toString("utf8"));
      assert.equal(dryJson.status, "disabled");
      assert.equal(dryJson.dryRun, true);
    } finally {
      if (prevCfg === undefined) delete process.env.WE_SYNC_CONFIG_PATH;
      else process.env.WE_SYNC_CONFIG_PATH = prevCfg;
      if (prevHeal === undefined) delete process.env.WE_SYNC_DISABLE_HEAL;
      else process.env.WE_SYNC_DISABLE_HEAL = prevHeal;
      fs.rmSync(tmpCfgDir, { recursive: true, force: true });
    }
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      if (typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
    });
  }
});

test("parsePort validates bounds and dashboard HTML renders version safely", () => {
  assert.equal(parsePort("18989", 8989), 18989);
  assert.equal(parsePort("0", 8989), 0);
  assert.equal(parsePort("70000", 8989), 8989);
  assert.equal(parsePort("abc", 8989), 8989);
  assert.equal(parsePort("", 8989), 8989);
  const html = renderDashboardHtml("3.2.0<script>");
  assert.ok(html.includes("v3.2.0script"));
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("statusFetchInFlight"));
  assert.ok(html.includes("::-webkit-scrollbar-thumb"));
  for (const id of ["btnRefresh", "btnReconnect", "btnDryRun", "btnCopy"]) {
    assert.ok(html.includes(`id="${id}"`), `Missing dashboard control #${id}`);
  }
});

test("WebSocket live client tracks active clients in /health, /status, and initial WS push", async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  let socket = null;

  try {
    const wsKey = crypto.randomBytes(16).toString("base64");
    const handshakeAndFirstFrame = await new Promise((resolve, reject) => {
      socket = net.createConnection({ host: "127.0.0.1", port }, () => {
        socket.write([
          "GET / HTTP/1.1",
          `Host: 127.0.0.1:${port}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${wsKey}`,
          "Sec-WebSocket-Version: 13",
          "Origin: https://xpui.app.spotify.com",
          "",
          ""
        ].join("\r\n"));
      });

      let buf = Buffer.alloc(0);
      socket.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        const sepIdx = buf.indexOf("\r\n\r\n");
        if (sepIdx === -1) return;
        const frameBuf = buf.subarray(sepIdx + 4);
        if (frameBuf.length < 2) return;
        let payloadLen = frameBuf[1] & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (frameBuf.length < 4) return;
          payloadLen = frameBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (frameBuf.length < 10) return;
          payloadLen = Number(frameBuf.readBigUInt64BE(2));
          offset = 10;
        }
        if (frameBuf.length >= offset + payloadLen) {
          resolve({
            headers: buf.subarray(0, sepIdx).toString("latin1"),
            payload: JSON.parse(frameBuf.subarray(offset, offset + payloadLen).toString("utf8"))
          });
        }
      });
      socket.on("error", reject);
    });

    assert.ok(handshakeAndFirstFrame.headers.startsWith("HTTP/1.1 101 Switching Protocols"));
    assert.equal(handshakeAndFirstFrame.payload.port, port);
    assert.equal(handshakeAndFirstFrame.payload.clients, 1);

    const healthDuring = JSON.parse((await httpRequest(port, "GET", "/health")).body.toString("utf8"));
    assert.equal(healthDuring.clients, 1);
    const statusDuring = JSON.parse((await httpRequest(port, "GET", "/status")).body.toString("utf8"));
    assert.equal(statusDuring.clients, 1);

    await new Promise((resolve) => {
      socket.once("close", resolve);
      socket.end(Buffer.from([0x88, 0x00]));
    });
    socket = null;
    await new Promise((r) => setTimeout(r, 40));

    const healthAfter = JSON.parse((await httpRequest(port, "GET", "/health")).body.toString("utf8"));
    assert.equal(healthAfter.clients, 0);
  } finally {
    if (socket && !socket.destroyed) socket.destroy();
    await new Promise((resolve) => {
      server.close(resolve);
      if (typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
    });
  }
});

test("Client extension and theme regression guards (WS sync, 60fps visualizer, modal footer/reset CSS)", () => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  const weSyncJs = fs.readFileSync(path.join(repoRoot, "we-sync.js"), "utf8");
  const userCss = fs.readFileSync(path.join(repoRoot, "user.css"), "utf8");
  const catJamJs = fs.readFileSync(path.join(repoRoot, "cat-jam.js"), "utf8");

  assert.ok(weSyncJs.includes("updateConnectionStatus(getWsConnectionState())"), "Modal must sync live WS state on create/open");
  assert.ok(!weSyncJs.includes("1000 / 30"), "Visualizer should not regress to 30fps cap");
  assert.ok(!weSyncJs.includes("desynchronized: true"), "Avoid CEF transparent canvas desynchronized quirk");
  assert.ok(weSyncJs.includes("Xác nhận đặt lại?"), "2-step reset confirmation must be preserved");
  assert.ok(userCss.includes(".we-modal-footer"), "Modal footer CSS rule must exist");
  assert.ok(userCss.includes(".we-reset-btn.we-reset-armed"), "Armed reset button CSS must exist");
  assert.ok(userCss.includes('.main-nowPlayingBar-left [data-testid="now-playing-widget"]'), "Bottom-left track bar widget must stay transparent");
  assert.ok(catJamJs.includes("window._catJamStandaloneLoaded = true"), "cat-jam.js must declare standalone flag");
});

test("CSS custom properties (--we-*, --catjam-size) match between we-sync.js and user.css without body shadowing", () => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  const weSyncJs = fs.readFileSync(path.join(repoRoot, "we-sync.js"), "utf8");
  const userCss = fs.readFileSync(path.join(repoRoot, "user.css"), "utf8");

  // Extract all --we-* and --catjam-* CSS properties set by we-sync.js
  const jsVars = [...new Set([...weSyncJs.matchAll(/setProperty\(\s*["'](--(?:we|catjam)-[a-z0-9-]+)["']/g)].map((m) => m[1]))];
  assert.ok(jsVars.length >= 6, `Expected >=6 JS-driven CSS variables, found: ${jsVars.join(", ")}`);

  // Isolate the standalone :root { ... } block vs the body/#main/.Root/.encore-* block
  const firstRootMatch = userCss.match(/:root\s*\{([\s\S]*?)\}/);
  assert.ok(firstRootMatch, "user.css must contain a standalone :root { ... } block");
  const standaloneRootBody = firstRootMatch[1];

  const multiScopeMatch = userCss.match(/:root,\s*body,\s*#main[\s\S]*?\{([\s\S]*?)\}/);
  assert.ok(multiScopeMatch, "user.css must contain Encore/body transparency block");
  const multiScopeBody = multiScopeMatch[1];

  for (const cssVar of jsVars) {
    assert.ok(standaloneRootBody.includes(`${cssVar}:`), `user.css standalone :root must declare ${cssVar}`);
    assert.ok(!multiScopeBody.includes(`${cssVar}:`), `user.css body/#main/.Root/.encore-* must NOT shadow ${cssVar}`);
  }

  // Verify all 4 presets are wired in both JS and CSS
  for (const preset of ["pure", "contrast", "frosted", "cyberpunk"]) {
    assert.ok(userCss.includes(`:root[data-we-preset="${preset}"]`), `user.css missing preset block for ${preset}`);
  }
  assert.ok(weSyncJs.includes('root.setAttribute("data-we-preset"'), "we-sync.js must set data-we-preset on :root");

  // Verify compact Now Playing Bar & Right Sidebar About-the-artist anti-clipping guards
  assert.ok(userCss.includes(".Root__now-playing-bar"), "user.css must guard .Root__now-playing-bar");
  const npwStart = userCss.indexOf(".main-nowPlayingWidget-nowPlaying");
  const npwSection = userCss.slice(npwStart, userCss.indexOf(".main-trackInfo-name {", npwStart));
  assert.ok(npwSection.includes("flex: 0 1 auto !important"), "[data-testid=now-playing-widget] & trackInfo must shrink-wrap (flex: 0 1 auto)");
  assert.ok(npwSection.includes("min-width: 0 !important"), "trackInfo must not force inflated min-width");
  assert.ok(!npwSection.includes("min-width: 140px"), "trackInfo must not regress to min-width: 140px");

  // Verify About the artist uses overflow: visible + flex-shrink: 0
  const rhsStart = userCss.indexOf(".main-nowPlayingView-section,");
  const rhsSection = userCss.slice(rhsStart, userCss.indexOf(".main-nowPlayingView-aboutArtistV2Button", rhsStart));
  assert.ok(rhsSection.includes("overflow: visible !important"), "Right sidebar cards must use overflow: visible to prevent Flexbox collapse");
  assert.ok(rhsSection.includes("flex-shrink: 0 !important"), "Right sidebar cards must set flex-shrink: 0");

  // Verify Cat-Jam hidden toggle + 60px size support + Visualizer z-index + Dynamic Color spotify:image normalization
  assert.ok(userCss.includes("html.we-catjam-hidden #catjam-webm"), "user.css must hide Cat-Jam via html.we-catjam-hidden");
  assert.ok(!userCss.includes("max-height: 48px !important"), "Cat-Jam max-height must not clamp 60px slider");
  assert.ok(userCss.includes("div[role=\"dialog\"]:not(#we-settings-modal) div:not([class*=\"progressBar\"])"), "Dialog transparent reset must exclude #we-settings-modal");
  assert.ok(weSyncJs.includes('trimmed.startsWith("spotify:image:")'), "DynamicColorExtractor must normalize spotify:image: URIs to HTTPS CDN");
  assert.ok(weSyncJs.includes('data-vis-type="bars"') && weSyncJs.includes('data-vis-type="pulse"'), "Visualizer Tab 2 must provide style switcher");
});
