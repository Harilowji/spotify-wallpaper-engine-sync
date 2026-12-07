"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function extractPkgTexture(pkgPath, outputDir, minBytes = 30000) {
    try {
        if (!fs.existsSync(pkgPath)) return "";
        const stat = fs.statSync(pkgPath);
        if (stat.size < 16) return "";

        const hash = crypto.createHash("md5").update(pkgPath + stat.mtimeMs).digest("hex").slice(0, 12);
        const folderId = path.basename(path.dirname(pkgPath));
        const cachePrefix = `scene_${folderId}_${hash}`;

        const cachedPng = path.join(outputDir, `${cachePrefix}.png`);
        if (fs.existsSync(cachedPng) && fs.statSync(cachedPng).size > 0) return cachedPng;
        const cachedJpg = path.join(outputDir, `${cachePrefix}.jpg`);
        if (fs.existsSync(cachedJpg) && fs.statSync(cachedJpg).size > 0) return cachedJpg;

        const buffer = fs.readFileSync(pkgPath);
        const pngMagic = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        const jpgMagic = Buffer.from([0xFF, 0xD8, 0xFF]);

        let bestCandidate = null;
        let maxCandidateSize = 0;

        for (let i = 0; i < buffer.length - 8; i++) {
            if (buffer.subarray(i, i + 8).equals(pngMagic)) {
                let end = -1;
                for (let j = i + 8; j < Math.min(buffer.length - 4, i + 25000000); j++) {
                    if (buffer[j] === 0x49 && buffer[j + 1] === 0x45 && buffer[j + 2] === 0x4E && buffer[j + 3] === 0x44) {
                        end = j + 8;
                        break;
                    }
                }
                if (end > i) {
                    const sz = end - i;
                    if (sz > maxCandidateSize) {
                        maxCandidateSize = sz;
                        bestCandidate = { start: i, end, ext: ".png" };
                    }
                    i = end;
                }
            } else if (buffer.subarray(i, i + 3).equals(jpgMagic)) {
                let end = -1;
                for (let j = i + 3; j < Math.min(buffer.length - 2, i + 25000000); j++) {
                    if (buffer[j] === 0xFF && buffer[j + 1] === 0xD9) {
                        end = j + 2;
                        break;
                    }
                }
                if (end > i) {
                    const sz = end - i;
                    if (sz > maxCandidateSize) {
                        maxCandidateSize = sz;
                        bestCandidate = { start: i, end, ext: ".jpg" };
                    }
                    i = end;
                }
            }
        }

        if (bestCandidate && maxCandidateSize > minBytes) {
            const outPath = path.join(outputDir, `${cachePrefix}${bestCandidate.ext}`);
            fs.writeFileSync(outPath, buffer.subarray(bestCandidate.start, bestCandidate.end));
            return outPath;
        }
    } catch (e) {
        console.error("[PKG Extractor] Lỗi trích xuất texture:", e.message);
    }
    return "";
}

module.exports = { extractPkgTexture };
