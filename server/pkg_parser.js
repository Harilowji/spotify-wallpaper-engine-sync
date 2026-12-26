"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MAX_PKG_SCAN_BYTES = 64 * 1024 * 1024; // 64 MB cap prevents OOM on massive workshop scenes
const MAX_SINGLE_TEXTURE_BYTES = 25 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
const PNG_IEND = Buffer.from([0x49, 0x45, 0x4E, 0x44]);
const JPG_MAGIC = Buffer.from([0xFF, 0xD8, 0xFF]);
const JPG_EOI = Buffer.from([0xFF, 0xD9]);

function readBoundedFile(filePath, fileSize) {
    const bytesToRead = Math.min(fileSize, MAX_PKG_SCAN_BYTES);
    const buffer = Buffer.allocUnsafe(bytesToRead);
    const fd = fs.openSync(filePath, "r");
    try {
        let totalRead = 0;
        while (totalRead < bytesToRead) {
            const n = fs.readSync(fd, buffer, totalRead, bytesToRead - totalRead, totalRead);
            if (n <= 0) break;
            totalRead += n;
        }
        return totalRead === bytesToRead ? buffer : buffer.subarray(0, totalRead);
    } finally {
        fs.closeSync(fd);
    }
}

function writeFileAtomic(targetPath, data) {
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    try {
        fs.writeFileSync(tmpPath, data);
        fs.renameSync(tmpPath, targetPath);
    } catch (err) {
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
        throw err;
    }
}

function extractPkgTexture(pkgPath, outputDir, minBytes = 30000) {
    try {
        if (!pkgPath || !outputDir || !fs.existsSync(pkgPath)) return "";
        const stat = fs.statSync(pkgPath);
        if (!stat.isFile() || stat.size < 16) return "";

        const hash = crypto.createHash("md5").update(pkgPath + stat.mtimeMs).digest("hex").slice(0, 12);
        const rawFolderId = path.basename(path.dirname(pkgPath)) || "scene";
        const folderId = rawFolderId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "scene";
        const cachePrefix = `scene_${folderId}_${hash}`;

        const cachedPng = path.join(outputDir, `${cachePrefix}.png`);
        if (fs.existsSync(cachedPng) && fs.statSync(cachedPng).size > 0) return cachedPng;
        const cachedJpg = path.join(outputDir, `${cachePrefix}.jpg`);
        if (fs.existsSync(cachedJpg) && fs.statSync(cachedJpg).size > 0) return cachedJpg;

        const buffer = readBoundedFile(pkgPath, stat.size);

        let bestCandidate = null;
        let maxCandidateSize = 0;

        // Fast native Buffer.indexOf scan for embedded PNG textures
        let pos = 0;
        while (pos < buffer.length - 16) {
            const start = buffer.indexOf(PNG_MAGIC, pos);
            if (start === -1) break;
            const iendPos = buffer.indexOf(PNG_IEND, start + 8);
            if (iendPos !== -1 && iendPos + 8 <= buffer.length && (iendPos + 8 - start) <= MAX_SINGLE_TEXTURE_BYTES) {
                const end = iendPos + 8; // Include 4-byte IEND type + 4-byte CRC
                const sz = end - start;
                if (sz > maxCandidateSize) {
                    maxCandidateSize = sz;
                    bestCandidate = { start, end, ext: ".png" };
                }
                pos = end;
            } else {
                pos = start + 8;
            }
        }

        // Fast native Buffer.indexOf scan for embedded JPEG textures
        pos = 0;
        while (pos < buffer.length - 5) {
            const start = buffer.indexOf(JPG_MAGIC, pos);
            if (start === -1) break;
            const eoiPos = buffer.indexOf(JPG_EOI, start + 3);
            if (eoiPos !== -1 && eoiPos + 2 <= buffer.length && (eoiPos + 2 - start) <= MAX_SINGLE_TEXTURE_BYTES) {
                const end = eoiPos + 2;
                const sz = end - start;
                if (sz > maxCandidateSize) {
                    maxCandidateSize = sz;
                    bestCandidate = { start, end, ext: ".jpg" };
                }
                pos = end;
            } else {
                pos = start + 3;
            }
        }

        if (bestCandidate && maxCandidateSize > minBytes) {
            const outPath = path.join(outputDir, `${cachePrefix}${bestCandidate.ext}`);
            writeFileAtomic(outPath, buffer.subarray(bestCandidate.start, bestCandidate.end));
            return outPath;
        }
    } catch (e) {
        console.error("[PKG Extractor] Lỗi trích xuất texture:", e.message);
    }
    return "";
}

module.exports = { extractPkgTexture };
