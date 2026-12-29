/**
 * Spotify x Wallpaper Engine Sync - Studio Suite v3.3.0 (Production Release)
 * Developed & Re-engineered by Harilowji (https://github.com/Harilowji)
 * 
 * Features & Optimizations:
 *  - Real-Time Windows WASAPI Loopback 32-Band FFT Audio Sync (~40Hz over Local WebSocket)
 *  - 3-Tier Audio Fallback (WASAPI WS -> Spicetify.getAudioData -> Procedural, NaN-guarded)
 *  - 60FPS Real-Spectrum Visualizer (Gravity Peak-Hold Bars, 3-Band Waves, Kick Shockwave Pulse)
 *  - Audio-Reactive Particle Engine (2-Layer Depth Snow / Accent Bokeh / Sakura on #we-sync-particles)
 *  - Live BPM-Synchronized Cat-Jam Playback Rate (0.65x-1.65x) & Subtle Bass/Kick Reactive UI
 *  - Idempotent .we-sync-active Class Injection & Multi-Format Wallpaper Engine Streaming
 *  - Spatial Glassmorphism Modal GUI (Toggle with Alt + S or Topbar Button)
 */

(function () {
  "use strict";

  const WE_CONFIG = {
    WS_PORT: (typeof window !== "undefined" && Number.isInteger(window.__WE_SYNC_PORT__) && window.__WE_SYNC_PORT__ > 0 && window.__WE_SYNC_PORT__ <= 65535)
      ? window.__WE_SYNC_PORT__
      : 8989,
    RECONNECT_DELAY: 2500,
    STORAGE_KEY: "we-sync-settings-v3",
    DEFAULT_SETTINGS: {
      overlayOpacity: 0.15,
      glassBlur: 14,
      preset: "pure",
      visualizerEnabled: true,
      visualizerType: "waves",
      visualizerHeight: 110,
      audioSensitivity: 1.0,
      reactiveUI: true,
      particlesEnabled: true,
      particleType: "snow",
      particleDensity: 45,
      catJamEnabled: true,
      catJamBpmSync: true,
      catJamSize: 36,
      catJamPos: "player",
      colorExtraction: true,
      accentPrimary: "#1ed760",
      accentGlow: "rgba(30, 215, 96, 0.45)"
    },
    CURRENT_SETTINGS: null
  };

  /* ==========================================================================
     1. SETTINGS MANAGER (CENTRALIZED DUAL-STORAGE STATE & PERSISTENCE)
     ========================================================================== */
  class WESettingsManager {
    constructor() {
      this.config = this.load();
      WE_CONFIG.CURRENT_SETTINGS = this.config;
      this.listeners = [];
      this.applyCSSVariables();
    }

    getStorage(key) {
      try {
        if (typeof Spicetify !== "undefined" && Spicetify.LocalStorage && typeof Spicetify.LocalStorage.get === "function") {
          const val = Spicetify.LocalStorage.get(key);
          if (val) return val;
        }
      } catch (e) {}
      try {
        return localStorage.getItem(key);
      } catch (e) {}
      return null;
    }

    setStorage(key, val) {
      try {
        if (typeof Spicetify !== "undefined" && Spicetify.LocalStorage && typeof Spicetify.LocalStorage.set === "function") {
          Spicetify.LocalStorage.set(key, val);
        }
      } catch (e) {}
      try {
        localStorage.setItem(key, val);
      } catch (e) {}
    }

    sanitizeConfig(raw) {
      const defaults = WE_CONFIG.DEFAULT_SETTINGS;
      const src = raw && typeof raw === "object" ? raw : {};
      const clampNum = (val, min, max, fallback) => {
        const n = Number(val);
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
      };
      const safeCssColor = (val, fallback) => {
        if (typeof val !== "string") return fallback;
        const trimmed = val.trim();
        if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return trimmed;
        if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.test(trimmed)) return trimmed;
        return fallback;
      };
      const allowedPresets = new Set(["pure", "contrast", "frosted", "cyberpunk"]);
      const allowedVisTypes = new Set(["waves", "bars", "pulse"]);
      const allowedParticleTypes = new Set(["snow", "bokeh", "sakura"]);
      return {
        ...defaults,
        overlayOpacity: clampNum(src.overlayOpacity, 0, 0.9, defaults.overlayOpacity),
        glassBlur: clampNum(src.glassBlur, 0, 40, defaults.glassBlur),
        preset: allowedPresets.has(src.preset) ? src.preset : defaults.preset,
        visualizerEnabled: typeof src.visualizerEnabled === "boolean" ? src.visualizerEnabled : defaults.visualizerEnabled,
        visualizerType: allowedVisTypes.has(src.visualizerType) ? src.visualizerType : defaults.visualizerType,
        visualizerHeight: clampNum(src.visualizerHeight, 20, 300, defaults.visualizerHeight),
        audioSensitivity: Math.round(clampNum(src.audioSensitivity, 0.5, 2.0, defaults.audioSensitivity) * 100) / 100,
        reactiveUI: typeof src.reactiveUI === "boolean" ? src.reactiveUI : defaults.reactiveUI,
        particlesEnabled: typeof src.particlesEnabled === "boolean" ? src.particlesEnabled : defaults.particlesEnabled,
        particleType: allowedParticleTypes.has(src.particleType) ? src.particleType : defaults.particleType,
        particleDensity: Math.round(clampNum(src.particleDensity, 20, 120, defaults.particleDensity)),
        catJamEnabled: typeof src.catJamEnabled === "boolean" ? src.catJamEnabled : defaults.catJamEnabled,
        catJamBpmSync: typeof src.catJamBpmSync === "boolean" ? src.catJamBpmSync : defaults.catJamBpmSync,
        catJamSize: clampNum(src.catJamSize, 16, 100, defaults.catJamSize),
        catJamPos: typeof src.catJamPos === "string" ? src.catJamPos : defaults.catJamPos,
        colorExtraction: typeof src.colorExtraction === "boolean" ? src.colorExtraction : defaults.colorExtraction,
        accentPrimary: safeCssColor(src.accentPrimary, defaults.accentPrimary),
        accentGlow: safeCssColor(src.accentGlow, defaults.accentGlow)
      };
    }

    load() {
      try {
        const raw = this.getStorage(WE_CONFIG.STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          return this.sanitizeConfig(parsed);
        }
      } catch (e) {
        console.warn("[WE-Sync] Error reading settings from storage:", e);
      }
      return { ...WE_CONFIG.DEFAULT_SETTINGS };
    }

    save(newPartialConfig) {
      this.config = this.sanitizeConfig({ ...this.config, ...newPartialConfig });
      WE_CONFIG.CURRENT_SETTINGS = this.config;
      try {
        this.setStorage(WE_CONFIG.STORAGE_KEY, JSON.stringify(this.config));
      } catch (e) {
        console.error("[WE-Sync] Error saving settings to storage:", e);
      }
      this.applyCSSVariables();
      this.notifyListeners();
    }

    reset() {
      this.config = { ...WE_CONFIG.DEFAULT_SETTINGS };
      WE_CONFIG.CURRENT_SETTINGS = this.config;
      try {
        this.setStorage(WE_CONFIG.STORAGE_KEY, JSON.stringify(this.config));
      } catch (e) {}
      this.applyCSSVariables();
      this.notifyListeners();
    }

    subscribe(fn) {
      if (typeof fn === "function") this.listeners.push(fn);
    }

    notifyListeners() {
      for (const fn of this.listeners) {
        try { fn(this.config); } catch (e) {}
      }
    }

    applyCSSVariables() {
      const root = document.documentElement;
      const blurPx = Number(this.config.glassBlur) || 0;
      const overlayBlurPx = Math.round(blurPx * 0.45 * 10) / 10;
      const preset = this.config.preset || "pure";

      root.style.setProperty("--we-overlay-opacity", String(this.config.overlayOpacity));
      root.style.setProperty("--we-glass-blur", `${blurPx}px`);
      root.style.setProperty("--we-backdrop-blur", blurPx > 0 ? `blur(${blurPx}px)` : "none");
      root.style.setProperty("--we-overlay-blur", overlayBlurPx > 0 ? `blur(${overlayBlurPx}px)` : "none");
      root.style.setProperty("--we-accent-primary", this.config.accentPrimary);
      root.style.setProperty("--we-accent-glow", this.config.accentGlow);
      root.style.setProperty("--catjam-size", `${this.config.catJamSize}px`);

      root.setAttribute("data-we-preset", preset);
      root.classList.toggle("we-catjam-hidden", !this.config.catJamEnabled);
      root.classList.toggle("we-reactive-ui", Boolean(this.config.reactiveUI));
      if (document.body) {
        document.body.classList.remove("we-preset-pure", "we-preset-contrast", "we-preset-frosted", "we-preset-cyberpunk");
        document.body.classList.add(`we-preset-${preset}`);
      }

      const overlay = document.getElementById("we-sync-overlay");
      if (overlay) {
        overlay.style.setProperty("background-color", `rgba(0, 0, 0, ${this.config.overlayOpacity})`, "important");
      }
    }
  }

  const settingsManager = new WESettingsManager();

  /* ==========================================================================
     2. SETTINGS GUI MODAL (SETTINGS BUTTON & GLASS CONTROLLER)
     ========================================================================== */
  class WESettingsGUI {
    constructor(settings) {
      this.settings = settings;
      this.isOpen = false;
      this.init();
    }

    init() {
      window._weSettingsGUI = this;
      this.topbarInjected = false;
      this.createTopbarButton();
      this.createModalDOM();
      this.bindKeyboardShortcuts();
      this.settings.subscribe(() => this.syncUIValues());
    }

    createTopbarButton() {
      if (this.topbarInjected || document.getElementById("we-settings-btn") || document.querySelector('button[aria-label*="Spotify x Wallpaper Engine Studio"]')) {
        this.topbarInjected = true;
        return;
      }
      if (this._injectTimer) return;

      let attempts = 0;
      const tryInject = () => {
        this._injectTimer = null;
        if (this.topbarInjected || document.getElementById("we-settings-btn") || document.querySelector('button[aria-label*="Spotify x Wallpaper Engine Studio"]')) {
          this.topbarInjected = true;
          return;
        }

        if (typeof Spicetify !== "undefined" && Spicetify.Topbar && Spicetify.Topbar.Button) {
          try {
            new Spicetify.Topbar.Button(
              "Spotify x Wallpaper Engine Studio (Alt + S)",
              `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>`,
              () => this.toggleModal()
            );
            this.topbarInjected = true;
            return;
          } catch (e) {}
        }

        const targetContainer = document.querySelector(".main-topBar-container") || 
                                document.querySelector("#global-nav-bar") ||
                                document.querySelector(".Root__globalNav");
        if (!targetContainer) {
          if (++attempts <= 25) {
            this._injectTimer = setTimeout(tryInject, 600);
          }
          return;
        }

        const btn = document.createElement("button");
        btn.id = "we-settings-btn";
        btn.title = "Cài đặt Spotify x Wallpaper Engine Studio (Alt + S)";
        btn.setAttribute("aria-label", "WE-Sync Settings");
        btn.innerHTML = `
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
          </svg>
        `;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.toggleModal();
        });
        targetContainer.appendChild(btn);
        this.topbarInjected = true;
      };
      tryInject();
    }

    createModalDOM() {
      if (document.getElementById("we-settings-modal-overlay")) return;

      const overlay = document.createElement("div");
      overlay.id = "we-settings-modal-overlay";
      overlay.innerHTML = `
        <div id="we-settings-modal" role="dialog" aria-modal="true">
          <div class="we-modal-header">
            <div class="we-modal-title">
              <span>Spotify x Wallpaper Engine Studio</span>
              <span class="we-badge">v3.3.0</span>
            </div>
            <button class="we-modal-close" id="we-modal-close-btn">&times;</button>
          </div>
          <div class="we-modal-tabs">
            <button class="we-tab-btn active" data-tab="tab-glass">🎨 Trong Suốt & Kính</button>
            <button class="we-tab-btn" data-tab="tab-vis">🌊 Sóng Nhạc & Hạt</button>
            <button class="we-tab-btn" data-tab="tab-widget">🐱 Cat-Jam & Nhịp Điệu</button>
            <button class="we-tab-btn" data-tab="tab-presets">✨ Presets & Màu Sắc</button>
          </div>
          <div class="we-modal-body">
            <!-- WE-SYNC CONNECTION STATUS BAR -->
            <div class="we-conn-bar" style="display: flex; align-items: center; justify-content: space-between; padding: 9px 14px; margin-bottom: 12px; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 8px; font-size: 13px;">
              <div id="we-conn-status" style="display: flex; align-items: center; gap: 8px;">
                <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #ff5555; box-shadow: 0 0 6px #ff5555;"></span>
                <span style="color: #ff5555; font-weight: 600;">Chưa kết nối máy chủ (Cổng ${WE_CONFIG.WS_PORT})</span>
              </div>
              <button id="we-btn-reconnect" class="we-btn secondary" style="padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(255, 255, 255, 0.09); color: #fff; transition: all 0.2s ease;">Thử Kết Nối Lại</button>
            </div>

            <!-- TAB 1: GLASS -->
            <div class="we-tab-panel active" id="tab-glass">
              <div class="we-control-group">
                <div class="we-control-label">
                  <span>Độ Tối Lớp Phủ Hình Nền (Overlay)</span>
                  <span id="lbl-overlay-val">${Math.round(this.settings.config.overlayOpacity * 100)}%</span>
                </div>
                <input type="range" class="we-slider" id="rng-overlay" min="0" max="80" value="${Math.round(this.settings.config.overlayOpacity * 100)}">
              </div>
              <div class="we-control-group">
                <div class="we-control-label">
                  <span>Độ Mờ Kính (Backdrop Blur)</span>
                  <span id="lbl-blur-val">${this.settings.config.glassBlur}px</span>
                </div>
                <input type="range" class="we-slider" id="rng-blur" min="0" max="30" value="${this.settings.config.glassBlur}">
              </div>
            </div>

            <!-- TAB 2: VISUALIZER & PARTICLES -->
            <div class="we-tab-panel" id="tab-vis">
              <div class="we-switch-row we-compact-row">
                <span class="we-label-with-pill">
                  <span>Bật Sóng Nhạc Phổ Thực</span>
                  <span class="we-mini-pill" id="we-audio-source-pill">WASAPI FFT</span>
                </span>
                <label class="we-switch">
                  <input type="checkbox" id="chk-vis" ${this.settings.config.visualizerEnabled ? "checked" : ""}>
                  <span class="we-switch-slider"></span>
                </label>
              </div>
              <div class="we-control-group we-compact-group">
                <div class="we-vis-type-grid">
                  <button type="button" class="we-vis-type-btn" data-vis-type="waves">🌊 Sóng Mượt</button>
                  <button type="button" class="we-vis-type-btn" data-vis-type="bars">📊 Cột Nhịp</button>
                  <button type="button" class="we-vis-type-btn" data-vis-type="pulse">✨ Nhịp Đập</button>
                </div>
              </div>
              <div class="we-slider-row">
                <div class="we-control-group we-compact-group">
                  <div class="we-control-label">
                    <span>Chiều Cao Sóng</span>
                    <span id="lbl-vis-h">${this.settings.config.visualizerHeight}px</span>
                  </div>
                  <input type="range" class="we-slider" id="rng-vis-h" min="40" max="220" value="${this.settings.config.visualizerHeight}">
                </div>
                <div class="we-control-group we-compact-group">
                  <div class="we-control-label">
                    <span>Độ Nhạy Âm Thanh</span>
                    <span id="lbl-audio-sens">${Number(this.settings.config.audioSensitivity || 1).toFixed(2)}x</span>
                  </div>
                  <input type="range" class="we-slider" id="rng-audio-sens" min="50" max="200" step="5" value="${Math.round((this.settings.config.audioSensitivity || 1) * 100)}">
                </div>
              </div>

              <div class="we-divider"></div>

              <div class="we-switch-row we-compact-row">
                <span>Tuyết Rơi & Hạt Bay Theo Nhạc</span>
                <label class="we-switch">
                  <input type="checkbox" id="chk-particles" ${this.settings.config.particlesEnabled ? "checked" : ""}>
                  <span class="we-switch-slider"></span>
                </label>
              </div>
              <div class="we-control-group we-compact-group">
                <div class="we-vis-type-grid">
                  <button type="button" class="we-particle-type-btn" data-particle-type="snow">❄️ Tuyết rơi</button>
                  <button type="button" class="we-particle-type-btn" data-particle-type="bokeh">✨ Đốm sáng</button>
                  <button type="button" class="we-particle-type-btn" data-particle-type="sakura">🌸 Cánh hoa</button>
                </div>
              </div>
              <div class="we-control-group we-compact-group" style="margin-bottom: 4px !important;">
                <div class="we-control-label">
                  <span>Mật Độ Hạt</span>
                  <span id="lbl-particle-density">${this.settings.config.particleDensity} hạt</span>
                </div>
                <input type="range" class="we-slider" id="rng-particle-density" min="20" max="120" step="5" value="${this.settings.config.particleDensity}">
              </div>
            </div>

            <!-- TAB 3: CAT-JAM & REACTIVE UI -->
            <div class="we-tab-panel" id="tab-widget">
              <div class="we-switch-row">
                <span>Bật Chú Mèo Nhảy Cat-Jam</span>
                <label class="we-switch">
                  <input type="checkbox" id="chk-cat" ${this.settings.config.catJamEnabled ? "checked" : ""}>
                  <span class="we-switch-slider"></span>
                </label>
              </div>
              <div class="we-switch-row">
                <span class="we-label-with-pill">
                  <span>Đồng Bộ Tốc Độ Cat-Jam Theo BPM Thực</span>
                  <span class="we-mini-pill" id="we-live-bpm-pill">-- BPM</span>
                </span>
                <label class="we-switch">
                  <input type="checkbox" id="chk-cat-bpm" ${this.settings.config.catJamBpmSync ? "checked" : ""}>
                  <span class="we-switch-slider"></span>
                </label>
              </div>
              <div class="we-control-group">
                <div class="we-control-label">
                  <span>Kích Thước Chú Mèo</span>
                  <span id="lbl-cat-sz">${this.settings.config.catJamSize}px</span>
                </div>
                <input type="range" class="we-slider" id="rng-cat-sz" min="24" max="60" value="${this.settings.config.catJamSize}">
              </div>
              <div class="we-divider"></div>
              <div class="we-switch-row" style="margin-bottom: 4px !important;">
                <div>
                  <div>Giao Diện Phản Ứng Theo Bass (Reactive UI)</div>
                  <div style="font-size: 11px; color: rgba(255, 255, 255, 0.56); font-weight: 400; margin-top: 2px;">Ảnh bìa góc dưới trái &amp; viền phát sáng thở nhẹ theo nhịp kick/bass</div>
                </div>
                <label class="we-switch">
                  <input type="checkbox" id="chk-reactive-ui" ${this.settings.config.reactiveUI ? "checked" : ""}>
                  <span class="we-switch-slider"></span>
                </label>
              </div>
            </div>

            <!-- TAB 4: PRESETS -->
            <div class="we-tab-panel" id="tab-presets">
              <div class="we-switch-row">
                <span>Tự Động Trích Xuất Màu Từ Ảnh Bìa Đĩa</span>
                <label class="we-switch">
                  <input type="checkbox" id="chk-color" ${this.settings.config.colorExtraction ? "checked" : ""}>
                  <span class="we-switch-slider"></span>
                </label>
              </div>
              <div style="font-size: 13px; font-weight: 600; color: #ffffff; margin-bottom: 8px;">Chọn Cấu Hình Nhanh:</div>
              <div class="we-preset-grid">
                <button class="we-preset-btn" data-preset="pure">✨ Pure 100% Transparent<br><small style="color:#aaa;">Trong suốt tối đa</small></button>
                <button class="we-preset-btn" data-preset="contrast">🌟 Crystal Contrast<br><small style="color:#aaa;">Rõ chữ cho nền sáng</small></button>
                <button class="we-preset-btn" data-preset="frosted">❄️ Frosted Spatial<br><small style="color:#aaa;">Kính mờ phân lớp 3D</small></button>
                <button class="we-preset-btn" data-preset="cyberpunk">⚡ Cyberpunk Neon<br><small style="color:#aaa;">Viền phát sáng rực rỡ</small></button>
              </div>
            </div>
          </div>
          <div class="we-modal-footer">
            <button class="we-reset-btn" id="we-reset-defaults-btn">Khôi Phục Mặc Định</button>
            <span style="font-size: 11px; color: rgba(255,255,255,0.45);">Nhấn Alt + S hoặc Esc để đóng</span>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);
      this.bindModalEvents(overlay);
      this.syncUIValues();
      updateConnectionStatus(getWsConnectionState());
    }

    bindModalEvents(overlay) {
      overlay.querySelector("#we-modal-close-btn").addEventListener("click", () => this.closeModal());

      const btnReconnect = overlay.querySelector("#we-btn-reconnect");
      if (btnReconnect) {
        btnReconnect.addEventListener("click", () => {
          const statusEl = document.getElementById("we-conn-status");
          if (statusEl) {
            statusEl.textContent = "";
            const dot = document.createElement("span");
            dot.style.cssText = "display:inline-block;width:8px;height:8px;border-radius:50%;background:#e0b020;";
            const label = document.createElement("span");
            label.style.cssText = "color:#e0b020;font-weight:600;";
            label.textContent = "Đang kết nối lại...";
            statusEl.appendChild(dot);
            statusEl.appendChild(label);
          }
          connectWebSocket(true);
        });
      }

      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) this.closeModal();
      });

      const tabBtns = overlay.querySelectorAll(".we-tab-btn");
      const tabPanels = overlay.querySelectorAll(".we-tab-panel");
      tabBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          tabBtns.forEach((b) => b.classList.remove("active"));
          tabPanels.forEach((p) => p.classList.remove("active"));
          btn.classList.add("active");
          const targetId = btn.getAttribute("data-tab");
          const panel = overlay.querySelector(`#${targetId}`);
          if (panel) panel.classList.add("active");
        });
      });

      const rngOverlay = overlay.querySelector("#rng-overlay");
      const lblOverlay = overlay.querySelector("#lbl-overlay-val");
      rngOverlay.addEventListener("input", (e) => {
        const val = parseInt(e.target.value, 10);
        lblOverlay.textContent = `${val}%`;
        this.settings.save({ overlayOpacity: val / 100 });
      });

      const rngBlur = overlay.querySelector("#rng-blur");
      const lblBlur = overlay.querySelector("#lbl-blur-val");
      rngBlur.addEventListener("input", (e) => {
        const val = parseInt(e.target.value, 10);
        lblBlur.textContent = `${val}px`;
        this.settings.save({ glassBlur: val });
      });

      const chkVis = overlay.querySelector("#chk-vis");
      chkVis.addEventListener("change", (e) => {
        this.settings.save({ visualizerEnabled: e.target.checked });
      });

      overlay.querySelectorAll(".we-vis-type-btn").forEach((vBtn) => {
        vBtn.addEventListener("click", () => {
          const vType = vBtn.getAttribute("data-vis-type") || "waves";
          this.settings.save({ visualizerType: vType });
          this.syncUIValues();
        });
      });

      const rngVisH = overlay.querySelector("#rng-vis-h");
      const lblVisH = overlay.querySelector("#lbl-vis-h");
      rngVisH.addEventListener("input", (e) => {
        const val = parseInt(e.target.value, 10);
        lblVisH.textContent = `${val}px`;
        this.settings.save({ visualizerHeight: val });
      });

      const rngSens = overlay.querySelector("#rng-audio-sens");
      const lblSens = overlay.querySelector("#lbl-audio-sens");
      if (rngSens && lblSens) {
        rngSens.addEventListener("input", (e) => {
          const val = parseInt(e.target.value, 10) / 100;
          lblSens.textContent = `${val.toFixed(2)}x`;
          this.settings.save({ audioSensitivity: val });
        });
      }

      const chkParticles = overlay.querySelector("#chk-particles");
      if (chkParticles) {
        chkParticles.addEventListener("change", (e) => {
          this.settings.save({ particlesEnabled: e.target.checked });
        });
      }

      overlay.querySelectorAll(".we-particle-type-btn").forEach((pBtn) => {
        pBtn.addEventListener("click", () => {
          const pType = pBtn.getAttribute("data-particle-type") || "snow";
          this.settings.save({ particleType: pType });
          this.syncUIValues();
        });
      });

      const rngDensity = overlay.querySelector("#rng-particle-density");
      const lblDensity = overlay.querySelector("#lbl-particle-density");
      if (rngDensity && lblDensity) {
        rngDensity.addEventListener("input", (e) => {
          const val = parseInt(e.target.value, 10);
          lblDensity.textContent = `${val} hạt`;
          this.settings.save({ particleDensity: val });
        });
      }

      const chkCat = overlay.querySelector("#chk-cat");
      chkCat.addEventListener("change", (e) => {
        this.settings.save({ catJamEnabled: e.target.checked });
      });

      const chkCatBpm = overlay.querySelector("#chk-cat-bpm");
      if (chkCatBpm) {
        chkCatBpm.addEventListener("change", (e) => {
          this.settings.save({ catJamBpmSync: e.target.checked });
        });
      }

      const rngCatSz = overlay.querySelector("#rng-cat-sz");
      const lblCatSz = overlay.querySelector("#lbl-cat-sz");
      rngCatSz.addEventListener("input", (e) => {
        const val = parseInt(e.target.value, 10);
        lblCatSz.textContent = `${val}px`;
        this.settings.save({ catJamSize: val });
      });

      const chkReactive = overlay.querySelector("#chk-reactive-ui");
      if (chkReactive) {
        chkReactive.addEventListener("change", (e) => {
          this.settings.save({ reactiveUI: e.target.checked });
        });
      }

      const chkColor = overlay.querySelector("#chk-color");
      chkColor.addEventListener("change", (e) => {
        this.settings.save({ colorExtraction: e.target.checked });
      });

      overlay.querySelectorAll(".we-preset-btn").forEach((pBtn) => {
        pBtn.addEventListener("click", () => {
          const type = pBtn.getAttribute("data-preset");
          const def = WE_CONFIG.DEFAULT_SETTINGS;
          if (type === "pure") {
            this.settings.save({ overlayOpacity: 0.08, glassBlur: 0, accentPrimary: def.accentPrimary, accentGlow: def.accentGlow, preset: "pure" });
          } else if (type === "contrast") {
            this.settings.save({ overlayOpacity: 0.42, glassBlur: 8, accentPrimary: def.accentPrimary, accentGlow: def.accentGlow, preset: "contrast" });
          } else if (type === "frosted") {
            this.settings.save({ overlayOpacity: 0.22, glassBlur: 18, accentPrimary: def.accentPrimary, accentGlow: def.accentGlow, preset: "frosted" });
          } else if (type === "cyberpunk") {
            this.settings.save({ overlayOpacity: 0.22, glassBlur: 14, colorExtraction: false, accentPrimary: "#00f0ff", accentGlow: "rgba(0, 240, 255, 0.65)", preset: "cyberpunk" });
          }
          if (type !== "cyberpunk" && this.settings.config.colorExtraction && window._weColorExtractor) {
            window._weColorExtractor.extractFromCurrentTrack(true);
          }
          this.syncUIValues();
        });
      });

      const resetBtn = overlay.querySelector("#we-reset-defaults-btn");
      let resetArmed = false;
      let resetTimer = null;
      const disarmReset = () => {
        resetArmed = false;
        resetBtn.textContent = "Khôi Phục Mặc Định";
        resetBtn.classList.remove("we-reset-armed");
      };
      resetBtn.addEventListener("click", () => {
        if (!resetArmed) {
          resetArmed = true;
          resetBtn.textContent = "Xác nhận đặt lại?";
          resetBtn.classList.add("we-reset-armed");
          clearTimeout(resetTimer);
          resetTimer = setTimeout(disarmReset, 4000);
          return;
        }
        clearTimeout(resetTimer);
        disarmReset();
        this.settings.reset();
        this.syncUIValues();
      });
    }

    syncUIValues() {
      const cfg = this.settings.config;
      const overlay = document.getElementById("we-settings-modal-overlay");
      if (!overlay) return;

      const rngOverlay = overlay.querySelector("#rng-overlay");
      const lblOverlay = overlay.querySelector("#lbl-overlay-val");
      if (rngOverlay && lblOverlay) {
        rngOverlay.value = Math.round(cfg.overlayOpacity * 100);
        lblOverlay.textContent = `${Math.round(cfg.overlayOpacity * 100)}%`;
      }

      const rngBlur = overlay.querySelector("#rng-blur");
      const lblBlur = overlay.querySelector("#lbl-blur-val");
      if (rngBlur && lblBlur) {
        rngBlur.value = cfg.glassBlur;
        lblBlur.textContent = `${cfg.glassBlur}px`;
      }

      const chkVis = overlay.querySelector("#chk-vis");
      if (chkVis) chkVis.checked = cfg.visualizerEnabled;

      const rngVisH = overlay.querySelector("#rng-vis-h");
      const lblVisH = overlay.querySelector("#lbl-vis-h");
      if (rngVisH && lblVisH) {
        rngVisH.value = cfg.visualizerHeight;
        lblVisH.textContent = `${cfg.visualizerHeight}px`;
      }

      const rngSens = overlay.querySelector("#rng-audio-sens");
      const lblSens = overlay.querySelector("#lbl-audio-sens");
      if (rngSens && lblSens) {
        const sensVal = Number(cfg.audioSensitivity || 1);
        rngSens.value = Math.round(sensVal * 100);
        lblSens.textContent = `${sensVal.toFixed(2)}x`;
      }

      const chkParticles = overlay.querySelector("#chk-particles");
      if (chkParticles) chkParticles.checked = Boolean(cfg.particlesEnabled);

      const rngDensity = overlay.querySelector("#rng-particle-density");
      const lblDensity = overlay.querySelector("#lbl-particle-density");
      if (rngDensity && lblDensity) {
        rngDensity.value = cfg.particleDensity;
        lblDensity.textContent = `${cfg.particleDensity} hạt`;
      }

      overlay.querySelectorAll(".we-particle-type-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-particle-type") === (cfg.particleType || "snow"));
      });

      const chkCat = overlay.querySelector("#chk-cat");
      if (chkCat) chkCat.checked = cfg.catJamEnabled;

      const chkCatBpm = overlay.querySelector("#chk-cat-bpm");
      if (chkCatBpm) chkCatBpm.checked = Boolean(cfg.catJamBpmSync);

      const rngCatSz = overlay.querySelector("#rng-cat-sz");
      const lblCatSz = overlay.querySelector("#lbl-cat-sz");
      if (rngCatSz && lblCatSz) {
        rngCatSz.value = cfg.catJamSize;
        lblCatSz.textContent = `${cfg.catJamSize}px`;
      }

      const chkReactive = overlay.querySelector("#chk-reactive-ui");
      if (chkReactive) chkReactive.checked = Boolean(cfg.reactiveUI);

      const chkColor = overlay.querySelector("#chk-color");
      if (chkColor) chkColor.checked = cfg.colorExtraction;

      overlay.querySelectorAll(".we-vis-type-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-vis-type") === (cfg.visualizerType || "waves"));
      });

      overlay.querySelectorAll(".we-preset-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-preset") === cfg.preset);
      });
    }

    bindKeyboardShortcuts() {
      window.addEventListener("keydown", (e) => {
        if (e.altKey && (e.key === "s" || e.key === "S")) {
          e.preventDefault();
          this.toggleModal();
        } else if (e.key === "Escape" && this.isOpen) {
          this.closeModal();
        }
      });
    }

    toggleModal() {
      if (this.isOpen) this.closeModal();
      else this.openModal();
    }

    openModal() {
      const overlay = document.getElementById("we-settings-modal-overlay");
      if (overlay) {
        this.isOpen = true;
        this.syncUIValues();
        updateConnectionStatus(getWsConnectionState());
        overlay.classList.add("active");
      }
    }

    closeModal() {
      const overlay = document.getElementById("we-settings-modal-overlay");
      if (overlay) {
        this.isOpen = false;
        overlay.classList.remove("active");
      }
    }
  }

  /* ==========================================================================
     3. REAL-TIME AUDIO HUB (WASAPI WS -> SPICETIFY -> PROCEDURAL) & VISUALIZER
     ========================================================================== */
  function isSpotifyPlaying() {
    try {
      if (typeof Spicetify !== "undefined" && Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Platform.PlayerAPI.getState) {
        const s = Spicetify.Platform.PlayerAPI.getState();
        if (s && typeof s.isPaused === "boolean") return !s.isPaused;
      }
    } catch (e) {}
    try {
      if (typeof Spicetify !== "undefined" && Spicetify.Player && typeof Spicetify.Player.isPlaying === "function") {
        return !!Spicetify.Player.isPlaying();
      }
    } catch (e) {}
    return false;
  }

  function safeUnit(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n >= 1 ? 1 : n;
  }

  function safeBpm(val) {
    const n = Number(val);
    return Number.isFinite(n) && n >= 35 && n <= 300 ? n : 0;
  }

  class AudioReactiveHub {
    constructor(settings) {
      this.settings = settings;
      this.wsBands = new Float32Array(32);
      this.outBands = new Float32Array(32);
      this.wsBass = 0;
      this.wsMid = 0;
      this.wsTreble = 0;
      this.wsRms = 0;
      this.wsBpm = 0;
      this.lastWsMs = 0;
      this.pendingKick = 0;
      this.lastKickTriggerMs = 0;

      // Tier 2 fallback: Spicetify.getAudioData()
      this.spicetifyAudio = null;
      this.spicetifyTrackUri = "";
      this.spicetifyFetching = false;
      this.lastSpicetifyBeatIdx = -1;

      // Tier 3 procedural phase
      this.procPhase = 0;
      this.lastProcKickBeat = -1;

      // Reactive UI GPU-composited state (direct cached element updates, zero :root style recalc)
      this.uiBass = 0;
      this.uiKick = 0;
      this.lastCoverScale = 1;
      this.lastGlowOpacity = 0;
      this.cachedCoverEl = null;
      this.lastCoverQueryMs = 0;
      this.reactiveGlowEl = null;
      this.lastBadgeMs = 0;
      this.lastDispatchMs = 0;
      this.lastSampleStamp = -1;

      this.currentFrame = {
        playing: false,
        source: "idle",
        bands: this.outBands,
        bass: 0,
        mid: 0,
        treble: 0,
        rms: 0,
        kick: 0,
        kickTriggered: false,
        bpm: 0
      };

      this.auxRafId = null;
      this.auxLastTime = 0;
      this.init();
    }

    init() {
      const bindEvents = () => {
        if (typeof Spicetify !== "undefined") {
          const onTrackOrPlay = () => {
            this.maybeFetchSpicetifyAudio();
            this.ensureAuxTick();
          };
          if (Spicetify.Player && Spicetify.Player.addEventListener) {
            Spicetify.Player.addEventListener("onplaypause", onTrackOrPlay);
            Spicetify.Player.addEventListener("songchange", () => {
              this.spicetifyAudio = null;
              this.spicetifyTrackUri = "";
              this.lastSpicetifyBeatIdx = -1;
              onTrackOrPlay();
            });
          }
          if (Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Platform.PlayerAPI.getEvents) {
            try {
              Spicetify.Platform.PlayerAPI.getEvents().addListener("update", onTrackOrPlay);
            } catch (e) {}
          }
          this.ensureAuxTick();
        } else {
          setTimeout(bindEvents, 500);
        }
      };
      bindEvents();

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this.stopAuxTick();
        } else {
          this.ensureAuxTick();
        }
      });

      this.ensureReactiveGlowEl();
      this.settings.subscribe(() => {
        if (!this.settings.config.reactiveUI) {
          this.resetReactiveElements();
        }
        this.ensureAuxTick();
      });
    }

    ensureReactiveGlowEl() {
      if (this.reactiveGlowEl && this.reactiveGlowEl.isConnected) {
        return this.reactiveGlowEl;
      }
      let el = document.getElementById("we-reactive-glow");
      if (!el && document.body) {
        el = document.createElement("div");
        el.id = "we-reactive-glow";
        el.setAttribute("aria-hidden", "true");
        el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:0;opacity:0;will-change:opacity;contain:strict;";
        document.body.appendChild(el);
      }
      this.reactiveGlowEl = el;
      return el;
    }

    getReactiveCoverEl(now) {
      if (this.cachedCoverEl && this.cachedCoverEl.isConnected) {
        return this.cachedCoverEl;
      }
      if (now - this.lastCoverQueryMs < 500) {
        return null;
      }
      this.lastCoverQueryMs = now;
      this.cachedCoverEl =
        document.querySelector('[data-testid="now-playing-widget"] [data-testid="cover-art-button"]') ||
        document.querySelector('.main-nowPlayingBar-left [data-testid="cover-art-image"]');
      return this.cachedCoverEl;
    }

    getCurrentTrackUri() {
      try {
        const s = Spicetify?.Platform?.PlayerAPI?.getState?.();
        if (s && s.item && s.item.uri) return s.item.uri;
      } catch (e) {}
      try {
        const t = Spicetify?.Player?.data?.item || Spicetify?.Player?.data?.track;
        if (t && t.uri) return t.uri;
      } catch (e) {}
      return "";
    }

    maybeFetchSpicetifyAudio() {
      const now = performance.now();
      if (now - this.lastWsMs < 1500) return;
      if (this.spicetifyFetching) return;
      if (typeof Spicetify === "undefined" || typeof Spicetify.getAudioData !== "function") return;
      const uri = this.getCurrentTrackUri();
      if (!uri || uri === this.spicetifyTrackUri) return;

      this.spicetifyTrackUri = uri;
      this.spicetifyFetching = true;
      Spicetify.getAudioData()
        .then((data) => {
          if (this.getCurrentTrackUri() !== uri) return;
          if (data && Array.isArray(data.segments) && data.segments.length > 0) {
            this.spicetifyAudio = data;
          } else {
            this.spicetifyAudio = null;
          }
        })
        .catch(() => {
          this.spicetifyAudio = null;
        })
        .finally(() => {
          this.spicetifyFetching = false;
        });
    }

    ingestWsAudio(data) {
      if (!data || data.type !== "audio" || !Array.isArray(data.bands)) return;
      for (let i = 0; i < 32; i++) {
        this.wsBands[i] = safeUnit(data.bands[i]);
      }
      this.wsBass = safeUnit(data.bass);
      this.wsMid = safeUnit(data.mid);
      this.wsTreble = safeUnit(data.treble);
      this.wsRms = safeUnit(data.rms);
      const k = safeUnit(data.kick);
      if (k > this.pendingKick) this.pendingKick = k;
      const b = safeBpm(data.bpm);
      if (b > 0) this.wsBpm = b;
      this.lastWsMs = performance.now();
      this.ensureAuxTick();
    }

    ensureAuxTick() {
      if (document.hidden) return;
      const cfg = this.settings.config;
      const visRunning = Boolean(window._weVisualizer && window._weVisualizer.animationId);
      const partRunning = Boolean(window._weParticles && window._weParticles.animationId);
      const needAux = !visRunning && !partRunning && isSpotifyPlaying() && (cfg.reactiveUI || cfg.catJamBpmSync);
      if (!needAux) return;
      if (this.auxRafId) return;

      this.auxLastTime = performance.now();
      const tick = (ts) => {
        const vRun = Boolean(window._weVisualizer && window._weVisualizer.animationId);
        const pRun = Boolean(window._weParticles && window._weParticles.animationId);
        const playing = isSpotifyPlaying();
        if (document.hidden || vRun || pRun || (!playing && this.uiBass < 0.004 && this.uiKick < 0.004)) {
          this.auxRafId = null;
          if (!playing) this.resetReactiveElements();
          return;
        }
        const dt = Math.min(0.05, Math.max(0.001, (ts - this.auxLastTime) / 1000));
        this.auxLastTime = ts;
        this.sampleFrame(dt, ts);
        this.auxRafId = requestAnimationFrame(tick);
      };
      this.auxRafId = requestAnimationFrame(tick);
    }

    stopAuxTick() {
      if (this.auxRafId) {
        cancelAnimationFrame(this.auxRafId);
        this.auxRafId = null;
      }
    }

    resetReactiveElements() {
      if (this.lastCoverScale !== 1 && this.cachedCoverEl && this.cachedCoverEl.isConnected) {
        this.cachedCoverEl.style.transform = "";
      }
      this.lastCoverScale = 1;
      const glowEl = this.reactiveGlowEl && this.reactiveGlowEl.isConnected
        ? this.reactiveGlowEl
        : document.getElementById("we-reactive-glow");
      if (glowEl && this.lastGlowOpacity !== 0) {
        glowEl.style.opacity = "0";
      }
      this.lastGlowOpacity = 0;
      this.uiBass = 0;
      this.uiKick = 0;
    }

    sampleSpicetifyFallback(sens) {
      const data = this.spicetifyAudio;
      if (!data || !Array.isArray(data.segments) || data.segments.length === 0) return null;
      let progressSec = 0;
      try {
        progressSec = (Number(Spicetify?.Player?.getProgress?.()) || 0) / 1000;
      } catch (e) {
        return null;
      }

      // Binary search active segment
      const segs = data.segments;
      let lo = 0;
      let hi = segs.length - 1;
      let seg = segs[0];
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (segs[mid].start <= progressSec) {
          seg = segs[mid];
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      const db = Number.isFinite(seg.loudness_max) ? seg.loudness_max : -24;
      const loud = safeUnit((db + 52) / 48);
      const pitches = Array.isArray(seg.pitches) && seg.pitches.length >= 12 ? seg.pitches : null;
      for (let i = 0; i < 32; i++) {
        const pVal = pitches ? safeUnit(pitches[i % 12]) : 0.5;
        const tilt = 0.72 + 0.28 * Math.sin((i / 31) * Math.PI);
        this.outBands[i] = safeUnit((0.25 + 0.75 * pVal) * loud * tilt * sens);
      }

      let bassSum = 0;
      for (let i = 0; i < 10; i++) bassSum += this.outBands[i];
      let midSum = 0;
      for (let i = 10; i < 23; i++) midSum += this.outBands[i];
      let trebSum = 0;
      for (let i = 23; i < 32; i++) trebSum += this.outBands[i];

      let kick = 0;
      if (Array.isArray(data.beats) && data.beats.length > 0) {
        let bLo = 0;
        let bHi = data.beats.length - 1;
        let bIdx = -1;
        while (bLo <= bHi) {
          const bMid = (bLo + bHi) >> 1;
          if (data.beats[bMid].start <= progressSec) {
            bIdx = bMid;
            bLo = bMid + 1;
          } else {
            bHi = bMid - 1;
          }
        }
        if (bIdx >= 0 && bIdx !== this.lastSpicetifyBeatIdx) {
          this.lastSpicetifyBeatIdx = bIdx;
          kick = safeUnit(Math.max(0.55, loud * sens));
        }
      }

      return {
        bass: safeUnit(bassSum / 10),
        mid: safeUnit(midSum / 13),
        treble: safeUnit(trebSum / 9),
        rms: safeUnit(loud * sens * 0.85),
        kick,
        bpm: safeBpm(data.track && data.track.tempo)
      };
    }

    sampleProceduralFallback(dt, sens) {
      this.procPhase += dt * 2.1;
      const beatNum = Math.floor(this.procPhase * 0.96);
      const beatFrac = (this.procPhase * 0.96) - beatNum;
      const kickEnv = Math.exp(-beatFrac * 7.5);
      let kick = 0;
      if (beatNum !== this.lastProcKickBeat) {
        this.lastProcKickBeat = beatNum;
        kick = safeUnit(0.62 * sens);
      }

      for (let i = 0; i < 32; i++) {
        const norm = i / 31;
        const bassWeight = Math.max(0, 1 - norm * 2.4);
        const harmonic = 0.22 + 0.42 * Math.abs(Math.sin(i * 0.37 + this.procPhase * 1.8) * Math.cos(i * 0.19 - this.procPhase * 1.15));
        const val = (harmonic + bassWeight * kickEnv * 0.48) * (0.65 + 0.35 * Math.sin(norm * Math.PI)) * sens;
        this.outBands[i] = safeUnit(val);
      }

      let bassSum = 0;
      for (let i = 0; i < 10; i++) bassSum += this.outBands[i];
      let midSum = 0;
      for (let i = 10; i < 23; i++) midSum += this.outBands[i];
      let trebSum = 0;
      for (let i = 23; i < 32; i++) trebSum += this.outBands[i];

      return {
        bass: safeUnit(bassSum / 10),
        mid: safeUnit(midSum / 13),
        treble: safeUnit(trebSum / 9),
        rms: safeUnit((bassSum / 10) * 0.6 + (midSum / 13) * 0.4),
        kick,
        bpm: 120
      };
    }

    sampleFrame(dt, now = performance.now()) {
      if (Math.abs(now - this.lastSampleStamp) < 2) {
        return this.currentFrame;
      }
      this.lastSampleStamp = now;

      const playing = isSpotifyPlaying();
      const sens = Math.min(2.0, Math.max(0.5, Number(this.settings.config.audioSensitivity) || 1.0));
      const wsFresh = (now - this.lastWsMs) < 1200;

      let source = wsFresh ? "wasapi" : "idle";
      let bass = 0;
      let mid = 0;
      let treble = 0;
      let rms = 0;
      let kick = 0;
      let bpm = wsFresh ? this.wsBpm : 0;

      if (!playing) {
        this.pendingKick = 0;
        for (let i = 0; i < 32; i++) this.outBands[i] = 0;
      } else if (wsFresh) {
        source = "wasapi";
        for (let i = 0; i < 32; i++) {
          this.outBands[i] = safeUnit(this.wsBands[i] * sens);
        }
        bass = safeUnit(this.wsBass * sens);
        mid = safeUnit(this.wsMid * sens);
        treble = safeUnit(this.wsTreble * sens);
        rms = safeUnit(this.wsRms * sens);
        kick = safeUnit(this.pendingKick * Math.min(1.35, sens));
        this.pendingKick = 0;
        bpm = this.wsBpm;
      } else {
        this.maybeFetchSpicetifyAudio();
        const spice = this.sampleSpicetifyFallback(sens);
        if (spice) {
          source = "spicetify";
          bass = spice.bass;
          mid = spice.mid;
          treble = spice.treble;
          rms = spice.rms;
          kick = spice.kick;
          bpm = spice.bpm;
        } else {
          source = "procedural";
          const proc = this.sampleProceduralFallback(dt, sens);
          bass = proc.bass;
          mid = proc.mid;
          treble = proc.treble;
          rms = proc.rms;
          kick = proc.kick;
          bpm = proc.bpm;
        }
      }

      let kickTriggered = false;
      if (playing && kick >= 0.35 && (now - this.lastKickTriggerMs) >= 180) {
        kickTriggered = true;
        this.lastKickTriggerMs = now;
      }

      // GPU-only Reactive UI: direct transform & opacity on 2 cached nodes (0 :root recalcs, 0 repaints)
      if (this.settings.config.reactiveUI) {
        const bassAlpha = 1 - Math.exp(-(playing ? 14 : 10) * dt);
        this.uiBass += ((playing ? bass : 0) - this.uiBass) * bassAlpha;
        if (kickTriggered) {
          this.uiKick = Math.min(1, Math.max(this.uiKick, kick));
        } else {
          this.uiKick *= Math.exp(-8.5 * dt);
          if (this.uiKick < 0.004) this.uiKick = 0;
        }
        const safeBass = safeUnit(this.uiBass);
        const safeKick = safeUnit(this.uiKick);

        const targetScale = playing || safeBass > 0.005 || safeKick > 0.005
          ? Math.round((1 + safeBass * 0.045 + safeKick * 0.045) * 1000) / 1000
          : 1;
        if (Math.abs(targetScale - this.lastCoverScale) >= 0.003 || (targetScale === 1 && this.lastCoverScale !== 1)) {
          const coverEl = this.getReactiveCoverEl(now);
          if (coverEl) {
            coverEl.style.transform = targetScale === 1 ? "" : `scale3d(${targetScale}, ${targetScale}, 1)`;
            this.lastCoverScale = targetScale;
          }
        }

        const isCyberpunk = this.settings.config.preset === "cyberpunk";
        const glowScale = isCyberpunk ? 0.92 : 0.62;
        const targetOpacity = playing || safeBass > 0.005 || safeKick > 0.005
          ? Math.round(Math.min(1, (safeBass * 0.65 + safeKick * 0.55) * glowScale) * 100) / 100
          : 0;
        if (Math.abs(targetOpacity - this.lastGlowOpacity) >= 0.015 || (targetOpacity === 0 && this.lastGlowOpacity !== 0)) {
          const glowEl = this.ensureReactiveGlowEl();
          if (glowEl) {
            glowEl.style.opacity = String(targetOpacity);
            this.lastGlowOpacity = targetOpacity;
          }
        }
      } else {
        this.resetReactiveElements();
      }

      this.currentFrame.playing = playing;
      this.currentFrame.source = source;
      this.currentFrame.bass = bass;
      this.currentFrame.mid = mid;
      this.currentFrame.treble = treble;
      this.currentFrame.rms = rms;
      this.currentFrame.kick = kick;
      this.currentFrame.kickTriggered = kickTriggered;
      this.currentFrame.bpm = bpm;

      // Expose sanitized audio telemetry globally for Cat-Jam (integrated + standalone)
      window.__WE_AUDIO_STATE__ = {
        playing,
        source,
        bass,
        mid,
        treble,
        rms,
        kick,
        bpm,
        catJamBpmSync: Boolean(this.settings.config.catJamBpmSync),
        timestamp: now
      };

      if (now - this.lastDispatchMs >= 120) {
        this.lastDispatchMs = now;
        if (window._catJamWidget && typeof window._catJamWidget.applyLiveBpm === "function") {
          window._catJamWidget.applyLiveBpm(bpm, playing);
        }
        try {
          window.dispatchEvent(new CustomEvent("we-audio-frame", { detail: window.__WE_AUDIO_STATE__ }));
        } catch (e) {}
      }

      // Refresh Modal source/BPM badges smoothly when modal is open
      if (now - this.lastBadgeMs >= 350 && window._weSettingsGUI && window._weSettingsGUI.isOpen) {
        this.lastBadgeMs = now;
        const srcPill = document.getElementById("we-audio-source-pill");
        if (srcPill) {
          srcPill.textContent = source === "wasapi" ? "WASAPI FFT" : (source === "spicetify" ? "Spicetify" : (playing ? "Tự động" : "Chờ nhạc"));
          srcPill.classList.toggle("active", source === "wasapi" && playing);
        }
        const bpmPill = document.getElementById("we-live-bpm-pill");
        if (bpmPill) {
          bpmPill.textContent = playing && bpm >= 40 ? `${Math.round(bpm)} BPM` : "-- BPM";
          bpmPill.classList.toggle("active", playing && bpm >= 40);
        }
      }

      return this.currentFrame;
    }
  }

  class AudioWaveVisualizer {
    constructor(settings, audioHub) {
      this.settings = settings;
      this.audioHub = audioHub;
      this.canvas = null;
      this.ctx = null;
      this.animationId = null;
      this.phase = 0;
      this.currentAmplitude = 0;
      this.targetAmplitude = 0;
      this.dpr = 1;
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.cachedGrad = null;
      this.cachedGradKey = "";
      this.pulseGlowSprite = null;
      this.pulseGlowAccent = "";

      // Real-spectrum 48-bar EMA + gravity peak-hold state
      this.maxBars = 48;
      this.barValues = new Float32Array(this.maxBars);
      this.peakValues = new Float32Array(this.maxBars);
      this.peakHold = new Float32Array(this.maxBars);
      this.peakVel = new Float32Array(this.maxBars);

      // 3-band wave EMA state
      this.smoothBass = 0;
      this.smoothMid = 0;
      this.smoothTreble = 0;

      // Kick shockwaves
      this.shockwaves = [];
      this.init();
    }

    init() {
      this.canvas = document.createElement("canvas");
      this.canvas.id = "we-sync-visualizer";
      this.canvas.style.cssText = "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:-1;contain:strict;will-change:transform;";
      document.body.appendChild(this.canvas);
      this.ctx = this.canvas.getContext("2d", { alpha: true }) || this.canvas.getContext("2d");
      if (!this.ctx) return;
      this.resize();

      window.addEventListener("resize", () => this.resize(), { passive: true });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this.stop();
        } else if (this.settings.config.visualizerEnabled && isSpotifyPlaying()) {
          this.start();
        }
      });

      const handlePlaybackChange = () => {
        const tryStart = () => {
          if (isSpotifyPlaying() && this.settings.config.visualizerEnabled && !document.hidden) {
            this.start();
          }
        };
        tryStart();
        setTimeout(tryStart, 160);
      };

      if (typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.addEventListener) {
        Spicetify.Player.addEventListener("onplaypause", handlePlaybackChange);
        Spicetify.Player.addEventListener("songchange", handlePlaybackChange);
      }
      if (typeof Spicetify !== "undefined" && Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Platform.PlayerAPI.getEvents) {
        try {
          Spicetify.Platform.PlayerAPI.getEvents().addListener("update", handlePlaybackChange);
        } catch (e) {}
      }

      this.settings.subscribe((cfg) => {
        if (cfg.visualizerEnabled && !document.hidden && isSpotifyPlaying()) {
          this.start();
        } else if (!cfg.visualizerEnabled) {
          this.stop();
          this.resetState();
          if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);
        }
      });

      if (this.settings.config.visualizerEnabled && isSpotifyPlaying()) {
        this.start();
      }
    }

    resetState() {
      this.currentAmplitude = 0;
      this.smoothBass = 0;
      this.smoothMid = 0;
      this.smoothTreble = 0;
      this.barValues.fill(0);
      this.peakValues.fill(0);
      this.peakHold.fill(0);
      this.peakVel.fill(0);
      this.shockwaves.length = 0;
    }

    resize() {
      if (!this.ctx) return;
      // Cap internal backing resolution to 1x DPR to avoid 4x pixel rasterization overhead on 2K/HiDPI screens
      this.dpr = Math.min(window.devicePixelRatio || 1, 1);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.cachedGrad = null;
      this.cachedGradKey = "";
    }

    ensurePulseGlowSprite(accent) {
      if (this.pulseGlowSprite && this.pulseGlowAccent === accent) return this.pulseGlowSprite;
      this.pulseGlowAccent = accent;
      const size = 64;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const g = c.getContext("2d");
      const r = size * 0.5;
      const grad = g.createRadialGradient(r, r, 2, r, r, r);
      grad.addColorStop(0, accent);
      grad.addColorStop(1, "transparent");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(r, r, r, 0, Math.PI * 2);
      g.fill();
      this.pulseGlowSprite = c;
      return c;
    }

    start() {
      if (this.animationId) return;
      if (this.audioHub) this.audioHub.stopAuxTick();
      let lastTime = performance.now();
      const loop = (timestamp) => {
        if (!this.settings.config.visualizerEnabled || document.hidden) {
          this.stop();
          return;
        }
        const dt = Math.min(0.05, Math.max(0.001, (timestamp - lastTime) / 1000));
        lastTime = timestamp;
        this.animationId = requestAnimationFrame(loop);
        this.render(dt, timestamp);
      };
      this.animationId = requestAnimationFrame(loop);
    }

    stop() {
      if (this.animationId) {
        cancelAnimationFrame(this.animationId);
        this.animationId = null;
      }
      if (this.audioHub) this.audioHub.ensureAuxTick();
    }

    getGradient(accent, baseline, amp, h) {
      const ampBucket = Math.max(24, Math.round(amp / 8) * 8);
      const key = `${accent}|${h}|${ampBucket}`;
      if (this.cachedGrad && this.cachedGradKey === key) return this.cachedGrad;
      const grad = this.ctx.createLinearGradient(0, baseline - ampBucket * 1.15, 0, h);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.72, accent);
      grad.addColorStop(1, "transparent");
      this.cachedGrad = grad;
      this.cachedGradKey = key;
      return grad;
    }

    sampleBandAt(bands, norm) {
      const pos = Math.min(31, Math.max(0, norm * 31));
      const i0 = Math.floor(pos);
      const i1 = Math.min(31, i0 + 1);
      const frac = pos - i0;
      const v = bands[i0] * (1 - frac) + bands[i1] * frac;
      return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    }

    render(dt = 1 / 60, timestamp = performance.now()) {
      const frame = this.audioHub ? this.audioHub.sampleFrame(dt, timestamp) : null;
      const isPlaying = frame ? frame.playing : isSpotifyPlaying();
      const maxAmp = this.settings.config.visualizerHeight || 110;
      this.targetAmplitude = isPlaying ? maxAmp : 0;
      const smoothAmp = 1 - Math.exp(-(isPlaying ? 8.0 : 9.5) * dt);
      this.currentAmplitude += (this.targetAmplitude - this.currentAmplitude) * smoothAmp;

      const targetBass = frame ? safeUnit(frame.bass) : 0;
      const targetMid = frame ? safeUnit(frame.mid) : 0;
      const targetTreble = frame ? safeUnit(frame.treble) : 0;
      const bands = frame ? frame.bands : null;

      const bAlpha = 1 - Math.exp(-(targetBass > this.smoothBass ? 22 : 9) * dt);
      const mAlpha = 1 - Math.exp(-(targetMid > this.smoothMid ? 20 : 9) * dt);
      const tAlpha = 1 - Math.exp(-(targetTreble > this.smoothTreble ? 24 : 11) * dt);
      this.smoothBass += (targetBass - this.smoothBass) * bAlpha;
      this.smoothMid += (targetMid - this.smoothMid) * mAlpha;
      this.smoothTreble += (targetTreble - this.smoothTreble) * tAlpha;

      const w = this.width;
      const h = this.height;
      this.ctx.clearRect(0, 0, w, h);

      const accent = this.settings.config.accentPrimary || "#1ed760";
      const visType = this.settings.config.visualizerType || "waves";
      const baseline = h - 72;

      if (visType === "bars") {
        const barCount = Math.min(48, Math.max(36, Math.round(w / 32)));
        const attack = 1 - Math.exp(-26 * dt);
        const release = 1 - Math.exp(-(isPlaying ? 10.5 : 13.5) * dt);
        let maxActive = 0;

        for (let i = 0; i < barCount; i++) {
          const norm = i / (barCount - 1);
          const target = isPlaying && bands ? this.sampleBandAt(bands, norm) : 0;
          const cur = this.barValues[i];
          const next = cur + (target - cur) * (target > cur ? attack : release);
          this.barValues[i] = next < 0.002 ? 0 : next;

          if (this.barValues[i] >= this.peakValues[i]) {
            this.peakValues[i] = this.barValues[i];
            this.peakVel[i] = 0;
            this.peakHold[i] = isPlaying ? 0.14 : 0;
          } else {
            if (isPlaying && this.peakHold[i] > 0) {
              this.peakHold[i] = Math.max(0, this.peakHold[i] - dt);
            } else {
              this.peakVel[i] += 2.35 * dt;
              this.peakValues[i] = Math.max(this.barValues[i], this.peakValues[i] - this.peakVel[i] * dt);
            }
          }
          if (!isPlaying && this.peakValues[i] < 0.003) this.peakValues[i] = 0;
          if (this.barValues[i] > maxActive) maxActive = this.barValues[i];
          if (this.peakValues[i] > maxActive) maxActive = this.peakValues[i];
        }

        if (!isPlaying && maxActive < 0.003) {
          this.resetState();
          this.stop();
          return;
        }

        const marginX = Math.max(16, w * 0.025);
        const usableW = Math.max(100, w - marginX * 2);
        const slotW = usableW / barCount;
        const barW = Math.max(5, slotW * 0.62);
        const grad = this.getGradient(accent, baseline, maxAmp, h);

        for (let i = 0; i < barCount; i++) {
          const val = this.barValues[i];
          const peak = this.peakValues[i];
          const x = marginX + i * slotW + (slotW - barW) * 0.5;

          if (val > 0.004) {
            const barH = Math.max(3, val * maxAmp * 1.18);
            const y = baseline - barH;
            this.ctx.fillStyle = grad;
            this.ctx.globalAlpha = 0.64;
            this.ctx.fillRect(x, y, barW, barH + 8);

            // Crisp luminous top edge on active bar
            this.ctx.fillStyle = accent;
            this.ctx.globalAlpha = 0.88;
            this.ctx.fillRect(x, y, barW, 2.5);
          }

          if (peak > 0.012) {
            const peakY = baseline - peak * maxAmp * 1.18 - 4;
            this.ctx.fillStyle = "#ffffff";
            this.ctx.globalAlpha = Math.min(0.95, 0.35 + peak * 0.7);
            this.ctx.fillRect(x, peakY, barW, 3);
            this.ctx.fillStyle = accent;
            this.ctx.globalAlpha = Math.min(0.75, 0.25 + peak * 0.55);
            this.ctx.fillRect(x - 1, peakY - 1, barW + 2, 5);
          }
        }
        this.ctx.globalAlpha = 1;
        return;
      }

      if (visType === "pulse") {
        if (isPlaying && frame && frame.kickTriggered) {
          this.shockwaves.push({
            progress: 0,
            strength: Math.max(0.55, frame.kick),
            speed: 1.05 + frame.kick * 0.35
          });
          if (this.shockwaves.length > 10) this.shockwaves.shift();
        }

        for (let i = this.shockwaves.length - 1; i >= 0; i--) {
          this.shockwaves[i].progress += dt * this.shockwaves[i].speed;
          if (this.shockwaves[i].progress >= 1) {
            this.shockwaves.splice(i, 1);
          }
        }

        if (!isPlaying && this.currentAmplitude < 0.5 && this.smoothBass < 0.01 && this.shockwaves.length === 0) {
          this.resetState();
          this.stop();
          return;
        }

        const cx = w * 0.5;
        const cy = baseline + 4;
        const bassLevel = Math.max(0, this.smoothBass);
        const midLevel = Math.max(0, this.smoothMid);

        // Breathing bass core glow rings (uses pre-rendered radial sprite, zero per-frame gradient allocation)
        const breathAmp = Math.max(this.currentAmplitude * 0.24, this.currentAmplitude * (0.28 + bassLevel * 0.85));
        if (breathAmp > 2) {
          const coreRx = w * (0.14 + bassLevel * 0.14);
          const coreRy = breathAmp;
          const glowSprite = this.ensurePulseGlowSprite(accent);

          this.ctx.save();
          this.ctx.beginPath();
          this.ctx.rect(0, 0, w, cy);
          this.ctx.clip();
          this.ctx.globalAlpha = Math.min(0.36, 0.08 + bassLevel * 0.26);
          this.ctx.drawImage(glowSprite, cx - coreRx * 1.15, cy - coreRy * 1.18, coreRx * 2.3, coreRy * 2.36);
          this.ctx.restore();

          // Primary breathing ring
          this.ctx.beginPath();
          this.ctx.ellipse(cx, cy, coreRx, coreRy, 0, Math.PI, Math.PI * 2);
          this.ctx.strokeStyle = accent;
          this.ctx.lineWidth = 2.5 + bassLevel * 2.5;
          this.ctx.globalAlpha = Math.min(0.88, 0.25 + bassLevel * 0.65);
          this.ctx.stroke();

          // Secondary mid-frequency breathing halo
          this.ctx.beginPath();
          this.ctx.ellipse(cx, cy, coreRx * (1.22 + midLevel * 0.18), coreRy * (1.16 + midLevel * 0.28), 0, Math.PI, Math.PI * 2);
          this.ctx.strokeStyle = accent;
          this.ctx.lineWidth = 1.6;
          this.ctx.globalAlpha = Math.min(0.55, 0.12 + midLevel * 0.42);
          this.ctx.stroke();
        }

        // Expanding kick-triggered shockwaves
        for (let i = 0; i < this.shockwaves.length; i++) {
          const sw = this.shockwaves[i];
          const ease = 1 - Math.pow(1 - sw.progress, 2.2);
          const fade = Math.pow(1 - sw.progress, 1.35);
          const rx = w * (0.14 + ease * 0.48);
          const ry = maxAmp * (0.36 + ease * (1.25 + sw.strength * 0.55));

          // Soft outer shockwave bloom
          this.ctx.beginPath();
          this.ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2);
          this.ctx.strokeStyle = accent;
          this.ctx.lineWidth = (7 - ease * 4) * sw.strength;
          this.ctx.globalAlpha = fade * 0.34;
          this.ctx.stroke();

          // Crisp inner shockwave edge
          this.ctx.beginPath();
          this.ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2);
          this.ctx.strokeStyle = "#ffffff";
          this.ctx.lineWidth = Math.max(1.2, (2.6 - ease * 1.4) * sw.strength);
          this.ctx.globalAlpha = fade * 0.78;
          this.ctx.stroke();
        }

        this.ctx.globalAlpha = 1;
        return;
      }

      // WAVES mode: 3 independent layers driven by Bass, Mid, and Treble
      if (!isPlaying && this.currentAmplitude < 0.5 && this.smoothBass < 0.005 && this.smoothMid < 0.005 && this.smoothTreble < 0.005) {
        this.resetState();
        this.stop();
        return;
      }

      this.phase += (1.45 + this.smoothBass * 1.65) * dt;
      const grad = this.getGradient(accent, baseline, maxAmp * 1.25, h);
      const step = Math.max(14, Math.floor(w / 92));

      const bassCurve = Math.pow(Math.max(0, this.smoothBass), 0.68);
      const midCurve = Math.pow(Math.max(0, this.smoothMid), 0.68);
      const trebleCurve = Math.pow(Math.max(0, this.smoothTreble), 0.65);

      const waveLayers = [
        {
          energy: Math.max(0.24, 0.20 + bassCurve * 1.05),
          freq: 0.0036,
          speed: 0.95,
          alpha: 0.48,
          strokeAlpha: 0.86,
          lineWidth: 2.8,
          bandLo: 0,
          bandHi: 9
        },
        {
          energy: Math.max(0.18, 0.16 + midCurve * 0.92),
          freq: 0.0066,
          speed: -1.35,
          alpha: 0.34,
          strokeAlpha: 0.70,
          lineWidth: 2.1,
          bandLo: 10,
          bandHi: 22
        },
        {
          energy: Math.max(0.14, 0.12 + trebleCurve * 0.82),
          freq: 0.0112,
          speed: 2.05,
          alpha: 0.24,
          strokeAlpha: 0.80,
          lineWidth: 1.6,
          bandLo: 23,
          bandHi: 31
        }
      ];

      this.ctx.fillStyle = grad;
      for (let idx = 0; idx < waveLayers.length; idx++) {
        const layer = waveLayers[idx];
        const amp = this.currentAmplitude * layer.energy;
        const phaseOffset = this.phase * layer.speed;
        const bandSpan = layer.bandHi - layer.bandLo;

        this.ctx.beginPath();
        this.ctx.moveTo(0, h);
        this.ctx.lineTo(0, baseline);

        let prevX = 0;
        let prevY = baseline;
        for (let x = 0; x <= w; x += step) {
          const normX = x / w;
          const envelope = Math.sin(normX * Math.PI);
          let bandMod = 0.45;
          if (bands) {
            const bPos = layer.bandLo + normX * bandSpan;
            const b0 = Math.floor(bPos);
            const b1 = Math.min(31, b0 + 1);
            bandMod = Math.pow(Math.max(0, bands[b0] * (1 - (bPos - b0)) + bands[b1] * (bPos - b0)), 0.75);
          }
          const harmonic = 0.50 + 0.50 * Math.sin(x * layer.freq + phaseOffset);
          const y = baseline - (0.36 + harmonic * 0.46 + bandMod * 0.52) * amp * envelope;
          if (x === 0) {
            this.ctx.lineTo(x, y);
          } else {
            const midX = (prevX + x) * 0.5;
            const midY = (prevY + y) * 0.5;
            this.ctx.quadraticCurveTo(prevX, prevY, midX, midY);
          }
          prevX = x;
          prevY = y;
        }

        this.ctx.lineTo(w, baseline);
        this.ctx.lineTo(w, h);
        this.ctx.closePath();

        this.ctx.globalAlpha = layer.alpha;
        this.ctx.fill();

        this.ctx.strokeStyle = idx === 2 ? "#ffffff" : accent;
        this.ctx.lineWidth = layer.lineWidth;
        this.ctx.globalAlpha = layer.strokeAlpha;
        this.ctx.stroke();
      }
      this.ctx.globalAlpha = 1;
    }
  }

  /* ==========================================================================
     3B. AUDIO-REACTIVE PARTICLE ENGINE (SNOW / BOKEH / SAKURA ON #we-sync-particles)
     ========================================================================== */
  class AudioParticleEngine {
    constructor(settings, audioHub) {
      this.settings = settings;
      this.audioHub = audioHub;
      this.canvas = null;
      this.ctx = null;
      this.animationId = null;
      this.dpr = 1;
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.particles = [];
      this.currentType = this.settings.config.particleType || "snow";
      this.windEnergy = 0;
      this.kickGust = 0;
      this.trebleSparkle = 0;
      this.snowSpriteNear = null;
      this.snowSpriteFar = null;
      this.sakuraSpriteNear = null;
      this.sakuraSpriteFar = null;
      this.bokehSprite = null;
      this.bokehSpriteAccent = "";
      this.init();
    }

    init() {
      this.canvas = document.createElement("canvas");
      this.canvas.id = "we-sync-particles";
      this.canvas.style.cssText = "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:0;contain:strict;will-change:transform;";
      document.body.appendChild(this.canvas);
      this.ctx = this.canvas.getContext("2d", { alpha: true }) || this.canvas.getContext("2d");
      if (!this.ctx) return;

      this.buildSprites();
      this.resize();
      this.syncPool(true);

      window.addEventListener("resize", () => this.resize(), { passive: true });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this.stop();
        } else if (this.settings.config.particlesEnabled) {
          this.start();
        }
      });

      this.settings.subscribe((cfg) => {
        const typeChanged = cfg.particleType !== this.currentType;
        this.currentType = cfg.particleType || "snow";
        if (typeChanged) {
          this.syncPool(true);
        } else {
          this.syncPool(false);
        }
        if (cfg.particlesEnabled && !document.hidden) {
          this.start();
        } else {
          this.stop();
          if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);
        }
      });

      if (this.settings.config.particlesEnabled && !document.hidden) {
        this.start();
      }
    }

    buildSprites() {
      const makeFlake = (size, coreAlpha, star) => {
        const c = document.createElement("canvas");
        c.width = size;
        c.height = size;
        const g = c.getContext("2d");
        const r = size * 0.5;
        const grad = g.createRadialGradient(r, r, 0, r, r, r);
        grad.addColorStop(0, `rgba(255, 255, 255, ${coreAlpha})`);
        grad.addColorStop(0.42, `rgba(225, 242, 255, ${coreAlpha * 0.72})`);
        grad.addColorStop(1, "rgba(210, 235, 255, 0)");
        g.fillStyle = grad;
        g.beginPath();
        g.arc(r, r, r, 0, Math.PI * 2);
        g.fill();
        if (star) {
          g.strokeStyle = "rgba(255, 255, 255, 0.45)";
          g.lineWidth = 1;
          for (let a = 0; a < 3; a++) {
            const ang = (a * Math.PI) / 3;
            g.beginPath();
            g.moveTo(r - Math.cos(ang) * r * 0.58, r - Math.sin(ang) * r * 0.58);
            g.lineTo(r + Math.cos(ang) * r * 0.58, r + Math.sin(ang) * r * 0.58);
            g.stroke();
          }
        }
        return c;
      };

      const makeSakura = (size, glowAlpha) => {
        const c = document.createElement("canvas");
        c.width = size;
        c.height = size;
        const g = c.getContext("2d");
        const cx = size * 0.5;
        const cy = size * 0.5;
        const r = size * 0.36;

        // Pre-baked soft radial halo inside offscreen sprite (zero runtime blur filter)
        const halo = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, size * 0.48);
        halo.addColorStop(0, `rgba(255, 182, 213, ${glowAlpha})`);
        halo.addColorStop(1, "rgba(255, 150, 195, 0)");
        g.fillStyle = halo;
        g.beginPath();
        g.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
        g.fill();

        const grad = g.createLinearGradient(cx - r, cy - r * 0.6, cx + r, cy + r * 0.6);
        grad.addColorStop(0, "#ffe4f0");
        grad.addColorStop(0.55, "#ffaacb");
        grad.addColorStop(1, "#ff78ab");
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(cx, cy - r * 0.68);
        g.bezierCurveTo(cx + r * 0.88, cy - r * 0.96, cx + r * 1.06, cy + r * 0.25, cx, cy + r * 0.74);
        g.bezierCurveTo(cx - r * 1.06, cy + r * 0.25, cx - r * 0.88, cy - r * 0.96, cx, cy - r * 0.68);
        g.fill();
        return c;
      };

      this.snowSpriteFar = makeFlake(32, 0.78, false);
      this.snowSpriteNear = makeFlake(32, 0.96, true);
      this.sakuraSpriteFar = makeSakura(32, 0.22);
      this.sakuraSpriteNear = makeSakura(48, 0.34);
    }

    ensureBokehSprite(accent) {
      if (this.bokehSprite && this.bokehSpriteAccent === accent) return this.bokehSprite;
      this.bokehSpriteAccent = accent;
      const size = 48;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const g = c.getContext("2d");
      const r = size * 0.5;
      const grad = g.createRadialGradient(r, r, 1, r, r, r);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.28, accent);
      grad.addColorStop(0.65, accent);
      grad.addColorStop(1, "transparent");
      g.fillStyle = grad;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.arc(r, r, r, 0, Math.PI * 2);
      g.fill();
      this.bokehSprite = c;
      return c;
    }

    resize() {
      if (!this.ctx) return;
      // Cap internal resolution to 1x DPR for 60fps performance on 2K/HiDPI screens
      this.dpr = Math.min(window.devicePixelRatio || 1, 1);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    createParticle(scatterFullScreen = true) {
      const type = this.currentType || "snow";
      const near = Math.random() < 0.42;
      const p = {
        layer: near ? 1 : 0,
        x: Math.random() * this.width,
        y: scatterFullScreen ? Math.random() * this.height : (type === "bokeh" ? this.height + 24 : -24),
        phase: Math.random() * Math.PI * 2,
        swaySpeed: 0.7 + Math.random() * 1.1,
        swayAmp: near ? (16 + Math.random() * 24) : (8 + Math.random() * 14),
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * (near ? 1.8 : 1.0),
        flipPhase: Math.random() * Math.PI * 2,
        flipSpeed: 1.1 + Math.random() * 1.5,
        twinkleOffset: Math.random() * Math.PI * 2,
        size: 4,
        vx: 0,
        vy: 0,
        alpha: 0.5
      };

      if (type === "snow") {
        p.size = near ? (5.5 + Math.random() * 4.5) : (2.6 + Math.random() * 2.6);
        p.vx = near ? (18 + Math.random() * 18) : (8 + Math.random() * 10);
        p.vy = near ? (42 + Math.random() * 26) : (20 + Math.random() * 16);
        p.alpha = near ? (0.58 + Math.random() * 0.28) : (0.24 + Math.random() * 0.22);
      } else if (type === "bokeh") {
        p.size = near ? (11 + Math.random() * 12) : (5 + Math.random() * 6);
        p.vx = (Math.random() - 0.5) * (near ? 16 : 8);
        p.vy = -(near ? (30 + Math.random() * 24) : (14 + Math.random() * 14));
        p.alpha = near ? (0.40 + Math.random() * 0.26) : (0.18 + Math.random() * 0.18);
      } else {
        // sakura
        p.size = near ? (7.5 + Math.random() * 5.0) : (4.2 + Math.random() * 3.0);
        p.vx = near ? (28 + Math.random() * 26) : (14 + Math.random() * 14);
        p.vy = near ? (36 + Math.random() * 24) : (18 + Math.random() * 16);
        p.alpha = near ? (0.64 + Math.random() * 0.24) : (0.28 + Math.random() * 0.22);
      }
      return p;
    }

    syncPool(resetAll = false) {
      const target = Math.min(120, Math.max(20, Math.round(Number(this.settings.config.particleDensity) || 45)));
      if (resetAll) {
        this.particles.length = 0;
      }
      while (this.particles.length < target) {
        this.particles.push(this.createParticle(true));
      }
      if (this.particles.length > target) {
        this.particles.length = target;
      }
    }

    start() {
      if (this.animationId) return;
      if (this.audioHub) this.audioHub.stopAuxTick();
      let lastTime = performance.now();
      const loop = (timestamp) => {
        if (!this.settings.config.particlesEnabled || document.hidden) {
          this.stop();
          return;
        }
        const dt = Math.min(0.05, Math.max(0.001, (timestamp - lastTime) / 1000));
        lastTime = timestamp;
        this.animationId = requestAnimationFrame(loop);
        this.render(dt, timestamp);
      };
      this.animationId = requestAnimationFrame(loop);
    }

    stop() {
      if (this.animationId) {
        cancelAnimationFrame(this.animationId);
        this.animationId = null;
      }
      if (this.audioHub) this.audioHub.ensureAuxTick();
    }

    drawSakuraPetal(p, alpha) {
      const ctx = this.ctx;
      const flip = 0.35 + 0.65 * Math.abs(Math.cos(p.flipPhase));
      const drawSize = p.size * 2.6;
      const half = drawSize * 0.5;
      const sprite = p.layer === 1 ? this.sakuraSpriteNear : this.sakuraSpriteFar;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(1, flip);
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, -half, -half, drawSize, drawSize);
      ctx.restore();
    }

    render(dt = 1 / 60, timestamp = performance.now()) {
      const frame = this.audioHub ? this.audioHub.sampleFrame(dt, timestamp) : null;
      const playing = frame ? frame.playing : isSpotifyPlaying();
      const bass = frame && playing ? safeUnit(frame.bass) : 0;
      const treble = frame && playing ? safeUnit(frame.treble) : 0;
      const kickVal = frame && playing ? safeUnit(frame.kick) : 0;
      const kickHit = Boolean(frame && playing && frame.kickTriggered);

      // Smooth audio wind, kick gust & treble sparkle envelopes
      this.windEnergy += (bass - this.windEnergy) * (1 - Math.exp(-8 * dt));
      if (kickHit) {
        this.kickGust = Math.min(1, Math.max(this.kickGust, kickVal));
      } else {
        this.kickGust *= Math.exp(-5.5 * dt);
        if (this.kickGust < 0.005) this.kickGust = 0;
      }
      this.trebleSparkle += (treble - this.trebleSparkle) * (1 - Math.exp(-12 * dt));

      const w = this.width;
      const h = this.height;
      const ctx = this.ctx;
      ctx.clearRect(0, 0, w, h);

      const type = this.currentType || "snow";
      const accent = this.settings.config.accentPrimary || "#1ed760";
      const bokehImg = type === "bokeh" ? this.ensureBokehSprite(accent) : null;
      const speedScale = playing ? 1.0 : 0.45; // Gentle calm drift when paused

      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const depthMult = p.layer === 1 ? 1.0 : 0.52;
        p.phase += p.swaySpeed * dt * (playing ? 1 + this.windEnergy * 0.65 : 0.55);

        if (type === "snow") {
          const gustX = (this.windEnergy * 78 + this.kickGust * 115) * depthMult;
          const gustY = (this.windEnergy * 24 + this.kickGust * 34) * depthMult;
          const swayX = Math.sin(p.phase) * p.swayAmp;
          p.x += (p.vx * speedScale + gustX + swayX * 0.55) * dt;
          p.y += (p.vy * speedScale + gustY) * dt;

          if (p.y > h + 24) {
            p.y = -20;
            p.x = Math.random() * w;
          }
          if (p.x > w + 24) p.x = -20;
          else if (p.x < -24) p.x = w + 20;

          const twinkle = 0.5 + 0.5 * Math.sin(timestamp * 0.006 + p.twinkleOffset);
          const sparkleBoost = playing ? this.trebleSparkle * 0.42 * twinkle : 0;
          const drawAlpha = Math.min(0.96, p.alpha + sparkleBoost);
          const drawSize = p.size * (1 + (playing ? this.trebleSparkle * 0.22 * twinkle : 0));
          const sprite = p.layer === 1 ? this.snowSpriteNear : this.snowSpriteFar;
          ctx.globalAlpha = drawAlpha;
          ctx.drawImage(sprite, p.x - drawSize, p.y - drawSize, drawSize * 2, drawSize * 2);
        } else if (type === "bokeh") {
          const riseBoost = playing ? (1 + this.windEnergy * 2.2 + this.kickGust * 1.8) : 0.45;
          const swayX = Math.sin(p.phase) * p.swayAmp * 0.65;
          p.x += (p.vx + swayX) * dt;
          p.y += p.vy * riseBoost * dt;

          if (p.y < -36) {
            p.y = h + 28;
            p.x = Math.random() * w;
          }
          if (p.x > w + 36) p.x = -28;
          else if (p.x < -36) p.x = w + 28;

          const pulseScale = 1 + (playing ? (this.windEnergy * 0.34 + this.kickGust * 0.28) * depthMult : 0);
          const drawR = p.size * pulseScale;
          ctx.globalAlpha = Math.min(0.88, p.alpha * (1 + (playing ? this.windEnergy * 0.45 : 0)));
          ctx.drawImage(bokehImg, p.x - drawR, p.y - drawR, drawR * 2, drawR * 2);
        } else {
          // sakura petals
          const gustX = (this.windEnergy * 95 + this.kickGust * 125) * depthMult;
          const gustY = (this.windEnergy * 22 + this.kickGust * 26) * depthMult;
          const swayX = Math.cos(p.phase) * p.swayAmp;
          p.x += (p.vx * speedScale + gustX + swayX * 0.7) * dt;
          p.y += (p.vy * speedScale + gustY) * dt;
          p.angle += (p.spin + (playing ? this.windEnergy * 1.4 : 0)) * dt;
          p.flipPhase += p.flipSpeed * (playing ? 1 + this.windEnergy * 0.9 : 0.5) * dt;

          if (p.y > h + 24) {
            p.y = -20;
            p.x = Math.random() * w;
          }
          if (p.x > w + 24) p.x = -20;
          else if (p.x < -24) p.x = w + 20;

          const drawAlpha = Math.min(0.92, p.alpha + (playing ? this.trebleSparkle * 0.16 : 0));
          this.drawSakuraPetal(p, drawAlpha);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  /* ==========================================================================
     4. CONSOLIDATED CAT-JAM WIDGET (RHYTHMIC BPM-AWARE DANCING CAT)
     ========================================================================== */
  class CatJamWidget {
    constructor(settings) {
      this.settings = settings;
      this.video = null;
      this.currentTrackUri = "";
      this.lastAppliedRate = 1.0;
      this.lastRateUpdateMs = 0;
      this.init();
    }

    init() {
      const isStandalone = () => Boolean(
        window._catJamStandaloneLoaded ||
        document.getElementById("catjam-settings") ||
        document.querySelector(".catjam-settings")
      );

      this.standaloneDelegated = isStandalone();
      this.settings.subscribe((cfg) => {
        this.updateAppearance(cfg);
      });

      if (this.standaloneDelegated) {
        console.log("[WE-Sync] Standalone cat-jam detected — bridging visibility & size controls from Modal.");
        this.updateAppearance(this.settings.config);
        return;
      }

      this.createVideoElement();

      const bindPlayer = () => {
        if (typeof Spicetify !== "undefined") {
          if (Spicetify.Player && Spicetify.Player.addEventListener) {
            Spicetify.Player.addEventListener("onplaypause", () => {
              this.ensureCorrectPlacement();
              this.syncPlayback();
            });
            Spicetify.Player.addEventListener("songchange", () => {
              this.ensureCorrectPlacement();
              this.syncTrackBpm();
            });
          }
          if (Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Platform.PlayerAPI.getEvents) {
            try {
              Spicetify.Platform.PlayerAPI.getEvents().addListener("update", () => {
                this.ensureCorrectPlacement();
                this.syncPlayback();
                this.syncTrackBpm();
              });
            } catch (e) {}
          }

          const playBtn = document.querySelector('button[data-testid="control-button-playpause"]');
          if (playBtn) {
            playBtn.addEventListener("click", () => {
              setTimeout(() => this.syncPlayback(), 100);
            });
          }

          this.syncPlayback();
          this.syncTrackBpm();
        } else {
          setTimeout(bindPlayer, 600);
        }
      };
      bindPlayer();

      this.settings.subscribe((cfg) => {
        this.updateAppearance(cfg);
      });
    }

    getIsPlaying() {
      try {
        if (typeof Spicetify !== "undefined" && Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Platform.PlayerAPI.getState) {
          const s = Spicetify.Platform.PlayerAPI.getState();
          if (s && typeof s.isPaused === "boolean") return !s.isPaused;
        }
      } catch (e) {}

      try {
        if (typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.isPlaying) {
          if (Spicetify.Player.isPlaying()) return true;
        }
      } catch (e) {}

      const btn = document.querySelector('button[data-testid="control-button-playpause"]');
      if (btn) {
        const label = (btn.getAttribute("aria-label") || "").toLowerCase();
        if (label.includes("pause") || label.includes("tạm dừng")) return true;
        if (label.includes("play") || label.includes("phát")) return false;
      }
      return false;
    }

    getCurrentTrack() {
      try {
        if (typeof Spicetify !== "undefined" && Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Platform.PlayerAPI.getState) {
          const s = Spicetify.Platform.PlayerAPI.getState();
          if (s && s.item) return s.item;
        }
      } catch (e) {}

      try {
        if (typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.data) {
          const t = Spicetify.Player.data.track || Spicetify.Player.data.item;
          if (t) return t;
        }
      } catch (e) {}

      return null;
    }

    createVideoElement(attempt = 0) {
      const target = document.querySelector(".main-nowPlayingBar-extraControls") ||
                     document.querySelector(".main-nowPlayingBar-right");
      if (!target) {
        if (!this._createVidTimer && attempt < 25) {
          this._createVidTimer = setTimeout(() => {
            this._createVidTimer = null;
            this.createVideoElement(attempt + 1);
          }, 500);
        }
        return;
      }

      let v = document.getElementById("catjam-webm");
      if (v) {
        if (v.parentElement !== target) {
          target.insertBefore(v, target.firstChild);
        }
        this.video = v;
        this.updateAppearance(this.settings.config);
        return;
      }

      v = document.createElement("video");
      v.id = "catjam-webm";
      v.loop = true;
      v.autoplay = true;
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.src = `http://127.0.0.1:${WE_CONFIG.WS_PORT}/catjam.webm`;
      v.title = "Cat Jam (Bấm để mở bảng điều khiển WE-Sync Studio)";
      v.style.cssText = `height:${this.settings.config.catJamSize || 42}px;width:auto;aspect-ratio:790/604;object-fit:contain;cursor:pointer;pointer-events:auto;transition:transform 0.15s ease, opacity 0.2s;display:${this.settings.config.catJamEnabled ? "inline-block" : "none"};`;

      v.addEventListener("click", (e) => {
        e.stopPropagation();
        if (window._weSettingsGUI) {
          window._weSettingsGUI.toggleModal();
        }
      });

      if (target.firstChild) {
        target.insertBefore(v, target.firstChild);
      } else {
        target.appendChild(v);
      }
      this.video = v;
      this.syncPlayback();
    }

    ensureCorrectPlacement() {
      if (!this.settings || !this.settings.config || !this.settings.config.catJamEnabled) return;
      const target = document.querySelector(".main-nowPlayingBar-extraControls") ||
                     document.querySelector(".main-nowPlayingBar-right");
      if (!target) return;
      let v = document.getElementById("catjam-webm");
      if (!v) {
        this.createVideoElement();
      } else if (v.parentElement !== target) {
        target.insertBefore(v, target.firstChild);
        this.video = v;
      }
    }

    updateAppearance(cfg) {
      const videos = Array.from(document.querySelectorAll("#catjam-webm, video#cat"));
      if (this.video && this.video.isConnected && !videos.includes(this.video)) {
        videos.push(this.video);
      }

      if (videos.length === 0) {
        if (!this.standaloneDelegated && cfg.catJamEnabled) {
          this.createVideoElement();
        }
        return;
      }

      if (!this.standaloneDelegated && cfg.catJamEnabled) {
        this.ensureCorrectPlacement();
      }

      videos.forEach((vid) => {
        this.video = vid;
        vid.style.setProperty("display", cfg.catJamEnabled ? "inline-block" : "none", "important");
        vid.style.setProperty("height", `${cfg.catJamSize}px`, "important");
        vid.style.setProperty("width", "auto", "important");
        vid.style.setProperty("aspect-ratio", "790 / 604", "important");
        if (cfg.catJamEnabled) {
          if (!cfg.catJamBpmSync && Math.abs((vid.playbackRate || 1) - 1.0) > 0.01) {
            vid.playbackRate = 1.0;
            this.lastAppliedRate = 1.0;
          }
          if (this.getIsPlaying()) vid.play().catch(() => {});
        } else {
          try { vid.pause(); } catch (e) {}
        }
      });
    }

    applyLiveBpm(bpm, playing) {
      if (!this.settings || !this.settings.config || !this.settings.config.catJamEnabled) return;
      const vid = this.video && this.video.isConnected
        ? this.video
        : document.querySelector("#catjam-webm, video#cat");
      if (!vid) return;
      this.video = vid;

      if (!this.settings.config.catJamBpmSync) {
        if (Math.abs((vid.playbackRate || 1) - 1.0) > 0.01) {
          vid.playbackRate = 1.0;
          this.lastAppliedRate = 1.0;
        }
        return;
      }

      if (!playing || !Number.isFinite(bpm) || bpm < 40) return;

      const now = performance.now();
      if (now - this.lastRateUpdateMs < 350) return;

      const rawRate = bpm / 135.48;
      const clampedRate = Math.min(1.65, Math.max(0.65, rawRate));
      const smoothedRate = this.lastAppliedRate * 0.6 + clampedRate * 0.4;
      if (Math.abs(smoothedRate - this.lastAppliedRate) >= 0.025) {
        const rounded = Math.round(smoothedRate * 100) / 100;
        try {
          vid.playbackRate = rounded;
          this.lastAppliedRate = rounded;
          this.lastRateUpdateMs = now;
        } catch (e) {}
      }
    }

    syncPlayback() {
      if (!this.video || !this.settings.config.catJamEnabled) return;
      const isPlaying = this.getIsPlaying();
      if (isPlaying) {
        this.video.play().catch(() => {});
      } else {
        this.video.pause();
      }
    }

    syncTrackBpm() {
      if (!this.video || !this.settings.config.catJamEnabled) return;
      const track = this.getCurrentTrack();
      if (!track || !track.uri) return;
      if (track.uri === this.currentTrackUri) return;
      this.currentTrackUri = track.uri;

      if (!this.settings.config.catJamBpmSync) {
        this.video.playbackRate = 1.0;
        this.lastAppliedRate = 1.0;
        this.syncPlayback();
        return;
      }

      let tempo = null;
      if (track.metadata && track.metadata.tempo) {
        tempo = parseFloat(track.metadata.tempo);
      }
      if (tempo && tempo > 40 && tempo < 300) {
        const rate = Math.min(1.65, Math.max(0.65, tempo / 135.48));
        this.video.playbackRate = rate;
        this.lastAppliedRate = rate;
      } else {
        this.video.playbackRate = 1.0;
        this.lastAppliedRate = 1.0;
      }
      this.syncPlayback();
    }
  }

  /* ==========================================================================
     5. DYNAMIC COLOR EXTRACTOR (WITH SAFE SPICETIFY POLLING)
     ========================================================================== */
  class DynamicColorExtractor {
    constructor(settings) {
      this.settings = settings;
      this.lastImgUrl = "";
      this.prevColorExtraction = this.settings.config.colorExtraction;
      this.offscreenCanvas = document.createElement("canvas");
      this.offscreenCanvas.width = 24;
      this.offscreenCanvas.height = 24;
      this.ctx = this.offscreenCanvas.getContext("2d", { willReadFrequently: true });
      this.init();
    }

    normalizeCoverUrl(raw) {
      if (typeof raw !== "string" || !raw.trim()) return null;
      const trimmed = raw.trim();
      if (trimmed.startsWith("spotify:image:")) {
        return `https://i.scdn.co/image/${trimmed.slice("spotify:image:".length)}`;
      }
      if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
        return trimmed;
      }
      return null;
    }

    init() {
      this.settings.subscribe((cfg) => {
        const enabled = Boolean(cfg.colorExtraction);
        if (enabled === this.prevColorExtraction) return;
        this.prevColorExtraction = enabled;
        this.lastImgUrl = "";
        if (!enabled) {
          if (cfg.preset !== "cyberpunk") {
            const def = WE_CONFIG.DEFAULT_SETTINGS;
            if (cfg.accentPrimary !== def.accentPrimary || cfg.accentGlow !== def.accentGlow) {
              this.settings.save({ accentPrimary: def.accentPrimary, accentGlow: def.accentGlow });
            }
          }
        } else {
          this.extractFromCurrentTrack(true);
        }
      });

      const bindSongChange = () => {
        if (typeof Spicetify !== "undefined") {
          if (Spicetify.Player && Spicetify.Player.addEventListener) {
            Spicetify.Player.addEventListener("songchange", () => this.extractFromCurrentTrack(false));
          }
          if (Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Platform.PlayerAPI.getEvents) {
            try {
              Spicetify.Platform.PlayerAPI.getEvents().addListener("update", () => this.extractFromCurrentTrack(false));
            } catch (e) {}
          }
          this.extractFromCurrentTrack(true);
        } else {
          setTimeout(bindSongChange, 500);
        }
      };
      bindSongChange();
    }

    applyExtractedRgb(r, g, b) {
      // Boost subtle dark/pastel shades slightly so accents stay luminous against dark glass
      const maxC = Math.max(r, g, b);
      const scale = maxC > 0 && maxC < 185 ? Math.min(1.45, 205 / maxC) : 1;
      const rr = Math.min(255, Math.round(r * scale));
      const gg = Math.min(255, Math.round(g * scale));
      const bb = Math.min(255, Math.round(b * scale));
      const primary = `rgb(${rr}, ${gg}, ${bb})`;
      const glow = `rgba(${rr}, ${gg}, ${bb}, 0.50)`;
      if (this.settings.config.accentPrimary !== primary || this.settings.config.accentGlow !== glow) {
        this.settings.save({ accentPrimary: primary, accentGlow: glow });
      }
    }

    extractFromCurrentTrack(force = false) {
      if (!this.settings.config.colorExtraction) return;

      let imgUrl = null;
      let trackUri = null;
      try {
        const pState = Spicetify?.Platform?.PlayerAPI?.getState?.();
        if (pState && pState.item) {
          trackUri = pState.item.uri || null;
          const imgs = pState.item.images;
          if (Array.isArray(imgs) && imgs.length > 0) {
            imgUrl = this.normalizeCoverUrl(imgs[0]?.url);
          }
          if (!imgUrl && pState.item.metadata) {
            const m = pState.item.metadata;
            imgUrl = this.normalizeCoverUrl(m.image_xlarge_url || m.image_large_url || m.image_url);
          }
        }
      } catch (e) {}

      if (!imgUrl) {
        const currentTrack = (typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.data) ?
                             (Spicetify.Player.data.track || Spicetify.Player.data.item) : null;
        if (currentTrack) {
          trackUri = trackUri || currentTrack.uri || null;
          if (currentTrack.metadata) {
            const meta = currentTrack.metadata;
            imgUrl = this.normalizeCoverUrl(meta.image_xlarge_url || meta.image_large_url || meta.image_url);
          }
        }
      }

      if (!imgUrl) {
        const imgEl = document.querySelector('[data-testid="cover-art-image"]') ||
                      document.querySelector('[data-testid="CoverSlotCollapsed__container"] img') ||
                      document.querySelector('.main-nowPlayingWidget-coverArt img');
        if (imgEl) imgUrl = this.normalizeCoverUrl(imgEl.currentSrc || imgEl.src);
      }

      if (!imgUrl) return;
      if (!force && imgUrl === this.lastImgUrl) return;
      this.lastImgUrl = imgUrl;

      const trySpicetifyColorFallback = () => {
        if (!this.settings.config.colorExtraction || imgUrl !== this.lastImgUrl) return;
        try {
          if (trackUri && typeof Spicetify !== "undefined" && typeof Spicetify.colorExtractor === "function") {
            Spicetify.colorExtractor(trackUri).then((colors) => {
              if (!this.settings.config.colorExtraction || imgUrl !== this.lastImgUrl) return;
              const hex = colors?.VIBRANT || colors?.LIGHT_VIBRANT || colors?.VIBRANT_NON_ALARMING || colors?.DESATURATED;
              if (typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex)) {
                const r = parseInt(hex.slice(1, 3), 16);
                const g = parseInt(hex.slice(3, 5), 16);
                const b = parseInt(hex.slice(5, 7), 16);
                this.applyExtractedRgb(r, g, b);
              }
            }).catch(() => {});
          }
        } catch (e) {}
      };

      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onerror = () => {
        if (this.lastImgUrl === imgUrl) this.lastImgUrl = "";
        trySpicetifyColorFallback();
      };
      img.onload = () => {
        if (!this.settings.config.colorExtraction || imgUrl !== this.lastImgUrl) return;
        try {
          this.ctx.drawImage(img, 0, 0, 24, 24);
          const imgData = this.ctx.getImageData(0, 0, 24, 24).data;
          let bestColor = null;
          let maxScore = -1;

          for (let i = 0; i < imgData.length; i += 4) {
            const r = imgData[i];
            const g = imgData[i + 1];
            const b = imgData[i + 2];

            const max = Math.max(r, g, b) / 255;
            const min = Math.min(r, g, b) / 255;
            const l = (max + min) / 2;
            if (l < 0.14 || l > 0.90) continue;

            const d = max - min;
            const s = d === 0 ? 0 : (l > 0.5 ? d / (2 - max - min) : d / (max + min));
            if (s < 0.16) continue;

            const score = s * 1.8 + (1 - Math.abs(l - 0.52));
            if (score > maxScore) {
              maxScore = score;
              bestColor = { r, g, b };
            }
          }

          if (bestColor) {
            this.applyExtractedRgb(bestColor.r, bestColor.g, bestColor.b);
          } else {
            trySpicetifyColorFallback();
          }
        } catch (e) {
          trySpicetifyColorFallback();
        }
      };
      img.src = imgUrl;
    }
  }

  /* ==========================================================================
     6. ZERO-CPU DOM CLASS INJECTION & OBSERVER (NO REPAINT THRASHING)
     ========================================================================== */
  function injectSyncClasses() {
    if (!document.body.classList.contains("we-sync-active")) {
      document.body.classList.add("we-sync-active");
    }
    if (!document.documentElement.classList.contains("we-sync-active")) {
      document.documentElement.classList.add("we-sync-active");
    }
  }

  let domObserver = null;
  let domThrottleTimer = null;

  function initDOMObserver() {
    injectSyncClasses();
    if (domObserver) {
      try { domObserver.disconnect(); } catch (e) {}
      domObserver = null;
    }

    domObserver = new MutationObserver(() => {
      if (domThrottleTimer) return;
      domThrottleTimer = setTimeout(() => {
        domThrottleTimer = null;
        injectSyncClasses();
        if (window._weSettingsGUI && typeof window._weSettingsGUI.createTopbarButton === "function") {
          if (!window._weSettingsGUI.topbarInjected && !document.getElementById("we-settings-btn") && !document.querySelector('button[aria-label*="Spotify x Wallpaper Engine Studio"]')) {
            window._weSettingsGUI.createTopbarButton();
          }
        }
        if (window._catJamWidget && typeof window._catJamWidget.ensureCorrectPlacement === "function") {
          window._catJamWidget.ensureCorrectPlacement();
        }
        ensureMediaContainers();
      }, 500);
    });

    domObserver.observe(document.body, { childList: true, subtree: false });
  }

  /* ==========================================================================
     7. WEBSOCKET SYNC CLIENT (MULTI-FORMAT WALLPAPER STREAMING & CODEC FALLBACK)
     ========================================================================== */
  function ensureMediaContainers() {
    let container = document.getElementById("we-sync-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "we-sync-container";
      container.style.cssText = "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:-2;overflow:hidden;";

      const img = document.createElement("img");
      img.id = "we-sync-img";
      img.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity 0.4s ease;pointer-events:none;z-index:-2;";

      const video = document.createElement("video");
      video.id = "we-sync-video";
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity 0.4s ease;pointer-events:none;z-index:-2;";

      const overlay = document.createElement("div");
      overlay.id = "we-sync-overlay";
      overlay.style.cssText = `position:absolute;top:0;left:0;width:100%;height:100%;background-color:rgba(0,0,0,${settingsManager.config.overlayOpacity});transition:background-color 0.3s ease;z-index:-1;pointer-events:none;`;

      container.appendChild(img);
      container.appendChild(video);
      container.appendChild(overlay);
      document.body.prepend(container);
    }
  }

  let activeWs = null;
  let isWsConnected = false;
  let lastMediaType = "";
  let lastAppliedMediaKey = "";
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let videoWatchdogTimer = null;
  let mediaRequestSeq = 0;

  function getWsConnectionState() {
    return isWsConnected || (!!activeWs && activeWs.readyState === WebSocket.OPEN);
  }

  function isSafeLocalMediaUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
    try {
      const parsed = new URL(rawUrl, `http://127.0.0.1:${WE_CONFIG.WS_PORT}`);
      return (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
    } catch (_) {
      return false;
    }
  }

  function updateConnectionStatus(isConnected) {
    isWsConnected = Boolean(isConnected);
    const statusEl = document.getElementById("we-conn-status");
    if (!statusEl) return;
    statusEl.textContent = "";
    const wrap = document.createElement("span");
    wrap.style.cssText = `color:${isWsConnected ? "#1ed760" : "#ff5555"};font-weight:600;display:inline-flex;align-items:center;gap:8px;`;
    const dot = document.createElement("span");
    dot.style.cssText = isWsConnected
      ? "display:inline-block;width:8px;height:8px;border-radius:50%;background:#1ed760;box-shadow:0 0 8px #1ed760;"
      : "display:inline-block;width:8px;height:8px;border-radius:50%;background:#ff5555;box-shadow:0 0 6px #ff5555;";
    const label = document.createElement("span");
    const mediaTag = lastMediaType && lastMediaType !== "none" ? ` · ${lastMediaType}` : "";
    label.textContent = isWsConnected
      ? `Đã kết nối Wallpaper Engine (Cổng ${WE_CONFIG.WS_PORT}${mediaTag})`
      : `Chưa kết nối máy chủ (Cổng ${WE_CONFIG.WS_PORT})`;
    wrap.appendChild(dot);
    wrap.appendChild(label);
    statusEl.appendChild(wrap);
  }

  function applyWallpaperMedia(data) {
    if (!data || !data.type) return;
    if (data.type !== lastMediaType) {
      lastMediaType = data.type;
      if (getWsConnectionState()) updateConnectionStatus(true);
    }
    ensureMediaContainers();
    const img = document.getElementById("we-sync-img");
    const video = document.getElementById("we-sync-video");
    if (!img || !video) return;

    const cleanBase = String(data.mediaHash || (data.url || data.mediaUrl || data.previewUrl || "").split("?")[0]);
    const readyFlag = data.type === "video" ? (data.videoReady === false ? "pending" : "ready") : "static";
    const mediaKey = `${data.type}|${cleanBase}|${readyFlag}`;
    const hasVisibleMedia = img.style.opacity === "1" || video.style.opacity === "1";
    if (mediaKey === lastAppliedMediaKey && hasVisibleMedia) {
      return;
    }
    lastAppliedMediaKey = mediaKey;

    const reqSeq = ++mediaRequestSeq;
    if (videoWatchdogTimer) {
      clearTimeout(videoWatchdogTimer);
      videoWatchdogTimer = null;
    }

    const unloadVideo = () => {
      video.oncanplay = null;
      video.onerror = null;
      video.style.opacity = "0";
      if (!video.paused) {
        try { video.pause(); } catch (e) {}
      }
      if (video.getAttribute("src")) {
        try {
          video.removeAttribute("src");
          video.load();
        } catch (e) {}
      }
    };

    const renderImage = (imgUrl, clearVideoHandlers = true) => {
      if (!isSafeLocalMediaUrl(imgUrl)) return;
      if (clearVideoHandlers) {
        unloadVideo();
      } else {
        video.style.opacity = "0";
        if (!video.paused) {
          try { video.pause(); } catch (e) {}
        }
      }
      const cleanExisting = (img.src || "").split("?")[0];
      const cleanNew = imgUrl.split("?")[0];
      if (cleanExisting !== cleanNew || !img.src || img.style.opacity !== "1") {
        img.onload = () => {
          if (reqSeq !== mediaRequestSeq) return;
          img.style.opacity = "1";
        };
        img.onerror = () => {
          if (reqSeq !== mediaRequestSeq) return;
          console.warn("[WE-Sync] Failed to load wallpaper image:", imgUrl);
        };
        img.src = imgUrl;
        if (img.complete && img.naturalWidth > 0) {
          img.style.opacity = "1";
        }
      } else {
        img.style.opacity = "1";
      }
    };

    if (data.type === "video") {
      const videoUrl = data.url || data.mediaUrl;
      const previewFallback = isSafeLocalMediaUrl(data.previewUrl)
        ? data.previewUrl
        : `http://127.0.0.1:${WE_CONFIG.WS_PORT}/preview?t=${Date.now()}`;

      // 1. Luôn hiển thị ngay ảnh preview chất lượng cao để nền Spotify KHÔNG BAO GIỜ bị đen
      renderImage(previewFallback, data.videoReady === false);

      // Nếu máy chủ đang chuyển mã MP4 -> WebM 1080p ở nền, giữ ảnh preview mượt và chờ WS đẩy videoReady=true
      if (data.videoReady === false || !isSafeLocalMediaUrl(videoUrl)) return;

      // 2. Phát video WebM đã sẵn sàng và crossfade mượt mà
      const cleanExisting = (video.src || "").split("?")[0];
      const cleanNew = videoUrl.split("?")[0];
      if (cleanExisting !== cleanNew || !video.src) {
        let canplayTriggered = false;
        videoWatchdogTimer = setTimeout(() => {
          videoWatchdogTimer = null;
          if (reqSeq === mediaRequestSeq && !canplayTriggered) {
            console.log("[WE-Sync] Video decode watchdog timeout trong CEF, duy trì ảnh nền chất lượng cao.");
          }
        }, 10000);

        video.onerror = () => {
          if (reqSeq !== mediaRequestSeq) return;
          canplayTriggered = true;
          if (videoWatchdogTimer) { clearTimeout(videoWatchdogTimer); videoWatchdogTimer = null; }
          video.style.opacity = "0";
          renderImage(previewFallback, false);
        };

        video.defaultMuted = true;
        video.muted = true;
        video.autoplay = true;
        video.loop = true;
        video.playsInline = true;
        video.src = videoUrl;
        video.oncanplay = () => {
          if (reqSeq !== mediaRequestSeq) return;
          canplayTriggered = true;
          if (videoWatchdogTimer) { clearTimeout(videoWatchdogTimer); videoWatchdogTimer = null; }
          video.play().then(() => {
            if (reqSeq !== mediaRequestSeq) return;
            img.style.opacity = "0";
            video.style.opacity = "1";
          }).catch(() => {
            if (reqSeq !== mediaRequestSeq) return;
            video.style.opacity = "0";
            img.style.opacity = "1";
          });
        };
      } else if (!video.paused && video.readyState >= 2) {
        img.style.opacity = "0";
        video.style.opacity = "1";
      }
    } else if (data.type === "image") {
      const imgUrl = data.url || data.mediaUrl;
      renderImage(imgUrl, true);
    } else if (data.type === "scene" || data.type === "web" || data.type === "pkg") {
      const targetUrl = data.url || data.previewUrl || data.mediaUrl || `http://127.0.0.1:${WE_CONFIG.WS_PORT}/preview?t=${Date.now()}`;
      renderImage(targetUrl, true);
    }
  }

  function fetchInitialWallpaper() {
    const url = `http://127.0.0.1:${WE_CONFIG.WS_PORT}/status?t=${Date.now()}`;
    fetch(url)
      .then((res) => res.json())
      .then((data) => {
        if (data && data.mediaType && data.mediaType !== "none" && (data.mediaUrl || data.previewUrl)) {
          applyWallpaperMedia({
            type: data.mediaType,
            mediaHash: data.mediaHash,
            videoReady: data.videoReady,
            url: data.mediaUrl,
            previewUrl: data.previewUrl
          });
        }
      })
      .catch(() => {});
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    const delay = Math.min(30000, Math.round(WE_CONFIG.RECONNECT_DELAY * Math.pow(1.6, Math.min(reconnectAttempts, 6))));
    reconnectAttempts++;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectWebSocket();
    }, delay);
  }

  function connectWebSocket(forceReconnect = false) {
    ensureMediaContainers();
    if (forceReconnect) reconnectAttempts = 0;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    if (activeWs) {
      try {
        activeWs.onopen = null;
        activeWs.onmessage = null;
        activeWs.onclose = null;
        activeWs.onerror = null;
        activeWs.close();
      } catch (e) {}
      activeWs = null;
    }

    if (reconnectAttempts === 0 || forceReconnect) {
      fetchInitialWallpaper();
    }

    try {
      const ws = new WebSocket(`ws://127.0.0.1:${WE_CONFIG.WS_PORT}`);
      activeWs = ws;

      ws.onopen = () => {
        reconnectAttempts = 0;
        console.log(`[WE-Sync] Đã kết nối Wallpaper Engine qua ws://127.0.0.1:${WE_CONFIG.WS_PORT}`);
        updateConnectionStatus(true);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data && data.type === "audio") {
            if (window._weAudioHub && typeof window._weAudioHub.ingestWsAudio === "function") {
              window._weAudioHub.ingestWsAudio(data);
            }
            return;
          }
          applyWallpaperMedia(data);
        } catch (e) {}
      };

      ws.onclose = () => {
        if (activeWs === ws) activeWs = null;
        updateConnectionStatus(false);
        scheduleReconnect();
      };

      ws.onerror = () => {
        try { ws.close(); } catch (e) {}
      };
    } catch (err) {
      updateConnectionStatus(false);
      scheduleReconnect();
    }
  }

  /* ==========================================================================
     8. BOOTSTRAPPER & GUARDED INITIALIZATION
     ========================================================================== */
  function bootstrap() {
    if (!document.body) {
      if (typeof window !== "undefined" && window.requestAnimationFrame) {
        window.requestAnimationFrame(bootstrap);
      } else {
        setTimeout(bootstrap, 50);
      }
      return;
    }
    if (window.__WE_SYNC_BOOTSTRAPPED__) return;
    window.__WE_SYNC_BOOTSTRAPPED__ = true;

    window.addEventListener("beforeunload", () => {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      if (domThrottleTimer) { clearTimeout(domThrottleTimer); domThrottleTimer = null; }
      if (videoWatchdogTimer) { clearTimeout(videoWatchdogTimer); videoWatchdogTimer = null; }
      if (window._weVisualizer && typeof window._weVisualizer.stop === "function") {
        try { window._weVisualizer.stop(); } catch (e) {}
      }
      if (window._weParticles && typeof window._weParticles.stop === "function") {
        try { window._weParticles.stop(); } catch (e) {}
      }
      if (window._weAudioHub && typeof window._weAudioHub.stopAuxTick === "function") {
        try { window._weAudioHub.stopAuxTick(); } catch (e) {}
      }
      if (domObserver) { try { domObserver.disconnect(); } catch (e) {} domObserver = null; }
      if (activeWs) {
        try { activeWs.onclose = null; activeWs.onerror = null; activeWs.close(); } catch (e) {}
        activeWs = null;
      }
    });

    // 1. Đồng bộ hình nền Wallpaper Engine cốt lõi: khởi tạo container và WebSocket ngay lập tức!
    try {
      injectSyncClasses();
      ensureMediaContainers();
      settingsManager.applyCSSVariables();
      connectWebSocket();
      console.log("[WE-Sync] Core Wallpaper Engine Sync kết nối thành công!");
    } catch (coreErr) {
      console.error("[WE-Sync] Core sync bootstrap error:", coreErr);
    }

    // 2. Các tính năng phụ trợ & UI Spicetify: chờ Spicetify Player & Platform nạp xong
    const initSpicetifyFeatures = () => {
      if (!window.Spicetify || !window.Spicetify.Player || !window.Spicetify.Platform?.PlayerAPI) {
        setTimeout(initSpicetifyFeatures, 150);
        return;
      }

      try {
        new WESettingsGUI(settingsManager);
      } catch (e) {
        console.error("[WE-Sync] WESettingsGUI error:", e);
      }

      try {
        window._weAudioHub = new AudioReactiveHub(settingsManager);
      } catch (e) {
        console.error("[WE-Sync] AudioReactiveHub error:", e);
      }

      try {
        window._weVisualizer = new AudioWaveVisualizer(settingsManager, window._weAudioHub);
      } catch (e) {
        console.error("[WE-Sync] AudioWaveVisualizer error:", e);
      }

      try {
        window._weParticles = new AudioParticleEngine(settingsManager, window._weAudioHub);
      } catch (e) {
        console.error("[WE-Sync] AudioParticleEngine error:", e);
      }

      try {
        window._weColorExtractor = new DynamicColorExtractor(settingsManager);
      } catch (e) {
        console.error("[WE-Sync] DynamicColorExtractor error:", e);
      }

      try {
        window._catJamWidget = new CatJamWidget(settingsManager);
      } catch (e) {
        console.error("[WE-Sync] CatJamWidget error:", e);
      }

      try {
        initDOMObserver();
      } catch (e) {
        console.error("[WE-Sync] initDOMObserver error:", e);
      }

      console.log("[WE-Sync] Studio Suite v3.3.0 Spicetify extensions initialized successfully.");
    };

    initSpicetifyFeatures();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
