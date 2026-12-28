/**
 * Spotify x Wallpaper Engine Sync - Studio Suite v3.1.1 (Production Release)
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
      return {
        ...defaults,
        overlayOpacity: clampNum(src.overlayOpacity, 0, 0.9, defaults.overlayOpacity),
        glassBlur: clampNum(src.glassBlur, 0, 40, defaults.glassBlur),
        preset: allowedPresets.has(src.preset) ? src.preset : defaults.preset,
        visualizerEnabled: typeof src.visualizerEnabled === "boolean" ? src.visualizerEnabled : defaults.visualizerEnabled,
        visualizerType: typeof src.visualizerType === "string" ? src.visualizerType : defaults.visualizerType,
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
      root.style.setProperty("--we-overlay-opacity", this.config.overlayOpacity);
      root.style.setProperty("--we-glass-blur", `${this.config.glassBlur}px`);
      root.style.setProperty("--we-accent-primary", this.config.accentPrimary);
      root.style.setProperty("--we-accent-glow", this.config.accentGlow);
      root.style.setProperty("--catjam-size", `${this.config.catJamSize}px`);

      const overlay = document.getElementById("we-sync-overlay");
      if (overlay) {
        overlay.style.backgroundColor = `rgba(0, 0, 0, ${this.config.overlayOpacity})`;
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
              <span class="we-badge">v3.1.1</span>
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
                <span style="color: #ff5555; font-weight: 600;">Chưa kết nối máy chủ (Cổng 8989)</span>
              </div>
              <button id="we-btn-reconnect" class="we-btn secondary" style="padding: 4px 12px; font-size: 12px; font-weight: 500; cursor: pointer; border-radius: 6px; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(255, 255, 255, 0.1); color: #fff; transition: all 0.2s ease;">Thử Kết Nối Lại</button>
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
          if (type === "pure") {
            this.settings.save({ overlayOpacity: 0.10, glassBlur: 0, preset: "pure" });
          } else if (type === "contrast") {
            this.settings.save({ overlayOpacity: 0.38, glassBlur: 8, preset: "contrast" });
          } else if (type === "frosted") {
            this.settings.save({ overlayOpacity: 0.22, glassBlur: 16, preset: "frosted" });
          } else if (type === "cyberpunk") {
            this.settings.save({ overlayOpacity: 0.18, glassBlur: 14, accentPrimary: "#00f0ff", accentGlow: "rgba(0, 240, 255, 0.55)", preset: "cyberpunk" });
          }
          this.syncUIValues();
        });
      });

      const resetBtn = overlay.querySelector("#we-reset-defaults-btn");
      let resetArmed = false;
      let resetTimer = null;
      resetBtn.addEventListener("click", () => {
        if (!resetArmed) {
          resetArmed = true;
          resetBtn.textContent = "Xác nhận đặt lại?";
          resetBtn.style.borderColor = "#ff5555";
          resetBtn.style.color = "#ff8080";
          clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            resetArmed = false;
            resetBtn.textContent = "Khôi Phục Mặc Định";
            resetBtn.style.borderColor = "";
            resetBtn.style.color = "";
          }, 4000);
          return;
        }
        clearTimeout(resetTimer);
        resetArmed = false;
        resetBtn.textContent = "Khôi Phục Mặc Định";
        resetBtn.style.borderColor = "";
        resetBtn.style.color = "";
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
     3. RHYTHMIC AUDIO WAVE VISUALIZER (CANVAS 2D 60FPS WITH INTEGER Z-INDEX -2)
     ========================================================================== */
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
      this.init();
    }

    init() {
      this.canvas = document.createElement("canvas");
      this.canvas.id = "we-sync-visualizer";
      this.canvas.style.cssText = "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:-2;";
      document.body.appendChild(this.canvas);
      this.ctx = this.canvas.getContext("2d");
      if (!this.ctx) return;
      this.resize();

      window.addEventListener("resize", () => this.resize(), { passive: true });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this.stop();
        } else if (this.settings.config.visualizerEnabled) {
          const isPlaying = typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.isPlaying();
          if (isPlaying) this.start();
        }
      });

      if (typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.addEventListener) {
        Spicetify.Player.addEventListener("onplaypause", () => {
          if (Spicetify.Player.isPlaying() && this.settings.config.visualizerEnabled && !document.hidden) {
            this.start();
          }
        });
      }

      this.settings.subscribe((cfg) => {
        const isPlaying = typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.isPlaying();
        if (cfg.visualizerEnabled && !document.hidden && isPlaying) {
          this.start();
        } else {
          this.stop();
          if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        }
      });

      const isPlaying = typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.isPlaying();
      if (this.settings.config.visualizerEnabled && isPlaying) {
        this.start();
      }
    }

    resize() {
      if (!this.ctx) return;
      this.dpr = window.devicePixelRatio || 1;
      this.canvas.width = window.innerWidth * this.dpr;
      this.canvas.height = window.innerHeight * this.dpr;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    start() {
      if (this.animationId) return;
      let lastTime = 0;
      const fpsInterval = 1000 / 30; // 30 FPS cap to preserve CPU & avoid GPU compositor freezing
      const loop = (timestamp) => {
        if (!this.settings.config.visualizerEnabled || document.hidden) {
          this.stop();
          return;
        }
        this.animationId = requestAnimationFrame(loop);
        const elapsed = timestamp - lastTime;
        if (elapsed >= fpsInterval) {
          lastTime = timestamp - (elapsed % fpsInterval);
          this.render();
        }
      };
      this.animationId = requestAnimationFrame(loop);
    }

    stop() {
      if (this.animationId) {
        cancelAnimationFrame(this.animationId);
        this.animationId = null;
      }
    }

    render() {
      const isPlaying = typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.isPlaying();
      const maxAmp = this.settings.config.visualizerHeight || 100;
      this.targetAmplitude = isPlaying ? maxAmp : 0;
      this.currentAmplitude += (this.targetAmplitude - this.currentAmplitude) * 0.08;

      const w = window.innerWidth;
      const h = window.innerHeight;
      this.ctx.clearRect(0, 0, w, h);

      if (this.currentAmplitude < 0.5) {
        if (!isPlaying) {
          this.stop(); // Stop loop when music is paused to achieve 0% idle CPU
        }
        return;
      }

      this.phase += 0.024;
      const accent = this.settings.config.accentPrimary || "#1ed760";

      const layers = [
        { freq: 0.0035, ampMult: 1.0, speed: 1.0, alpha: 0.28 },
        { freq: 0.0065, ampMult: 0.65, speed: -1.2, alpha: 0.20 },
        { freq: 0.010, ampMult: 0.38, speed: 1.6, alpha: 0.14 }
      ];

      layers.forEach((layer) => {
        this.ctx.beginPath();
        const baseline = h - 90;
        this.ctx.moveTo(0, h);
        this.ctx.lineTo(0, baseline);

        for (let x = 0; x <= w; x += 12) {
          const envelope = Math.sin((x / w) * Math.PI);
          const y = baseline - Math.sin(x * layer.freq + this.phase * layer.speed) * (this.currentAmplitude * layer.ampMult) * envelope;
          this.ctx.lineTo(x, y);
        }

        this.ctx.lineTo(w, h);
        this.ctx.closePath();

        const grad = this.ctx.createLinearGradient(0, baseline - this.currentAmplitude, 0, h);
        grad.addColorStop(0, accent);
        grad.addColorStop(1, "transparent");

        this.ctx.save();
        this.ctx.globalAlpha = layer.alpha;
        this.ctx.fillStyle = grad;
        this.ctx.fill();
        this.ctx.restore();
      });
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
      // Check if external cat-jam extension is already loaded to prevent dual controllers
      if (window._catJamStandaloneLoaded || document.querySelector(".catjam-settings")) {
        console.log("[WE-Sync] Standalone cat-jam extension detected. Delegating Cat-Jam widget to external extension.");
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
      if (!this.video) {
        if (cfg.catJamEnabled) this.createVideoElement();
        return;
      }
      this.ensureCorrectPlacement();
      this.video.style.display = cfg.catJamEnabled ? "inline-block" : "none";
      this.video.style.height = `${cfg.catJamSize}px`;
      this.video.style.width = "auto";
      this.video.style.aspectRatio = "790 / 604";
      if (cfg.catJamEnabled) {
        this.syncPlayback();
      } else {
        try { this.video.pause(); } catch (e) {}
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
      this.offscreenCanvas = document.createElement("canvas");
      this.offscreenCanvas.width = 16;
      this.offscreenCanvas.height = 16;
      this.ctx = this.offscreenCanvas.getContext("2d", { willReadFrequently: true });
      this.init();
    }

    init() {
      const bindSongChange = () => {
        if (typeof Spicetify !== "undefined") {
          if (Spicetify.Player && Spicetify.Player.addEventListener) {
            Spicetify.Player.addEventListener("songchange", () => this.extractFromCurrentTrack());
          }
          if (Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Platform.PlayerAPI.getEvents) {
            try {
              Spicetify.Platform.PlayerAPI.getEvents().addListener("update", () => this.extractFromCurrentTrack());
            } catch (e) {}
          }
          this.extractFromCurrentTrack();
        } else {
          setTimeout(bindSongChange, 500);
        }
      };
      bindSongChange();
    }

    extractFromCurrentTrack() {
      if (!this.settings.config.colorExtraction) return;

      let imgUrl = null;
      const currentTrack = (typeof Spicetify !== "undefined" && Spicetify.Player && Spicetify.Player.data) ?
                           (Spicetify.Player.data.track || Spicetify.Player.data.item) : null;
      if (currentTrack && currentTrack.metadata) {
        const meta = currentTrack.metadata;
        imgUrl = meta.image_xlarge_url || meta.image_large_url || meta.image_url;
      }

      if (!imgUrl) {
        const imgEl = document.querySelector('[data-testid="CoverSlotCollapsed__container"] img') || 
                      document.querySelector('.main-nowPlayingWidget-coverArt img');
        if (imgEl) imgUrl = imgEl.currentSrc || imgEl.src;
      }

      if (!imgUrl || imgUrl === this.lastImgUrl) return;
      this.lastImgUrl = imgUrl;

      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          this.ctx.drawImage(img, 0, 0, 16, 16);
          const imgData = this.ctx.getImageData(0, 0, 16, 16).data;
          let bestColor = null;
          let maxScore = -1;

          for (let i = 0; i < imgData.length; i += 4) {
            const r = imgData[i];
            const g = imgData[i + 1];
            const b = imgData[i + 2];

            const max = Math.max(r, g, b) / 255;
            const min = Math.min(r, g, b) / 255;
            const l = (max + min) / 2;
            if (l < 0.16 || l > 0.88) continue;

            const d = max - min;
            const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (s < 0.22) continue;

            const score = s * 1.6 + (1 - Math.abs(l - 0.5));
            if (score > maxScore) {
              maxScore = score;
              bestColor = { r, g, b };
            }
          }

          if (bestColor) {
            const primary = `rgb(${bestColor.r}, ${bestColor.g}, ${bestColor.b})`;
            const glow = `rgba(${bestColor.r}, ${bestColor.g}, ${bestColor.b}, 0.45)`;
            this.settings.save({ accentPrimary: primary, accentGlow: glow });
          }
        } catch (e) {}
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
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let videoWatchdogTimer = null;
  let mediaRequestSeq = 0;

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
    const statusEl = document.getElementById("we-conn-status");
    if (statusEl) {
      if (isConnected) {
        statusEl.innerHTML = `<span style="color: #1ed760; font-weight: 600; display: inline-flex; align-items: center; gap: 6px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#1ed760;box-shadow:0 0 8px #1ed760;"></span> Đã kết nối Wallpaper Engine</span>`;
      } else {
        statusEl.innerHTML = `<span style="color: #ff5555; font-weight: 600; display: inline-flex; align-items: center; gap: 6px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#ff5555;"></span> Chưa kết nối máy chủ (Cổng 8989)</span>`;
      }
    }
  }

  function applyWallpaperMedia(data) {
    if (!data || !data.type) return;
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
        new DynamicColorExtractor(settingsManager);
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

      console.log("[WE-Sync] Studio Suite v3.1.1 Spicetify extensions initialized successfully.");
    };

    initSpicetifyFeatures();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
