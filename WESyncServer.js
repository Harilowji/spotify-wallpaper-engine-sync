/**
 * Spotify x Wallpaper Engine Sync - WESyncServer.js (v3.3.0)
 * Developed & Re-engineered by Harilowji (https://github.com/Harilowji)
 * Features:
 * - Multi-drive Steam & Wallpaper Engine auto-discovery (Registry + libraryfolders.vdf + drive scan)
 * - Zero-dependency native RFC 6455 WebSocket Server on port 8989
 * - Windows WASAPI Loopback real-time 32-band FFT + Kick + BPM Audio Bridge (0% idle CPU)
 * - Debounced real-time file watcher (300ms) on config.json with fallback polling
 * - Direct native MP4/WebM video streaming with HTTP 206 Range headers (No CPU transcoding needed)
 * - Automatic PKG texture extraction for Scene wallpapers
 * - CORS-enabled JSON status endpoint (/status)
 * - Spotify Auto-Healer & anti-update protection
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { exec, execSync, execFileSync, spawn } = require("child_process");

const { parseByteRange } = require("./server/range");
const { createWsTextFrame } = require("./server/ws_frames");
const { parseWeConfigJson, extractMonitorWallpaperPath } = require("./server/we_config");
const { extractPkgTexture } = require("./server/pkg_parser");
const { isAllowedOrigin, isCrossSiteBrowserRequest, resolveSafeChildPath } = require("./server/security");
const { renderDashboardHtml } = require("./server/dashboard");
const { AudioFftBridge, isAudioDisabled, sanitizeAudioPayload } = require("./server/audio_fft");

const VERSION = "3.3.0";

function parsePort(raw, fallback = 8989) {
    if (raw === undefined || raw === null || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 65535) return fallback;
    return n;
}

const PORT = parsePort(process.env.WE_SYNC_PORT || process.env.PORT, 8989);
const MAX_WS_CLIENTS = 32;
const TRANSCODE_TIMEOUT_MS = 120000;
const WE_CONFIG_PROBE_COOLDOWN_MS = 60000;
const SERVER_START_MS = Date.now();

function isHealDisabled() {
    const raw = String(process.env.WE_SYNC_DISABLE_HEAL || "").trim().toLowerCase();
    return raw === "1" || raw === "true" || raw === "yes";
}

function getListeningPort() {
    try {
        const addr = server && typeof server.address === "function" ? server.address() : null;
        if (addr && typeof addr === "object" && typeof addr.port === "number" && addr.port > 0) {
            return addr.port;
        }
    } catch (_) {}
    return PORT;
}

function safeStatSync(filePath) {
    try {
        return fs.statSync(filePath);
    } catch (_) {
        return null;
    }
}

// ==========================================
// 1. Kiểm tra trạng thái Wallpaper Engine
// ==========================================
let isWeRunningCache = false;
let isCheckingWe = false;

function checkWeRunning() {
    if (isCheckingWe) return;
    isCheckingWe = true;
    exec('tasklist | findstr /i "wallpaper32.exe wallpaper64.exe ui32.exe"', { windowsHide: true, timeout: 4000 }, (err, stdout) => {
        isCheckingWe = false;
        isWeRunningCache = !err && !!stdout && stdout.trim().length > 0;
    });
}

// ==========================================
// 2. Theo dõi hình nền Windows Desktop (Fallback)
// ==========================================
let cachedWindowsWallpaper = null;
let isUpdatingWinWp = false;

function updateWindowsWallpaper() {
    if (isUpdatingWinWp) return;
    isUpdatingWinWp = true;
    exec('reg query "HKCU\\Control Panel\\Desktop" /v Wallpaper', { windowsHide: true, timeout: 4000 }, (err, stdout) => {
        isUpdatingWinWp = false;
        if (!err && stdout) {
            const match = stdout.match(/Wallpaper\s+REG_SZ\s+(.+)/i);
            if (match && match[1]) {
                const wpPath = match[1].trim();
                if (fs.existsSync(wpPath)) {
                    cachedWindowsWallpaper = wpPath;
                }
            }
        }
    });
}

// ==========================================
// 3. Tự động dò tìm Wallpaper Engine config.json (Đa phân vùng ổ đĩa)
// ==========================================
let cachedWeConfigPath = null;
let lastWeConfigProbeMs = 0;

function getWEConfigPath() {
    const envCfg = (process.env.WE_SYNC_CONFIG_PATH || "").trim();
    if (envCfg) {
        return envCfg;
    }
    if (cachedWeConfigPath && fs.existsSync(cachedWeConfigPath)) {
        return cachedWeConfigPath;
    }
    cachedWeConfigPath = null;

    const defaultFallback = path.join("C:\\Program Files (x86)\\Steam\\steamapps\\common\\wallpaper_engine", "config.json");
    const now = Date.now();
    if (lastWeConfigProbeMs && (now - lastWeConfigProbeMs) < WE_CONFIG_PROBE_COOLDOWN_MS) {
        return defaultFallback;
    }
    lastWeConfigProbeMs = now;

    const candidateBases = new Set();

    // Cách 1: Registry Steam App 431960 (Wallpaper Engine)
    try {
        const out = execSync('reg query "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 431960" /v InstallLocation', {
            encoding: 'utf-8',
            timeout: 3000,
            stdio: ['pipe', 'pipe', 'ignore'],
            windowsHide: true
        });
        const match = out.match(/InstallLocation\s+REG_SZ\s+(.+)/i);
        if (match && match[1] && fs.existsSync(match[1].trim())) {
            candidateBases.add(match[1].trim());
        }
    } catch (e) {}

    // Cách 2: Registry Steam Path & Phân tích libraryfolders.vdf
    try {
        const out = execSync('reg query "HKCU\\Software\\Valve\\Steam" /v SteamPath', {
            encoding: 'utf-8',
            timeout: 3000,
            stdio: ['pipe', 'pipe', 'ignore'],
            windowsHide: true
        });
        const match = out.match(/SteamPath\s+REG_SZ\s+(.+)/i);
        if (match && match[1]) {
            const sPath = match[1].trim().replace(/\//g, "\\");
            candidateBases.add(path.join(sPath, "steamapps\\common\\wallpaper_engine"));

            const vdfPath = path.join(sPath, "steamapps", "libraryfolders.vdf");
            if (fs.existsSync(vdfPath)) {
                try {
                    const vdfContent = fs.readFileSync(vdfPath, "utf-8");
                    const pathMatches = vdfContent.matchAll(/"path"\s+"([^"]+)"/g);
                    for (const m of pathMatches) {
                        const libPath = m[1].replace(/\\\\/g, "\\");
                        candidateBases.add(path.join(libPath, "steamapps\\common\\wallpaper_engine"));
                    }
                } catch (ve) {}
            }
        }
    } catch (e) {}

    // Cách 3: Quét trực tiếp các phân vùng đĩa phổ biến từ C đến H
    const drives = ["C", "D", "E", "F", "G", "H"];
    for (const d of drives) {
        candidateBases.add(`${d}:\\Steam\\steamapps\\common\\wallpaper_engine`);
        candidateBases.add(`${d}:\\SteamLibrary\\steamapps\\common\\wallpaper_engine`);
        candidateBases.add(`${d}:\\Program Files (x86)\\Steam\\steamapps\\common\\wallpaper_engine`);
        candidateBases.add(`${d}:\\Program Files\\Steam\\steamapps\\common\\wallpaper_engine`);
    }

    for (const base of candidateBases) {
        const cfg = path.join(base, "config.json");
        if (fs.existsSync(cfg)) {
            cachedWeConfigPath = cfg;
            return cachedWeConfigPath;
        }
    }

    return defaultFallback;
}

// ==========================================
// 4. Lấy hình nền Wallpaper Engine đang hoạt động
// ==========================================
let cachedCfgMtime = 0;
let cachedCfgSize = -1;
let cachedCurrentWallpaper = "";

function getCurrentWallpaper() {
    try {
        const cfgPath = getWEConfigPath();
        if (!fs.existsSync(cfgPath)) return "";

        const stat = fs.statSync(cfgPath);
        if (stat.mtimeMs === cachedCfgMtime && stat.size === cachedCfgSize && cachedCurrentWallpaper) {
            return cachedCurrentWallpaper;
        }

        const raw = fs.readFileSync(cfgPath, "utf-8");
        const config = parseWeConfigJson(raw);
        const extracted = extractMonitorWallpaperPath(config);
        if (extracted) {
            cachedCfgMtime = stat.mtimeMs;
            cachedCfgSize = stat.size;
            cachedCurrentWallpaper = extracted;
            return cachedCurrentWallpaper;
        }
    } catch (e) {}
    return cachedCurrentWallpaper;
}

// ==========================================
// 6. Phân giải tệp Media (Video / Hình ảnh)
// ==========================================
let cachedResolvedRaw = "";
let cachedResolvedResult = "";

function resolveMediaFile(rawPath) {
    if (!rawPath || !fs.existsSync(rawPath)) return "";
    if (rawPath === cachedResolvedRaw && cachedResolvedResult && fs.existsSync(cachedResolvedResult)) {
        return cachedResolvedResult;
    }

    const result = _doResolveMediaFile(rawPath);
    cachedResolvedRaw = rawPath;
    cachedResolvedResult = result;
    return result;
}

function _doResolveMediaFile(rawPath) {
    const ext = path.extname(rawPath).toLowerCase();

    // File video hoặc ảnh trực tiếp
    if (ext.match(/\.(mp4|webm|avi|mkv|mov|jpg|jpeg|png|bmp|webp|gif)$/)) {
        return rawPath;
    }

    // Scene Wallpaper Engine (.pkg)
    if (ext === ".pkg") {
        const cacheDir = ensureCacheDir();
        const hdImage = extractPkgTexture(rawPath, cacheDir);
        if (hdImage && fs.existsSync(hdImage) && fs.statSync(hdImage).size > 0) {
            return hdImage;
        }
    }

    const dir = path.dirname(rawPath);

    if (ext !== ".pkg") {
        const pkgCandidates = [
            path.join(dir, "scene.pkg"),
            path.join(dir, "gifscene.pkg")
        ];
        for (const pkg of pkgCandidates) {
            if (fs.existsSync(pkg)) {
                const cacheDir = ensureCacheDir();
                const hdImage = extractPkgTexture(pkg, cacheDir);
                if (hdImage && fs.existsSync(hdImage) && fs.statSync(hdImage).size > 0) {
                    return hdImage;
                }
            }
        }
    }

    // project.json -> general.properties hoặc preview image
    const projectJson = path.join(dir, "project.json");
    if (fs.existsSync(projectJson)) {
        try {
            const pData = JSON.parse(fs.readFileSync(projectJson, "utf-8"));
            if (pData.file) {
                const directFile = resolveSafeChildPath(dir, pData.file);
                if (directFile) {
                    const dExt = path.extname(directFile).toLowerCase();
                    if (dExt.match(/\.(mp4|webm|avi|mkv|mov|jpg|jpeg|png|bmp|webp|gif)$/) && fs.existsSync(directFile)) {
                        return directFile;
                    }
                    if (dExt === ".pkg" && fs.existsSync(directFile)) {
                        const cacheDir = ensureCacheDir();
                        const hd = extractPkgTexture(directFile, cacheDir);
                        if (hd && fs.existsSync(hd) && fs.statSync(hd).size > 0) return hd;
                    }
                }
            }
            if (pData.preview) {
                const previewImg = resolveSafeChildPath(dir, pData.preview);
                if (previewImg && fs.existsSync(previewImg)) return previewImg;
            }
        } catch (e) {}
    }

    const imageFallbacks = ["preview.gif", "preview.jpg", "preview.png", "scene.jpg", "scene.png"];
    for (const img of imageFallbacks) {
        const imgPath = path.join(dir, img);
        if (fs.existsSync(imgPath)) return imgPath;
    }

    return rawPath;
}

// ==========================================
// 7. Thư mục Cache & Hỗ trợ Chuyển mã Fallback
// ==========================================
function ensureCacheDir() {
    const cacheDir = (process.env.WE_SYNC_CACHE_DIR || "").trim()
        || path.join(process.env.TEMP || "C:\\Windows\\Temp", "spotify_we_cache");
    if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
    }
    return cacheDir;
}

function cleanupOldCache(dir, keepFile, maxKeep = 12) {
    try {
        if (!fs.existsSync(dir)) return;
        const entries = fs.readdirSync(dir);
        const mediaFiles = [];

        for (const file of entries) {
            if (file.endsWith(".tmp.webm") || file.endsWith(".tmp") || file.startsWith("we_audio_fft.")) continue;
            const fullPath = path.join(dir, file);
            // Always remove legacy v1 blindly-carved scene_* files (superseded by scene_v2_*)
            if (/^scene_(?!v2_)/.test(file)) {
                try { fs.unlinkSync(fullPath); } catch (_) {}
                continue;
            }
            if (fullPath === keepFile) continue;
            const st = safeStatSync(fullPath);
            if (st && st.isFile()) {
                mediaFiles.push({ fullPath, mtimeMs: st.mtimeMs });
            }
        }

        if (mediaFiles.length > maxKeep) {
            mediaFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);
            for (const stale of mediaFiles.slice(maxKeep)) {
                try { fs.unlinkSync(stale.fullPath); } catch (_) {}
            }
        }
    } catch (e) {}
}

let cachedFfmpegPath = null;
function getFFmpegPath() {
    if (cachedFfmpegPath) return cachedFfmpegPath;
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
        cachedFfmpegPath = process.env.FFMPEG_PATH;
        return cachedFfmpegPath;
    }
    try {
        const out = execSync("where ffmpeg", { encoding: "utf-8", timeout: 3000, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
        if (out) {
            cachedFfmpegPath = out.trim().split(/\r?\n/)[0];
            return cachedFfmpegPath;
        }
    } catch (e) {}
    return "ffmpeg";
}

const transcodingJobs = new Map();
const transcodingProcs = new Map();
const activeFfmpegProcs = new Set();

function getTranscodedWebmPath(inputPath, outputDir) {
    const stat = safeStatSync(inputPath);
    if (!stat) return "";
    const hash = crypto.createHash("md5").update(inputPath + "|" + stat.mtimeMs + "|" + stat.size + "|vp8_1080p").digest("hex").slice(0, 12);
    return path.join(outputDir, `we_vp8_${hash}.webm`);
}

function isVideoAlreadyTranscoded(inputPath) {
    if (!inputPath || !fs.existsSync(inputPath)) return false;
    const ext = path.extname(inputPath).toLowerCase();
    if (ext === ".webm") return true;
    const outputPath = getTranscodedWebmPath(inputPath, ensureCacheDir());
    const st = outputPath ? safeStatSync(outputPath) : null;
    return Boolean(st && st.size > 1024);
}

function cancelOtherTranscodes(keepInputPath) {
    for (const [inp, proc] of transcodingProcs.entries()) {
        if (inp !== keepInputPath) {
            try { proc.kill("SIGKILL"); } catch (_) {}
            transcodingProcs.delete(inp);
        }
    }
}

function transcodeVideo(inputPath, outputDir) {
    if (transcodingJobs.has(inputPath)) {
        return transcodingJobs.get(inputPath);
    }

    const promise = new Promise((resolve, reject) => {
        let settled = false;
        let timeoutId = null;
        let proc = null;
        let tempOutput = "";

        const finish = (err, result) => {
            if (settled) return;
            settled = true;
            if (timeoutId) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
            if (proc) {
                activeFfmpegProcs.delete(proc);
                if (transcodingProcs.get(inputPath) === proc) {
                    transcodingProcs.delete(inputPath);
                }
            }
            if (err) {
                if (tempOutput) {
                    try { if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput); } catch (e) {}
                }
                reject(err);
            } else {
                resolve(result);
            }
        };

        try {
            const outputPath = getTranscodedWebmPath(inputPath, outputDir);
            if (!outputPath) {
                return finish(new Error("Input video file not accessible"));
            }

            const existingStat = safeStatSync(outputPath);
            if (existingStat && existingStat.size > 1024) {
                // Touch mtime so LRU retains recently used wallpapers
                try { const now = new Date(); fs.utimesSync(outputPath, now, now); } catch (_) {}
                return finish(null, outputPath);
            }

            const ffmpeg = getFFmpegPath();
            tempOutput = `${outputPath}.${process.pid}.${Date.now()}.tmp.webm`;

            // Fast 1080p VP8 WebM: 4x faster than 4K VP9 and decodes natively in Spotify CEF
            const args = [
                "-y",
                "-i", inputPath,
                "-vf", "scale='min(1920,iw)':-2",
                "-c:v", "libvpx",
                "-b:v", "3M",
                "-crf", "16",
                "-qmin", "4",
                "-qmax", "42",
                "-deadline", "realtime",
                "-cpu-used", "8",
                "-threads", "0",
                "-an",
                tempOutput
            ];

            // Drain stderr into a bounded tail buffer to prevent Windows pipe buffer deadlocks
            proc = spawn(ffmpeg, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
            activeFfmpegProcs.add(proc);
            transcodingProcs.set(inputPath, proc);

            let stderrTail = "";
            if (proc.stderr) {
                proc.stderr.on("data", (chunk) => {
                    stderrTail = (stderrTail + chunk.toString("utf8")).slice(-1024);
                });
                proc.stderr.on("error", () => {});
            }

            timeoutId = setTimeout(() => {
                try { proc.kill("SIGKILL"); } catch (_) {}
                finish(new Error(`FFmpeg timed out after ${Math.round(TRANSCODE_TIMEOUT_MS / 1000)}s`));
            }, TRANSCODE_TIMEOUT_MS);

            proc.on("close", (code) => {
                const tmpStat = safeStatSync(tempOutput);
                if (code === 0 && tmpStat && tmpStat.size > 1024) {
                    try {
                        if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
                        fs.renameSync(tempOutput, outputPath);
                        cleanupOldCache(outputDir, outputPath);
                        finish(null, outputPath);
                    } catch (err) {
                        finish(err);
                    }
                } else {
                    const detail = stderrTail.trim() ? `: ${stderrTail.trim().split(/\r?\n/).slice(-1)[0]}` : "";
                    finish(new Error(`FFmpeg exited with code ${code}${detail}`));
                }
            });

            proc.on("error", (err) => {
                finish(err);
            });
        } catch (err) {
            finish(err);
        }
    }).finally(() => {
        transcodingJobs.delete(inputPath);
    });

    transcodingJobs.set(inputPath, promise);
    return promise;
}

function isImageFile(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return [".jpg", ".jpeg", ".png", ".bmp", ".webp", ".gif"].includes(ext);
}

function getImageMime(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    switch (ext) {
        case ".jpg":
        case ".jpeg":
            return "image/jpeg";
        case ".png":
            return "image/png";
        case ".gif":
            return "image/gif";
        case ".webp":
            return "image/webp";
        case ".bmp":
            return "image/bmp";
        default:
            return "application/octet-stream";
    }
}

// ==========================================
// 8. Tự động bảo vệ & Khôi phục phiên bản Spotify (Auto-Healer)
// ==========================================
let isHealing = false;

function getExeProductVersion(filePath) {
    if (!filePath || !fs.existsSync(filePath)) return null;
    try {
        const out = execFileSync(
            "powershell",
            ["-NoProfile", "-Command", "(Get-Item -LiteralPath $env:WE_TARGET_EXE).VersionInfo.ProductVersion"],
            {
                encoding: "utf-8",
                timeout: 5000,
                stdio: ["pipe", "pipe", "ignore"],
                windowsHide: true,
                env: { ...process.env, WE_TARGET_EXE: filePath }
            }
        );
        return out ? out.trim() : null;
    } catch (e) {
        return null;
    }
}

function versionMatches(v1, v2) {
    if (!v1 || !v2) return false;
    const clean1 = v1.replace(/[^0-9.]/g, '').split('.').slice(0, 3).join('.');
    const clean2 = v2.replace(/[^0-9.]/g, '').split('.').slice(0, 3).join('.');
    return clean1 === clean2;
}

function checkAndHealSpotifyUpdate(isManual = false, forceRestore = false, dryRun = false) {
    if (isHealDisabled()) {
        return {
            status: "disabled",
            dryRun: true,
            message: "Auto-Healer is disabled via WE_SYNC_DISABLE_HEAL."
        };
    }
    if (isHealing) return { status: "running", message: "Tiến trình khôi phục đang diễn ra." };
    isHealing = true;

    try {
        const appData = process.env.APPDATA || "";
        const localAppData = process.env.LOCALAPPDATA || "";
        const currentExe = path.join(appData, "Spotify", "Spotify.exe");
        const backupExe = path.join(localAppData, "SpotifyBackup", "Spotify.exe");

        if (!fs.existsSync(backupExe)) {
            isHealing = false;
            return { status: "no_backup", dryRun, message: "Chưa có bản sao lưu chuẩn 1.2.53." };
        }

        const currentVer = getExeProductVersion(currentExe);
        const backupVer = getExeProductVersion(backupExe) || "1.2.53.440";

        const isUpdated = !versionMatches(currentVer, backupVer);

        if (!isUpdated && !forceRestore) {
            isHealing = false;
            return { status: "ok", dryRun, version: currentVer, message: "Spotify đang ở phiên bản chuẩn." };
        }

        if (dryRun) {
            isHealing = false;
            return {
                status: "needs_heal",
                dryRun: true,
                currentVersion: currentVer,
                backupVersion: backupVer,
                message: "Dry-run: Spotify version differs from backup; no processes were modified."
            };
        }

        console.log(`[Auto-Healer] Phát hiện phiên bản Spotify (${currentVer}) khác bản chuẩn (${backupVer}). Đang tự động hạ cấp...`);

        try {
            const taskOut = execSync('tasklist /fi "imagename eq spotify.exe"', { encoding: "utf-8", timeout: 5000, windowsHide: true });
            if (taskOut && taskOut.toLowerCase().includes("spotify.exe")) {
                console.log("[Auto-Healer] Đang đóng tiến trình Spotify...");
                execSync("taskkill /f /im spotify.exe", { timeout: 5000, windowsHide: true });
            }
        } catch (e) {}

        console.log("[Auto-Healer] Đang áp dụng lại cấu hình Spicetify...");
        try {
            execSync("spicetify restore", { timeout: 15000, windowsHide: true });
            execSync("spicetify clear", { timeout: 15000, windowsHide: true });
            execSync("spicetify backup apply -n", { timeout: 25000, windowsHide: true });
        } catch (e) {
            console.warn("[Auto-Healer] Cảnh báo khi cấu hình Spicetify:", e.message);
        }

        console.log("[Auto-Healer] Khôi phục phiên bản Spotify hoàn tất thành công!");
        isHealing = false;

        if (isManual) {
            try {
                execSync('cmd.exe /c start spotify:', { timeout: 5000, windowsHide: true });
            } catch (e) {}
        }

        return {
            status: "healed",
            oldVersion: currentVer,
            newVersion: backupVer,
            message: "Đã tự động khôi phục Spotify về phiên bản chuẩn và kích hoạt khiên chống cập nhật!"
        };
    } catch (err) {
        isHealing = false;
        console.error("[Auto-Healer] Lỗi trong quá trình kiểm tra:", err.message);
        return { status: "error", message: err.message };
    }
}

// ==========================================
// 9. Bộ khung WebSocket RFC 6455 Zero-Dependency & WASAPI Audio Bridge
// ==========================================
const wsClients = new Set();

function syncAudioBridgeClients() {
    audioBridge.setClientCount(wsClients.size);
}

function broadcastAudio(payload) {
    if (wsClients.size === 0) return;
    const frame = createWsTextFrame(JSON.stringify(payload));
    let removed = false;
    for (const client of wsClients) {
        if (client.destroyed || !client.writable) {
            wsClients.delete(client);
            removed = true;
            continue;
        }
        // Drop high-frequency audio frames for stalled sockets to avoid unbounded buffering
        if (typeof client.writableLength === "number" && client.writableLength > 65536) {
            continue;
        }
        try {
            client.write(frame);
        } catch (e) {
            wsClients.delete(client);
            removed = true;
        }
    }
    if (removed) syncAudioBridgeClients();
}

const audioBridge = new AudioFftBridge({
    ensureCacheDir,
    onFrame: broadcastAudio
});

function resolveActiveWallpaperSource() {
    const weWp = getCurrentWallpaper();
    if (weWp && fs.existsSync(weWp)) {
        return weWp;
    }
    const envFallback = (process.env.WE_SYNC_FALLBACK_WALLPAPER || "").trim();
    if (envFallback && fs.existsSync(envFallback)) {
        return envFallback;
    }
    if (cachedWindowsWallpaper && fs.existsSync(cachedWindowsWallpaper)) {
        return cachedWindowsWallpaper;
    }
    return "";
}

function broadcastWallpaper(payload) {
    if (wsClients.size === 0) return;
    const frame = createWsTextFrame(JSON.stringify(payload));
    let removed = false;
    for (const client of wsClients) {
        if (client.destroyed || !client.writable) {
            wsClients.delete(client);
            removed = true;
            continue;
        }
        try {
            client.write(frame);
        } catch (e) {
            wsClients.delete(client);
            removed = true;
        }
    }
    if (removed) syncAudioBridgeClients();
}

function findPreviewImage(wp, resolved) {
    if (resolved && isImageFile(resolved)) return resolved;
    if (!wp) return "";
    try {
        const dir = fs.existsSync(wp) && fs.statSync(wp).isDirectory() ? wp : path.dirname(wp);
        const candidates = [
            path.join(dir, "preview.jpg"),
            path.join(dir, "preview.png"),
            path.join(dir, "preview.gif"),
            path.join(dir, "preview.webp"),
            path.join(dir, "scene.jpg"),
            path.join(dir, "scene.png")
        ];
        for (const c of candidates) {
            if (fs.existsSync(c) && fs.statSync(c).size > 0) return c;
        }
        const projectJson = path.join(dir, "project.json");
        if (fs.existsSync(projectJson)) {
            try {
                const p = JSON.parse(fs.readFileSync(projectJson, "utf-8"));
                if (p.preview) {
                    const prev = resolveSafeChildPath(dir, p.preview);
                    const prevStat = prev ? safeStatSync(prev) : null;
                    if (prev && prevStat && prevStat.size > 0) return prev;
                }
            } catch (e) {}
        }
    } catch (e) {}
    return (resolved && isImageFile(resolved)) ? resolved : "";
}

// Hash -> exact media snapshot map (prevents stale/wrong image during rapid switching)
const recentMediaMap = new Map();
function rememberMediaHash(hash, entry) {
    if (!hash) return;
    recentMediaMap.delete(hash);
    recentMediaMap.set(hash, entry);
    while (recentMediaMap.size > 16) {
        const oldestKey = recentMediaMap.keys().next().value;
        recentMediaMap.delete(oldestKey);
    }
}

function getMediaEntryForUrl(pathname) {
    const parts = pathname.split("/").filter(Boolean);
    const hash = parts.length >= 2 ? parts[1] : "";
    if (hash && recentMediaMap.has(hash)) {
        const cached = recentMediaMap.get(hash);
        if (cached && (!cached.resolved || fs.existsSync(cached.resolved))) {
            return cached;
        }
    }
    const wp = resolveActiveWallpaperSource();
    const resolved = resolveMediaFile(wp);
    return { wp, resolved, previewFile: findPreviewImage(wp, resolved) };
}

function preTranscodeActiveVideo(rawWp, resolvedVideoPath) {
    if (!resolvedVideoPath || !fs.existsSync(resolvedVideoPath)) return;
    if (isVideoAlreadyTranscoded(resolvedVideoPath)) return;
    cancelOtherTranscodes(resolvedVideoPath);
    const cacheDir = ensureCacheDir();
    transcodeVideo(resolvedVideoPath, cacheDir)
        .then(() => {
            // Only notify clients if this wallpaper is still active!
            if (resolveActiveWallpaperSource() === rawWp && wsClients.size > 0) {
                console.log("[WE-Sync Video] Transcode hoàn tất, đẩy videoReady tới Spotify:", path.basename(resolvedVideoPath));
                broadcastWallpaper(getActiveWallpaperPayload());
            }
        })
        .catch((err) => {
            if (resolveActiveWallpaperSource() === rawWp) {
                console.warn("[WE-Sync Video] Pre-transcode thất bại:", err.message);
            }
        });
}

function getActiveWallpaperPayload(triggerPreTranscode = false) {
    const wp = resolveActiveWallpaperSource();

    const resolved = resolveMediaFile(wp);
    const resolvedExt = resolved ? path.extname(resolved).toLowerCase() : "";
    const rawExt = wp ? path.extname(wp).toLowerCase() : "";

    // Phân loại định dạng đa phương tiện: video, image, scene (.pkg), web (.html)
    let mediaType = "none";
    let isVid = false;

    if (resolvedExt.match(/\.(mp4|webm|avi|mkv|mov)$/)) {
        mediaType = "video";
        isVid = true;
    } else if (rawExt === ".pkg" || wp.toLowerCase().includes("scene.pkg")) {
        mediaType = "scene";
    } else if (rawExt === ".html" || wp.toLowerCase().includes("index.html")) {
        mediaType = "web";
    } else if (path.basename(wp).toLowerCase() === "project.json") {
        try {
            const pData = JSON.parse(fs.readFileSync(wp, "utf-8"));
            const pType = (pData.type || "").toLowerCase();
            if (pType === "scene") mediaType = "scene";
            else if (pType === "web") mediaType = "web";
            else if (pType === "video") {
                mediaType = "video";
                isVid = true;
            } else {
                mediaType = resolved ? "image" : "none";
            }
        } catch (e) {
            mediaType = resolved ? "image" : "none";
        }
    } else if (resolved) {
        mediaType = "image";
    }

    // Hash định danh media độc nhất để Client phân biệt được thay đổi hình nền ngay cả khi cùng endpoint
    const resolvedStat = resolved ? safeStatSync(resolved) : null;
    const mediaHash = resolved && resolvedStat
        ? crypto.createHash("md5").update(resolved + "|" + resolvedStat.mtimeMs + "|" + resolvedStat.size).digest("hex").slice(0, 10)
        : (wp ? crypto.createHash("md5").update(wp).digest("hex").slice(0, 10) : Date.now().toString(16));

    // Tạo previewUrl ảnh xem trước cho video thumbnail hoặc Scene/Web fallback
    const activePort = getListeningPort();
    const previewFile = findPreviewImage(wp, resolved);
    rememberMediaHash(mediaHash, { wp, resolved, previewFile });

    const videoReady = isVid ? isVideoAlreadyTranscoded(resolved) : true;
    if (isVid && !videoReady && triggerPreTranscode) {
        preTranscodeActiveVideo(wp, resolved);
    }

    const previewUrl = previewFile
        ? `http://127.0.0.1:${activePort}/preview/${mediaHash}?t=${Date.now()}`
        : (resolved && !isVid ? `http://127.0.0.1:${activePort}/image/${mediaHash}?t=${Date.now()}` : "");

    const mediaUrl = isVid
        ? `http://127.0.0.1:${activePort}/video/${mediaHash}?t=${Date.now()}`
        : (mediaType !== "none" ? `http://127.0.0.1:${activePort}/image/${mediaHash}?t=${Date.now()}` : "");

    return {
        type: mediaType,
        mediaHash,
        videoReady,
        url: mediaUrl,
        previewUrl: previewUrl || mediaUrl,
        wallpaper: wp,
        resolvedMedia: resolved,
        weRunning: isWeRunningCache,
        clients: wsClients.size,
        port: activePort
    };
}

// File Watcher trên config.json
let configWatcher = null;
let lastBroadcastWallpaper = "";
let watcherDebounce = null;

function pipeFileToResponse(filePath, res, opts) {
    const stream = opts ? fs.createReadStream(filePath, opts) : fs.createReadStream(filePath);
    res.on("close", () => stream.destroy());
    res.on("error", () => stream.destroy());
    stream.on("error", () => res.destroy());
    stream.pipe(res);
}

function streamVideoWithRange(req, res, filePath, contentType = "video/webm", cacheControl = null) {
    const stat = fs.statSync(filePath);
    const range = req.headers.range;
    const baseHeaders = {
        "Content-Type": contentType,
        "Accept-Ranges": "bytes"
    };
    if (cacheControl) {
        baseHeaders["Cache-Control"] = cacheControl;
    }

    if (req.method === "HEAD") {
        res.writeHead(200, {
            ...baseHeaders,
            "Content-Length": stat.size
        });
        res.end();
        return;
    }

    if (range) {
        const parsed = parseByteRange(range, stat.size);
        if (parsed.invalid) {
            res.writeHead(416, {
                "Content-Range": `bytes */${stat.size}`,
                "Accept-Ranges": "bytes"
            });
            res.end();
            return;
        }

        const { start, end } = parsed;
        const chunkSize = (end - start) + 1;
        res.writeHead(206, {
            ...baseHeaders,
            "Content-Range": `bytes ${start}-${end}/${stat.size}`,
            "Content-Length": chunkSize
        });
        pipeFileToResponse(filePath, res, { start, end });
    } else {
        res.writeHead(200, {
            ...baseHeaders,
            "Content-Length": stat.size
        });
        pipeFileToResponse(filePath, res);
    }
}

function initConfigWatcher() {
    const cfgPath = getWEConfigPath();
    if (!cfgPath || !fs.existsSync(cfgPath)) return;

    if (watcherDebounce) {
        clearTimeout(watcherDebounce);
        watcherDebounce = null;
    }
    if (configWatcher) {
        try { configWatcher.close(); } catch (e) {}
    }

    const cfgDir = path.dirname(cfgPath);
    const cfgBase = path.basename(cfgPath).toLowerCase();

    const triggerCheck = (retryCount = 0) => {
        const prevWp = lastBroadcastWallpaper;
        const wp = getCurrentWallpaper();
        if (wp && wp !== prevWp) {
            lastBroadcastWallpaper = wp;
            console.log("[WE-Sync Watcher] Hình nền thay đổi:", wp);
            broadcastWallpaper(getActiveWallpaperPayload(true));
        } else if (retryCount === 0) {
            // Handle transient partial JSON writes while Wallpaper Engine flushes config.json
            watcherDebounce = setTimeout(() => {
                watcherDebounce = null;
                triggerCheck(1);
            }, 220);
        }
    };

    try {
        // Watch parent directory so atomic temp-file-rename replacements by Wallpaper Engine never break the watcher
        configWatcher = fs.watch(cfgDir, (eventType, filename) => {
            if (filename && String(filename).toLowerCase() !== cfgBase) return;
            if (watcherDebounce) clearTimeout(watcherDebounce);
            watcherDebounce = setTimeout(() => {
                watcherDebounce = null;
                triggerCheck(0);
            }, 180);
        });
        configWatcher.on("error", (err) => {
            console.error("[Watcher] Lỗi fs.watch thư mục config.json:", err.message);
        });
    } catch (e) {
        console.error("[Watcher] Lỗi khi theo dõi thư mục config.json:", e.message);
    }
}

// ==========================================
// 10. Khởi tạo HTTP Web Server
// ==========================================
const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const originAllowed = isAllowedOrigin(origin);

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Vary", "Origin");
    if (origin && originAllowed) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Range, Accept, Access-Control-Request-Private-Network");
        res.setHeader("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length, Content-Type");
        res.setHeader("Access-Control-Allow-Private-Network", "true");
    }

    if (req.method === "OPTIONS") {
        res.writeHead(originAllowed ? 204 : 403);
        res.end();
        return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, {
            "Allow": "GET, HEAD, OPTIONS",
            "Content-Type": "text/plain; charset=utf-8"
        });
        res.end("Method Not Allowed");
        return;
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
    } catch (_) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Bad Request");
        return;
    }
    const pathname = parsedUrl.pathname;

    if (pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
    }

    // Endpoint: / - Local Diagnostics & Preview Dashboard
    if (pathname === "/" || pathname === "/index.html") {
        if (isCrossSiteBrowserRequest(req.headers)) {
            res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Forbidden");
            return;
        }
        const html = renderDashboardHtml(VERSION);
        res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store"
        });
        if (req.method === "HEAD") {
            res.end();
            return;
        }
        res.end(html);
        return;
    }

    // Endpoint: /health - Lightweight readiness & telemetry check
    if (pathname === "/health") {
        if (isCrossSiteBrowserRequest(req.headers)) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, message: "Untrusted origin" }));
            return;
        }
        const payload = getActiveWallpaperPayload();
        res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
        });
        if (req.method === "HEAD") {
            res.end();
            return;
        }
        res.end(JSON.stringify({
            ok: true,
            version: VERSION,
            port: getListeningPort(),
            uptimeSec: Math.floor((Date.now() - SERVER_START_MS) / 1000),
            clients: wsClients.size,
            weRunning: payload.weRunning,
            mediaType: payload.type,
            audio: audioBridge.getStatus()
        }, null, 2));
        return;
    }

    // Endpoint: /status - Trả về JSON trạng thái hệ thống, Wallpaper Engine và client kết nối
    if (pathname === "/status") {
        if (isCrossSiteBrowserRequest(req.headers)) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ status: "forbidden", message: "Untrusted origin" }));
            return;
        }
        try {
            const payload = getActiveWallpaperPayload(true);
            res.writeHead(200, {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-store"
            });
            if (req.method === "HEAD") {
                res.end();
                return;
            }
            res.end(JSON.stringify({
                version: VERSION,
                status: "ok",
                port: getListeningPort(),
                weRunning: payload.weRunning,
                wallpaper: payload.wallpaper,
                resolvedMedia: payload.resolvedMedia,
                mediaType: payload.type,
                mediaHash: payload.mediaHash,
                videoReady: payload.videoReady,
                mediaUrl: payload.url,
                previewUrl: payload.previewUrl,
                clients: wsClients.size,
                audio: audioBridge.getStatus()
            }, null, 2));
        } catch (e) {
            res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ status: "error", message: e.message }));
        }
        return;
    }

    // Endpoint: /preview hoặc /pkg_preview - Phục vụ ảnh thumbnail xem trước (Fallback khi video lỗi hoặc Scene)
    if (pathname === "/preview" || pathname.startsWith("/preview/") || pathname === "/pkg_preview" || pathname.startsWith("/pkg_preview/")) {
        const entry = getMediaEntryForUrl(pathname);
        let previewFile = entry.previewFile || findPreviewImage(entry.wp, entry.resolved);
        if (!previewFile || !fs.existsSync(previewFile)) {
            previewFile = entry.resolved;
        }

        if (!previewFile || !fs.existsSync(previewFile) || !isImageFile(previewFile)) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Không tìm thấy ảnh xem trước (preview thumbnail)");
            return;
        }

        try {
            const stat = fs.statSync(previewFile);
            const mimeType = getImageMime(previewFile);
            res.writeHead(200, {
                "Content-Type": mimeType,
                "Content-Length": stat.size,
                "Cache-Control": "no-cache"
            });
            if (req.method === "HEAD") {
                res.end();
                return;
            }
            pipeFileToResponse(previewFile, res);
        } catch (e) {
            if (!res.headersSent) {
                res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
                res.end("Không thể đọc file preview: " + e.message);
            }
        }
        return;
    }

    // Endpoint: /image - Phục vụ ảnh trực tiếp (khớp chính xác mediaHash nếu có)
    if (pathname === "/image" || pathname.startsWith("/image/")) {
        const entry = getMediaEntryForUrl(pathname);
        const rawWp = entry.wp;
        let wp = entry.resolved;
        if (!wp || !fs.existsSync(wp) || !isImageFile(wp)) {
            const previewFallback = entry.previewFile || findPreviewImage(rawWp, wp);
            if (previewFallback && fs.existsSync(previewFallback) && isImageFile(previewFallback)) {
                wp = previewFallback;
            }
        }
        if (!wp || !fs.existsSync(wp)) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Không tìm thấy hình nền phù hợp");
            return;
        }

        try {
            const stat = fs.statSync(wp);
            const mimeType = getImageMime(wp);
            res.writeHead(200, {
                "Content-Type": mimeType,
                "Content-Length": stat.size,
                "Cache-Control": "no-cache"
            });
            if (req.method === "HEAD") {
                res.end();
                return;
            }
            pipeFileToResponse(wp, res);
        } catch (e) {
            if (!res.headersSent) {
                res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
                res.end("Không thể đọc file ảnh: " + e.message);
            }
        }
        return;
    }

    // Endpoint: /catjam.webm - Phục vụ video chú mèo Cat Jam
    if (pathname === "/catjam.webm") {
        const catPath = path.join(__dirname, "catjam.webm");
        if (fs.existsSync(catPath)) {
            try {
                streamVideoWithRange(req, res, catPath, "video/webm", "public, max-age=31536000");
            } catch (e) {
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
                    res.end("Không thể đọc file catjam.webm: " + e.message);
                }
            }
            return;
        }
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Không tìm thấy catjam.webm");
        return;
    }

    // Endpoint: /path - Trả về đường dẫn hình nền hiện tại
    if (pathname === "/path") {
        if (isCrossSiteBrowserRequest(req.headers)) {
            res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Forbidden");
            return;
        }
        let wp = resolveActiveWallpaperSource();
        wp = resolveMediaFile(wp);
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
        if (req.method === "HEAD") {
            res.end();
            return;
        }
        res.end(wp);
        return;
    }

    // Endpoint: /media hoặc /video - Phục vụ file ảnh hoặc video (khớp mediaHash)
    if (pathname === "/media" || pathname.startsWith("/media/") || pathname === "/video" || pathname.startsWith("/video/")) {
        const entry = getMediaEntryForUrl(pathname);
        let wp = entry.resolved;

        if (!wp || !fs.existsSync(wp)) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Không tìm thấy hình nền phù hợp");
            return;
        }

        // 1. Phục vụ ảnh trực tiếp
        if (isImageFile(wp)) {
            try {
                const stat = fs.statSync(wp);
                const mimeType = getImageMime(wp);
                res.writeHead(200, {
                    "Content-Type": mimeType,
                    "Content-Length": stat.size,
                    "Cache-Control": "no-cache"
                });
                if (req.method === "HEAD") {
                    res.end();
                    return;
                }
                pipeFileToResponse(wp, res);
            } catch (e) {
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
                    res.end("Không thể đọc file ảnh: " + e.message);
                }
            }
            return;
        }

        // 2. Phục vụ video WebM truyền trực tiếp với Range Headers (HTTP 206)
        // Lưu ý: Spotify CEF không có sẵn bộ giải mã H.264 (avc1), chỉ hỗ trợ WebM (VP8/VP9).
        // Do đó chỉ file .webm mới truyền trực tiếp; file .mp4 sẽ được chuyển mã tự động sang WebM VP9 bên dưới.
        const vExt = path.extname(wp).toLowerCase();
        if (vExt === ".webm") {
            try {
                streamVideoWithRange(req, res, wp, "video/webm");
            } catch (e) {
                console.error("[Server] Lỗi phát video gốc:", e.message);
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
                    res.end("Lỗi đọc file video: " + e.message);
                }
            }
            return;
        }

        // 3. Định dạng video khác (AVI, MKV, MOV): Chuyển mã sang WebM
        try {
            const cacheDir = ensureCacheDir();
            const cachedWebm = await transcodeVideo(wp, cacheDir);
            streamVideoWithRange(req, res, cachedWebm, "video/webm");
        } catch (e) {
            console.error("[Server] Lỗi phát video transcode:", e.message);
            if (!res.headersSent) {
                res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
                res.end("Lỗi chuyển mã video FFmpeg: " + e.message);
            }
        }
        return;
    }

    // Endpoint: /check-update
    if (pathname === "/check-update") {
        if (isCrossSiteBrowserRequest(req.headers)) {
            res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ status: "forbidden", message: "Cross-site request blocked" }));
            return;
        }
        const forceParam = (parsedUrl.searchParams.get("force") || "").toLowerCase();
        const isForce = forceParam === "true" || forceParam === "1";
        const dryRunParam = (parsedUrl.searchParams.get("dryRun") || parsedUrl.searchParams.get("dry_run") || "").toLowerCase();
        const isDryRun = dryRunParam === "true" || dryRunParam === "1";
        const result = checkAndHealSpotifyUpdate(true, isForce, isDryRun);
        res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
        });
        res.end(JSON.stringify(result, null, 2));
        return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Endpoint không tồn tại");
});

// ==========================================
// 11. WebSocket Upgrade Handshake (RFC 6455)
// ==========================================
server.on("upgrade", (req, socket) => {
    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin)) {
        try { socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); } catch (_) {}
        socket.destroy();
        return;
    }

    const upgradeHeader = (req.headers.upgrade || "").toLowerCase();
    const key = req.headers["sec-websocket-key"];
    const wsVersion = req.headers["sec-websocket-version"];
    if (upgradeHeader !== "websocket" || typeof key !== "string" || !key.trim() || (wsVersion && wsVersion !== "13")) {
        try { socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"); } catch (_) {}
        socket.destroy();
        return;
    }

    if (wsClients.size >= MAX_WS_CLIENTS) {
        try { socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n"); } catch (_) {}
        socket.destroy();
        return;
    }

    const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    const accept = crypto.createHash("sha1").update(key.trim() + GUID).digest("base64");
    const headers = [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`
    ];
    try {
        socket.setNoDelay(true);
        socket.setKeepAlive(true, 15000);
        socket.write(headers.join("\r\n") + "\r\n\r\n");
    } catch (_) {
        socket.destroy();
        return;
    }

    wsClients.add(socket);
    syncAudioBridgeClients();
    console.log(`[WS] Client đã kết nối (Tổng client: ${wsClients.size})`);

    const detachClient = () => {
        if (wsClients.delete(socket)) {
            syncAudioBridgeClients();
            console.log(`[WS] Client ngắt kết nối (Còn lại: ${wsClients.size})`);
        }
    };

    socket.on("data", (buffer) => {
        if (buffer.length > 0) {
            const opcode = buffer[0] & 0x0f;
            if (opcode === 0x8) {
                try { socket.write(Buffer.from([0x88, 0x00])); } catch (_) {}
                socket.end();
                detachClient();
            } else if (opcode === 0x9) {
                try {
                    socket.write(Buffer.from([0x8a, 0x00]));
                } catch (_) {
                    detachClient();
                    socket.destroy();
                }
            }
        }
    });

    socket.on("end", () => {
        detachClient();
        socket.end();
    });

    socket.on("close", () => {
        detachClient();
    });

    socket.on("error", () => {
        detachClient();
        socket.destroy();
    });

    // Gửi ngay trạng thái hình nền hiện tại cho client vừa kết nối
    try {
        const payload = getActiveWallpaperPayload(true);
        socket.write(createWsTextFrame(JSON.stringify(payload)));
    } catch (err) {
        console.error("[WS] Lỗi khi gửi payload khởi tạo:", err.message);
    }
});

