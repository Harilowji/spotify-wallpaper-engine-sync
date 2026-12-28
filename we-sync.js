/**
 * Spotify x Wallpaper Engine Sync - Studio Suite v3.2.0 (Production Release)
 * Developed & Re-engineered by Harilowji (https://github.com/Harilowji)
 * 
 * Features & Optimizations:
 *  - Idempotent .we-sync-active Class Injection (Zero-CPU transparency without DOM repaint thrashing)
 *  - Multi-Format Wallpaper Engine Support (Seamless Video HTTP 206, Scene .pkg & Web .html fallback)
 *  - Automatic Video Codec Fallback (Gracefully renders preview thumbnail if CEF codec decoding fails)
 *  - Consolidated Cat-Jam Widget (Beat & tempo synchronized dancing cat with conflict protection)
 *  - Centralized State Manager with Dual Storage Persistence (Spicetify.LocalStorage & localStorage)
 *  - Multi-Layer Harmonic Audio Wave Visualizer (Canvas 2D 60FPS with W3C integer z-index -2)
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
      catJamEnabled: true,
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
      return {
        ...defaults,
        overlayOpacity: clampNum(src.overlayOpacity, 0, 0.9, defaults.overlayOpacity),
        glassBlur: clampNum(src.glassBlur, 0, 40, defaults.glassBlur),
        preset: allowedPresets.has(src.preset) ? src.preset : defaults.preset,
        visualizerEnabled: typeof src.visualizerEnabled === "boolean" ? src.visualizerEnabled : defaults.visualizerEnabled,
        visualizerType: allowedVisTypes.has(src.visualizerType) ? src.visualizerType : defaults.visualizerType,
        visualizerHeight: clampNum(src.visualizerHeight, 20, 300, defaults.visualizerHeight),
        catJamEnabled: typeof src.catJamEnabled === "boolean" ? src.catJamEnabled : defaults.catJamEnabled,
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
              <span class="we-badge">v3.2.0</span>
            </div>
            <button class="we-modal-close" id="we-modal-close-btn">&times;</button>
          </div>
          <div class="we-modal-tabs">
            <button class="we-tab-btn active" data-tab="tab-glass">🎨 Trong Suốt & Kính</button>
            <button class="we-tab-btn" data-tab="tab-vis">🌊 Sóng Nhạc Visualizer</button>
            <button class="we-tab-btn" data-tab="tab-widget">🐱 Cat-Jam & Nhịp Điệu</button>
            <button class="we-tab-btn" data-tab="tab-presets">✨ Presets & Màu Sắc</button>
          </div>
          <div class="we-modal-body">
            <!-- WE-SYNC CONNECTION STATUS BAR -->
            <div class="we-conn-bar" style="display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; margin-bottom: 14px; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 8px; font-size: 13px;">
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

            <!-- TAB 2: VISUALIZER -->
            <div class="we-tab-panel" id="tab-vis">
              <div class="we-switch-row">
                <span>Bật Sóng Nhạc Canvas Đa Lớp</span>
                <label class="we-switch">
                  <input type="checkbox" id="chk-vis" ${this.settings.config.visualizerEnabled ? "checked" : ""}>
                  <span class="we-switch-slider"></span>
                </label>
              </div>
              <div class="we-control-group">
                <div class="we-control-label">
                  <span>Kiểu Hiển Thị Sóng Nhạc</span>
                </div>
                <div class="we-vis-type-grid">
                  <button type="button" class="we-vis-type-btn" data-vis-type="waves">🌊 Sóng Mượt</button>
                  <button type="button" class="we-vis-type-btn" data-vis-type="bars">📊 Cột Nhịp</button>
                  <button type="button" class="we-vis-type-btn" data-vis-type="pulse">✨ Nhịp Đập</button>
                </div>
              </div>
              <div class="we-control-group">
                <div class="we-control-label">
                  <span>Biên Độ Chiều Cao Sóng</span>
                  <span id="lbl-vis-h">${this.settings.config.visualizerHeight}px</span>
                </div>
                <input type="range" class="we-slider" id="rng-vis-h" min="40" max="220" value="${this.settings.config.visualizerHeight}">
              </div>
            </div>

            <!-- TAB 3: CAT-JAM WIDGET -->
            <div class="we-tab-panel" id="tab-widget">
              <div class="we-switch-row">
                <span>Bật Chú Mèo Nhảy Cat-Jam</span>
                <label class="we-switch">
                  <input type="checkbox" id="chk-cat" ${this.settings.config.catJamEnabled ? "checked" : ""}>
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

      const chkCat = overlay.querySelector("#chk-cat");
      chkCat.addEventListener("change", (e) => {
        this.settings.save({ catJamEnabled: e.target.checked });
      });

      const rngCatSz = overlay.querySelector("#rng-cat-sz");
      const lblCatSz = overlay.querySelector("#lbl-cat-sz");
      rngCatSz.addEventListener("input", (e) => {
        const val = parseInt(e.target.value, 10);
        lblCatSz.textContent = `${val}px`;
        this.settings.save({ catJamSize: val });
      });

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

      const chkCat = overlay.querySelector("#chk-cat");
      if (chkCat) chkCat.checked = cfg.catJamEnabled;

      const rngCatSz = overlay.querySelector("#rng-cat-sz");
      const lblCatSz = overlay.querySelector("#lbl-cat-sz");
      if (rngCatSz && lblCatSz) {
        rngCatSz.value = cfg.catJamSize;
        lblCatSz.textContent = `${cfg.catJamSize}px`;
      }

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
     3. RHYTHMIC AUDIO WAVE VISUALIZER (CANVAS 2D 60FPS DELTA-TIME + CACHED GRADIENTS)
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

  class AudioWaveVisualizer {
    constructor(settings) {
      this.settings = settings;
      this.canvas = null;
      this.ctx = null;
      this.animationId = null;
      this.phase = 0;
      this.currentAmplitude = 0;
      this.targetAmplitude = 0;
      this.dpr = window.devicePixelRatio || 1;
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.cachedGrad = null;
      this.cachedGradKey = "";
      this.layers = [
        { freq: 0.0038, ampMult: 1.0, speed: 1.0, alpha: 0.46 },
        { freq: 0.0068, ampMult: 0.72, speed: -1.25, alpha: 0.32 },
        { freq: 0.0105, ampMult: 0.46, speed: 1.65, alpha: 0.22 }
      ];
      this.init();
    }

    init() {
      this.canvas = document.createElement("canvas");
      this.canvas.id = "we-sync-visualizer";
      this.canvas.style.cssText = "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:-1;will-change:transform;";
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
          this.currentAmplitude = 0;
          if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);
        }
      });

      if (this.settings.config.visualizerEnabled && isSpotifyPlaying()) {
        this.start();
      }
    }

    resize() {
      if (!this.ctx) return;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.cachedGrad = null;
      this.cachedGradKey = "";
    }

    start() {
      if (this.animationId) return;
      let lastTime = performance.now();
      const loop = (timestamp) => {
        if (!this.settings.config.visualizerEnabled || document.hidden) {
          this.stop();
          return;
        }
        const dt = Math.min(0.05, Math.max(0.001, (timestamp - lastTime) / 1000));
        lastTime = timestamp;
        this.animationId = requestAnimationFrame(loop);
        this.render(dt);
      };
      this.animationId = requestAnimationFrame(loop);
    }

    stop() {
      if (this.animationId) {
        cancelAnimationFrame(this.animationId);
        this.animationId = null;
      }
    }

    getGradient(accent, baseline, amp, h) {
      const ampBucket = Math.round(amp / 8) * 8;
      const key = `${accent}|${h}|${ampBucket}`;
      if (this.cachedGrad && this.cachedGradKey === key) return this.cachedGrad;
      const grad = this.ctx.createLinearGradient(0, baseline - ampBucket, 0, h);
      grad.addColorStop(0, accent);
      grad.addColorStop(1, "transparent");
      this.cachedGrad = grad;
      this.cachedGradKey = key;
      return grad;
    }

    render(dt = 1 / 60) {
      const isPlaying = isSpotifyPlaying();
      const maxAmp = this.settings.config.visualizerHeight || 100;
      this.targetAmplitude = isPlaying ? maxAmp : 0;
      const smooth = 1 - Math.exp(-5.0 * dt);
      this.currentAmplitude += (this.targetAmplitude - this.currentAmplitude) * smooth;

      const w = this.width;
      const h = this.height;
      this.ctx.clearRect(0, 0, w, h);

      if (this.currentAmplitude < 0.5) {
        if (!isPlaying) {
          this.stop(); // Stop loop when music is paused to achieve 0% idle CPU
        }
        return;
      }

      this.phase += 1.65 * dt;
      const accent = this.settings.config.accentPrimary || "#1ed760";
      const visType = this.settings.config.visualizerType || "waves";
      const baseline = h - 72;
      const grad = this.getGradient(accent, baseline, this.currentAmplitude, h);

      if (visType === "bars") {
        const barCount = Math.min(72, Math.max(32, Math.floor(w / 24)));
        const slotW = w / barCount;
        const barW = Math.max(4, slotW * 0.58);
        this.ctx.fillStyle = grad;
        for (let i = 0; i < barCount; i++) {
          const norm = i / (barCount - 1);
          const env = Math.sin(norm * Math.PI);
          const energy = 0.25 + 0.75 * Math.abs(Math.sin(i * 0.42 + this.phase * 1.9) * Math.cos(i * 0.21 - this.phase * 1.1));
          const barH = Math.max(6, this.currentAmplitude * energy * (0.35 + 0.65 * env));
          const x = i * slotW + (slotW - barW) * 0.5;
          const y = baseline - barH;
          this.ctx.globalAlpha = 0.58;
          this.ctx.fillRect(x, y, barW, barH + 10);
          this.ctx.globalAlpha = 0.9;
          this.ctx.fillStyle = accent;
          this.ctx.fillRect(x, y, barW, 3);
          this.ctx.fillStyle = grad;
        }
        this.ctx.globalAlpha = 1;
        return;
      }

      if (visType === "pulse") {
        const cx = w * 0.5;
        const cy = baseline;
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const pulse = ((this.phase * 0.45 + rIdx / 3) % 1);
          const rx = w * (0.14 + pulse * 0.44);
          const ry = this.currentAmplitude * (0.35 + pulse * 1.05);
          this.ctx.beginPath();
          this.ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2);
          this.ctx.strokeStyle = accent;
          this.ctx.lineWidth = 3 - rIdx * 0.6;
          this.ctx.globalAlpha = (1 - pulse) * 0.68;
          this.ctx.stroke();
        }
        this.ctx.globalAlpha = 1;
        return;
      }

      const step = Math.max(12, Math.floor(w / 108));
      this.ctx.fillStyle = grad;
      this.ctx.strokeStyle = accent;
      this.ctx.lineWidth = 2;
      for (let idx = 0; idx < this.layers.length; idx++) {
        const layer = this.layers[idx];
        const amp = this.currentAmplitude * layer.ampMult;
        const phaseOffset = this.phase * layer.speed;
        this.ctx.beginPath();
        this.ctx.moveTo(0, h);
        this.ctx.lineTo(0, baseline);

        for (let x = 0; x <= w; x += step) {
          const envelope = Math.sin((x / w) * Math.PI);
          const wave = 0.55 + 0.45 * Math.sin(x * layer.freq + phaseOffset);
          const y = baseline - wave * amp * envelope;
          this.ctx.lineTo(x, y);
        }

        this.ctx.lineTo(w, baseline);
        this.ctx.lineTo(w, h);
        this.ctx.closePath();

        this.ctx.globalAlpha = layer.alpha;
        this.ctx.fill();
        if (idx === 0) {
          this.ctx.globalAlpha = 0.72;
          this.ctx.stroke();
        }
      }
      this.ctx.globalAlpha = 1;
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
          if (this.getIsPlaying()) vid.play().catch(() => {});
        } else {
          try { vid.pause(); } catch (e) {}
        }
      });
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

      let tempo = null;
      if (track.metadata && track.metadata.tempo) {
        tempo = parseFloat(track.metadata.tempo);
      }
      if (tempo && tempo > 40 && tempo < 300) {
        const rate = Math.min(2.0, Math.max(0.5, tempo / 135.48));
        this.video.playbackRate = rate;
      } else {
        this.video.playbackRate = 1.0;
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

    const reqSeq = ++mediaRequestSeq;
    if (videoWatchdogTimer) {
      clearTimeout(videoWatchdogTimer);
      videoWatchdogTimer = null;
    }

    const renderImage = (imgUrl, clearVideoHandlers = true) => {
      if (!isSafeLocalMediaUrl(imgUrl)) return;
      if (clearVideoHandlers) {
        video.oncanplay = null;
        video.onerror = null;
      }
      video.style.opacity = "0";
      if (!video.paused) {
        try { video.pause(); } catch (e) {}
      }
      const cleanExisting = (img.src || "").split("?")[0];
      const cleanNew = imgUrl.split("?")[0];
      if (cleanExisting !== cleanNew || img.src !== imgUrl || !img.src || img.style.opacity !== "1") {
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
      renderImage(previewFallback, false);

      if (!isSafeLocalMediaUrl(videoUrl)) return;

      // 2. Thử phát video ngầm; nếu CEF giải mã được (WebM/VP9) sẽ chuyển sang video mượt mà
      const cleanExisting = (video.src || "").split("?")[0];
      const cleanNew = videoUrl.split("?")[0];
      if (cleanExisting !== cleanNew || video.src !== videoUrl || !video.src) {
        let canplayTriggered = false;
        videoWatchdogTimer = setTimeout(() => {
          videoWatchdogTimer = null;
          if (reqSeq === mediaRequestSeq && !canplayTriggered) {
            console.log("[WE-Sync] Video decode watchdog timeout trong CEF, duy trì ảnh nền chất lượng cao.");
          }
        }, 3000);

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
        window._weVisualizer = new AudioWaveVisualizer(settingsManager);
      } catch (e) {
        console.error("[WE-Sync] AudioWaveVisualizer error:", e);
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

      console.log("[WE-Sync] Studio Suite v3.2.0 Spicetify extensions initialized successfully.");
    };

    initSpicetifyFeatures();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
