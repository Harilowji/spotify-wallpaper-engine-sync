<div align="center">

# 🎵 Spotify x Wallpaper Engine Sync `v3.3.0`

[![Version](https://img.shields.io/badge/version-3.3.0-1ED760?style=for-the-badge&logo=spotify&logoColor=white)](https://github.com/Harilowji/spotify-wallpaper-engine-sync/releases)
[![WASAPI FFT](https://img.shields.io/badge/WASAPI_FFT-40Hz_Native-00D4FF?style=for-the-badge&logo=windows&logoColor=white)](#-hiệu-năng--kiến-trúc)
[![CPU](https://img.shields.io/badge/CPU-0.017%25_Active_%7C_0%25_Idle-10B981?style=for-the-badge)](#-hiệu-năng--kiến-trúc)
[![Spicetify](https://img.shields.io/badge/Spicetify-v2.45+-FF6B6B?style=for-the-badge)](https://spicetify.app/)
[![Platform](https://img.shields.io/badge/Windows-10_%7C_11-0078D6?style=for-the-badge&logo=windows&logoColor=white)](https://www.microsoft.com/windows)
[![License](https://img.shields.io/badge/License-MIT-9966FF?style=for-the-badge)](LICENSE)
[![Stars](https://img.shields.io/github/stars/Harilowji/spotify-wallpaper-engine-sync?style=for-the-badge&logo=github&color=FFD700)](https://github.com/Harilowji/spotify-wallpaper-engine-sync/stargazers)
[![Forks](https://img.shields.io/github/forks/Harilowji/spotify-wallpaper-engine-sync?style=for-the-badge&logo=github&color=00B4D8)](https://github.com/Harilowji/spotify-wallpaper-engine-sync/network/members)

**Đồng bộ hình nền Wallpaper Engine (Video & Scene `.pkg` v2) vào Spotify Desktop với giao diện kính mờ trong suốt 100%, phổ âm thanh Windows WASAPI FFT 40Hz thực và hạt bay 60 FPS siêu nhẹ.**

<br/>

![Spotify x Wallpaper Engine Sync v3.3.0 Preview](assets/preview.png)

*Giao diện Spotify v3.3.0 hiển thị danh sách phát và Now Playing View trên nền Wallpaper Engine trong suốt, kết hợp 48 cột phổ WASAPI thực, tuyết rơi ❄️, Dynamic Color theo bìa đĩa và Cat-Jam.*

<br/>

[⚡ Cài Đặt 1-Click](#-cài-đặt-1-click) • [🎨 Visual Showcase](#-visual-showcase) • [⚙️ Hiệu Năng & Kiến Trúc](#️-hiệu-năng--kiến-trúc) • [🔧 Cấu Hình & Khắc Phục](#-tùy-chỉnh-khắc-phục--tài-liệu-mở-rộng) • [🌍 English Quickstart](#-tùy-chỉnh-khắc-phục--tài-liệu-mở-rộng)

</div>

---

## ⚡ Cài Đặt 1-Click

> **Zero-Touch Installer (`setup.ps1`)** — Không cần cài tay từng công cụ.

1. Nhấn **`Win + X`** → chọn **Terminal** (hoặc **PowerShell**).
2. Dán lệnh sau và nhấn **Enter**:

```powershell
iwr -useb https://raw.githubusercontent.com/Harilowji/spotify-wallpaper-engine-sync/main/setup.ps1 | iex
```

3. Trình cài đặt tự động hoàn tất 100%: chuyển Spotify Microsoft Store sang bản Desktop chuẩn, cài sẵn `Node.js` / `FFmpeg` / `Spicetify` nếu thiếu, khóa Spotify Auto-Update, nạp `TransparentTheme` + `we-sync.js` + `adblock.js` + `Cat-Jam`, đăng ký máy chủ chạy ngầm (`127.0.0.1:8989`) và tự mở Spotify.

<details>
<summary><b>📦 Cách cài thủ công (Tải ZIP hoặc Git Clone)</b></summary>

* **Từ ZIP:** Tải tại [Releases](https://github.com/Harilowji/spotify-wallpaper-engine-sync/releases) (hoặc **Code → Download ZIP**) → **Extract All** ra thư mục thường → nhấp đúp **`install.bat`**.
* **Từ Git:**
  ```bash
  git clone https://github.com/Harilowji/spotify-wallpaper-engine-sync.git
  cd spotify-wallpaper-engine-sync
  install.bat
  ```

</details>

---

## 🎨 Visual Showcase

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/showcase_modal.jpg" alt="Studio Settings Modal Tab 2" width="100%" />
      <br/><br/>
      <strong>🎛️ Studio Settings Modal (<code>Alt + S</code>) — WASAPI FFT & Hạt Bay</strong><br/>
      <sub>Modal cài đặt Studio mở Tab 2 (<em>Sóng Nhạc &amp; Hạt</em>) trên nền kính mờ với trạng thái kết nối Wallpaper Engine cổng 8989, chọn nhanh 3 chế độ sóng thực (Cột Nhịp / Sóng Mượt / Nhịp Đập), 3 loại hạt bay 2 lớp (❄️ / ✨ / 🌸) và thanh trượt chiều cao, độ nhạy, mật độ theo thời gian thực.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/showcase_cyberpunk.jpg" alt="Cyberpunk Neon Preset with Shockwave and Bokeh" width="100%" />
      <br/><br/>
      <strong>⚡ Cyberpunk Neon Preset + Nhịp Đập Shockwave + Đốm Sáng ✨</strong><br/>
      <sub>Preset <b>Cyberpunk Neon</b> với viền phát sáng cyan rực rỡ trên nền kính mờ phân lớp, kết hợp hiệu ứng shockwave nhịp đập theo kick/bass ở thanh phát nhạc và các đốm sáng bokeh chuyển động mượt 60 FPS.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/showcase_waves_sakura.jpg" alt="Pure Transparent Lyrics with 3-Band Waves and Sakura" width="100%" />
      <br/><br/>
      <strong>🌸 Pure Transparent Lyrics + Sóng Mượt 3-Band + Cánh Hoa</strong><br/>
      <sub>Màn hình <b>Pure Lyrics</b> trong suốt 100% hiển thị lời bài hát nổi bật trên nền Wallpaper Engine anime, kết hợp sóng mượt 3 dải tần (Bass / Mid / Treble), cánh hoa sakura rơi theo nhạc và chú mèo Cat-Jam đồng bộ tốc độ theo BPM thực.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/showcase_dashboard.jpg" alt="Live Diagnostics Dashboard at 127.0.0.1:8989" width="100%" />
      <br/><br/>
      <strong>📊 Scene <code>.pkg</code> v2 &amp; Live Diagnostics Dashboard (<code>/</code>)</strong><br/>
      <sub>Trang giám sát trực tiếp tại <code>http://127.0.0.1:8989/</code> hiển thị Live Wallpaper Preview trích xuất từ Scene <code>.pkg</code> v2, thanh đo Bass / Mid / Treble / BPM từ WASAPI Audio Bridge, kiểm tra luồng Cat-Jam HTTP 206 và nhật ký JSON WebSocket.</sub>
    </td>
  </tr>
</table>

### Điểm nổi bật của bản `v3.3.0`
* **Windows WASAPI Loopback FFT 40Hz thực:** `we_audio_fft.exe` bắt trực tiếp âm thanh hệ thống, phân tích 32 dải tần + Kick + BPM (đẩy lên 48 cột peak-hold, sóng mượt 3-band hoặc shockwave nhịp đập).
* **Hạt bay 2 lớp phản ứng theo nhạc:** ❄️ Tuyết rơi, ✨ Đốm sáng Bokeh và 🌸 Cánh hoa Sakura tăng tốc nhẹ theo nhịp kick/bass.
* **Studio Modal `Alt + S` & Đổi nhanh `Alt + T`:** 4 presets (*Pure 100% Transparent*, *Crystal Contrast*, *Frosted Spatial*, *Cyberpunk Neon*), trích xuất màu chủ đạo từ ảnh bìa đĩa (**Dynamic Color**), **Cat-Jam BPM Sync** và tích hợp sẵn **Adblockify**.
* **Scene `.pkg` v2 & Smart Fallback:** Giải nén trực tiếp texture chất lượng cao từ Workshop Scene `.pkg`, phát video nguyên bản qua HTTP 206 Range Streaming (chuyển mã WebM tự động khi cần) và tự chuyển sang hình nền Windows Desktop nếu bạn tắt Wallpaper Engine.

---

## ⚙️ Hiệu Năng & Kiến Trúc

### 📊 Số Liệu Thực Đo
| Hạng mục | Kết quả | Chi tiết kỹ thuật |
| :--- | :--- | :--- |
| **CPU khi đang phát nhạc** | **`0.017% CPU`** | Native C# WASAPI Loopback FFT 40Hz + render Canvas tối ưu |
| **CPU khi đóng Spotify** | **`0% CPU`** | Audio Bridge tự động tắt về trạng thái `idle` khi 0 WebSocket clients |
| **Canvas 60 FPS Render** | **`0 shadowBlur`** | Loại bỏ hoàn toàn `shadowBlur` tốn GPU, cache gradient sẵn theo accent |
| **DOM Style Recalc** | **`0 :root recalc`** | Không ghi biến CSS toàn cục mỗi frame; chỉ đẩy lớp composite GPU |
| **Kiểm thử tự động (CI)** | **`11/11 tests pass`** | `npm test` + kiểm tra cú pháp toàn bộ `.js` qua GitHub Actions |

### 🏗️ Kiến Trúc 4 Thành Phần
| Thành phần | Tệp chính | Vai trò |
| :--- | :--- | :--- |
| **Local Sync Daemon** | `WESyncServer.js`, `server/*.js` | Máy chủ HTTP & WebSocket (RFC 6455) thuần Node.js tại `127.0.0.1:8989`; dò Wallpaper Engine đa ổ đĩa/Steam VDF, giải mã Scene `.pkg` v2, stream video HTTP 206, cung cấp Diagnostics Dashboard `/`. |
| **WASAPI Audio Bridge** | `server/audio_fft.js` → `we_audio_fft.exe` | Biên dịch tự động bằng `csc.exe` có sẵn trên Windows vào cache; đọc WASAPI Loopback 40Hz (FFT 32-band, Bass/Mid/Treble, RMS, Kick, BPM) và ngủ hoàn toàn khi Spotify đóng. |
| **Spicetify Client** | `we-sync.js`, `user.css`, `color.ini`, `adblock.js` | Giao diện kính mờ trong suốt 100%, Studio Modal `Alt + S`, Visualizer 60 FPS, Particles 2 lớp, Dynamic Color, Pure Lyrics, Cat-Jam BPM Sync và chặn quảng cáo. |
| **Lifecycle & Shield** | `setup.ps1`, `install.bat`, `update_spotify.bat`, `patch-spotify-1.3.5.js` | Cài đặt 1-Click, khóa Spotify Auto-Update bằng ACL, PE Auto-Healer nhận diện phiên bản Spotify `<15ms` và dọn sạch `we_audio_fft.exe` trước khi nâng cấp. |

---

## 🔧 Tùy Chỉnh, Khắc Phục & Tài Liệu Mở Rộng

<details>
<summary><b>⌨️ Phím Tắt Trong Spotify</b></summary>

| Phím tắt | Tác dụng |
| :--- | :--- |
| **`Alt + S`** | Mở / đóng **Spotify x Wallpaper Engine Studio Modal** (4 tab cấu hình trực quan). |
| **`Alt + T`** | Chuyển nhanh giữa các chế độ hiển thị (*Pure Transparent* / *Crystal Contrast* / *Frosted Spatial*). |
| **`Esc`** | Đóng Studio Modal ngay lập tức. |

</details>

<details>
<summary><b>🔄 Khắc Phục Khi Spotify Update & Xử Lý Lỗi Nhanh</b></summary>

Nhờ **Anti-Update Shield**, Spotify bị khóa không tự cập nhật ngầm gây mất giao diện. Khi cần nâng cấp chủ động hoặc phục hồi:

* **Nâng cấp Spotify an toàn:** Chạy **`update_spotify.bat`** (tự mở khóa, cập nhật Spotify mới nhất, áp dụng lại Spicetify + bản vá và bật lại khiên khóa).
* **Khôi phục nhanh 1-Click:** Chạy **`check_update.bat`** hoặc **`install.bat`** (bước `[3/7]` tự dọn `WESyncServer` và `we_audio_fft.exe` để tránh khóa file cache khi nâng cấp).
* **Kiểm tra trạng thái trực tiếp:** Mở trình duyệt truy cập **`http://127.0.0.1:8989/`** để xem Live Telemetry và bấm **Dry-Run Healer Check**.
* Xem thêm hướng dẫn xử lý các lỗi thường gặp (Spotify Microsoft Store, màn hình đen, cổng 8989) tại [HUONG_DAN_SUA_LOI.md](HUONG_DAN_SUA_LOI.md).

</details>

<details>
<summary><b>⚙️ Biến Môi Trường (<code>.env.example</code>)</b></summary>

Tất cả các biến đều tùy chọn — để trống để `WESyncServer.js` vận hành tự động hoàn toàn:

| Biến môi trường | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `WE_SYNC_PORT` | `8989` | Cổng HTTP & WebSocket cục bộ trên `127.0.0.1`. |
| `WE_SYNC_CONFIG_PATH` | *(Tự động dò)* | Đường dẫn tùy chỉnh tới `config.json` của Wallpaper Engine (mặc định quét Registry, Steam `libraryfolders.vdf` và các ổ đĩa). |
| `WE_SYNC_CACHE_DIR` | `%TEMP%\spotify_we_cache` | Thư mục lưu cache hình nền, texture `.pkg` v2 và file biên dịch `we_audio_fft.exe`. |
| `WE_SYNC_FALLBACK_WALLPAPER` | *(Nền Windows)* | Đường dẫn ảnh/video dự phòng khi không chạy Wallpaper Engine và không đọc được nền Desktop. |
| `WE_SYNC_DISABLE_HEAL` | `0` | Đặt `1` hoặc `true` để tắt Spotify Auto-Healer. |
| `WE_SYNC_DISABLE_AUDIO` | `0` | Đặt `1` hoặc `true` để tắt Windows WASAPI Loopback Audio FFT Bridge. |

</details>

<details>
<summary><b>🗑️ Gỡ Cài Đặt (Uninstall)</b></summary>

1. Mở thư mục dự án và nhấp đúp **`uninstall.bat`**.
2. Script sẽ dừng máy chủ nền, xóa Startup Shortcut, dọn cache tạm và khôi phục Spotify về giao diện nguyên bản trong vài giây.

</details>

<details>
<summary><b>🌍 English Quickstart</b></summary>

### Prerequisites
* **Windows 10 / 11 (64-bit)**
* **Standard Spotify Desktop** from [spotify.com/download](https://www.spotify.com/download/windows/) *(Microsoft Store builds are automatically replaced by the installer)*
* *(Optional)* **Wallpaper Engine** on Steam *(automatically falls back to your Windows Desktop wallpaper when closed)*

### 1-Click PowerShell Install (Recommended)
Press **`Win + X`** → open **Terminal** or **PowerShell**, then run:

```powershell
iwr -useb https://raw.githubusercontent.com/Harilowji/spotify-wallpaper-engine-sync/main/setup.ps1 | iex
```

### Shortcuts & Diagnostics
* **`Alt + S`** — Open Studio Settings Modal (4 presets, WASAPI FFT 40Hz visualizer modes, 2-layer particles, Dynamic Color, Cat-Jam BPM Sync).
* **`Alt + T`** — Cycle transparency presets (*Pure Transparent*, *Crystal Contrast*, *Frosted Spatial*).
* **`http://127.0.0.1:8989/`** — Live Diagnostics Dashboard (wallpaper preview, Bass/Mid/Treble/BPM telemetry, Cat-Jam HTTP 206 check).
* **Uninstall:** Double-click **`uninstall.bat`** to cleanly restore stock Spotify.

</details>

---

<div align="center">

Phát triển bởi **Harilowji** ([@Harilowji](https://github.com/Harilowji) • [hloitran2007@gmail.com](mailto:hloitran2007@gmail.com)) · Phát hành theo giấy phép **[MIT License](LICENSE)**

*Nếu thấy dự án hữu ích, hãy tặng một ⭐ Star trên GitHub để ủng hộ nhé!*

</div>