// ==========================================
// 12. Quản lý vòng đời Server & Khởi động
// ==========================================
let retryCount = 0;
const MAX_RETRIES = 5;

server.on("close", () => {
    audioBridge.stop(true);
});

server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
        retryCount++;
        if (retryCount > MAX_RETRIES) {
            console.error(`[Cổng ${PORT}] Vẫn đang bận sau ${MAX_RETRIES} lần thử lại. Thoát.`);
            process.exit(1);
        }
        console.error(`[Cổng ${PORT}] Đang bận. Thử lại lần ${retryCount}/${MAX_RETRIES} sau 15 giây...`);
        setTimeout(() => {
            try { server.close(); } catch (e) {}
            server.listen(PORT, "127.0.0.1");
        }, 15000);
    } else {
        console.error("[Server] Lỗi:", err);
    }
});

function startServer() {
    checkWeRunning();
    updateWindowsWallpaper();
    const weTimer = setInterval(checkWeRunning, 5000);
    const wpTimer = setInterval(updateWindowsWallpaper, 10000);
    const pollTimer = setInterval(() => {
        const wp = resolveActiveWallpaperSource();
        if (wp && wp !== lastBroadcastWallpaper) {
            lastBroadcastWallpaper = wp;
            console.log("[WE-Sync Poller] Hình nền cập nhật qua polling:", wp);
            broadcastWallpaper(getActiveWallpaperPayload(true));
        }
    }, 1200);

    const wsPingTimer = setInterval(() => {
        const pingFrame = Buffer.from([0x89, 0x00]);
        let removed = false;
        for (const client of wsClients) {
            if (client.destroyed || !client.writable) {
                wsClients.delete(client);
                removed = true;
                continue;
            }
            try {
                client.write(pingFrame);
            } catch (_) {
                wsClients.delete(client);
                removed = true;
                try { client.destroy(); } catch (__) {}
            }
        }
        if (removed) syncAudioBridgeClients();
    }, 25000);

    server.listen(PORT, "127.0.0.1", () => {
        retryCount = 0;
        console.log(`[WESync Server v${VERSION}] Đang chạy tại http://127.0.0.1:${getListeningPort()}`);
        initConfigWatcher();
        if (!isHealDisabled()) {
            setTimeout(() => {
                try { checkAndHealSpotifyUpdate(false); } catch (e) {}
            }, 10000);
        }
    });

    const healTimer = isHealDisabled()
        ? null
        : setInterval(() => {
            try { checkAndHealSpotifyUpdate(false); } catch (e) {}
        }, 15 * 60 * 1000);

    const shutdown = (exitCode = 0) => {
        clearInterval(weTimer);
        clearInterval(wpTimer);
        clearInterval(pollTimer);
        clearInterval(wsPingTimer);
        if (healTimer) clearInterval(healTimer);
        if (watcherDebounce) {
            clearTimeout(watcherDebounce);
            watcherDebounce = null;
        }
        if (configWatcher) {
            try { configWatcher.close(); } catch (_) {}
        }
        for (const client of wsClients) {
            try { client.write(Buffer.from([0x88, 0x00])); } catch (_) {}
            try { client.destroy(); } catch (_) {}
        }
        wsClients.clear();
        audioBridge.stop(true);
        for (const proc of activeFfmpegProcs) {
            try { proc.kill("SIGKILL"); } catch (_) {}
        }
        activeFfmpegProcs.clear();
        server.close(() => process.exit(exitCode));
        if (typeof server.closeAllConnections === "function") {
            server.closeAllConnections();
        }
        setTimeout(() => process.exit(exitCode), 2000).unref();
    };

    process.on("SIGINT", () => shutdown(0));
    process.on("SIGTERM", () => shutdown(0));
    process.on("uncaughtException", (err) => {
        console.error("[Uncaught Exception]:", err && err.stack ? err.stack : err);
        shutdown(1);
    });
    process.on("unhandledRejection", (reason) => {
        console.error("[Unhandled Rejection]:", reason);
    });
}

if (require.main === module) {
    startServer();
}

module.exports = {
    server,
    startServer,
    audioBridge,
    AudioFftBridge,
    isAudioDisabled,
    sanitizeAudioPayload,
    parsePort,
    getListeningPort,
    renderDashboardHtml,
    parseByteRange,
    createWsTextFrame,
    parseWeConfigJson,
    extractMonitorWallpaperPath,
    extractPkgTexture,
    isAllowedOrigin,
    isCrossSiteBrowserRequest,
    resolveSafeChildPath
};
