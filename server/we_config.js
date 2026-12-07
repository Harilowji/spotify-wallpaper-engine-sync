"use strict";

function parseWeConfigJson(rawText) {
    if (typeof rawText !== "string") return null;
    return JSON.parse(rawText.replace(/^\uFEFF/, ""));
}

function extractMonitorWallpaperPath(config) {
    if (!config || typeof config !== "object") return "";
    for (const key in config) {
        const wallpapers = config[key]?.general?.wallpaperconfig?.selectedwallpapers;
        if (!wallpapers || typeof wallpapers !== "object") continue;
        const monitorKeys = Object.keys(wallpapers);
        if (monitorKeys.length === 0) continue;

        const primary = wallpapers.Monitor0 && wallpapers.Monitor0.file ? wallpapers.Monitor0 : null;
        const wpObj = primary || monitorKeys.map((k) => wallpapers[k]).find((w) => w && w.file);
        if (wpObj && typeof wpObj.file === "string" && wpObj.file.trim()) {
            return wpObj.file.replace(/\//g, "\\");
        }
    }
    return "";
}

module.exports = { parseWeConfigJson, extractMonitorWallpaperPath };
