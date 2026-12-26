"use strict";

const fs = require("fs");
const path = require("path");

const ALLOWED_ORIGIN_PATTERNS = [
    /^https:\/\/([a-z0-9-]+\.)*spotify\.com(:\d{1,5})?$/i,
    /^https?:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/i,
    /^(sp|app):\/\/[a-z0-9._-]+(:\d{1,5})?$/i
];

function isAllowedOrigin(origin) {
    if (origin === undefined || origin === null || origin === "") {
        return true;
    }
    if (typeof origin !== "string") {
        return false;
    }
    const trimmed = origin.trim();
    if (!trimmed || trimmed.toLowerCase() === "null") {
        return false;
    }
    return ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function isCrossSiteBrowserRequest(headers) {
    if (!headers || typeof headers !== "object") {
        return false;
    }
    const origin = headers.origin;
    if (origin && !isAllowedOrigin(origin)) {
        return true;
    }
    const secFetchSite = typeof headers["sec-fetch-site"] === "string"
        ? headers["sec-fetch-site"].trim().toLowerCase()
        : "";
    if (secFetchSite === "cross-site" && (!origin || !isAllowedOrigin(origin))) {
        return true;
    }
    return false;
}

function isPathInsideBase(baseDir, candidatePath) {
    const rel = path.relative(baseDir, candidatePath);
    if (rel === "") return true;
    return !rel.startsWith("..") && !path.isAbsolute(rel);
}

function resolveSafeChildPath(baseDir, relativePath) {
    if (typeof baseDir !== "string" || !baseDir.trim()) return "";
    if (typeof relativePath !== "string" || !relativePath.trim()) return "";
    if (relativePath.includes("\0")) return "";

    const normalizedRel = relativePath.trim().replace(/[\\/]+/g, path.sep);
    if (path.isAbsolute(normalizedRel) || /^[a-zA-Z]:/.test(normalizedRel)) {
        return "";
    }

    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(resolvedBase, normalizedRel);
    if (!isPathInsideBase(resolvedBase, resolvedTarget)) {
        return "";
    }

    try {
        if (fs.existsSync(resolvedTarget)) {
            const realBase = fs.realpathSync(resolvedBase);
            const realTarget = fs.realpathSync(resolvedTarget);
            if (!isPathInsideBase(realBase, realTarget)) {
                return "";
            }
        }
    } catch (e) {
        return "";
    }

    return resolvedTarget;
}

module.exports = {
    isAllowedOrigin,
    isCrossSiteBrowserRequest,
    resolveSafeChildPath
};
