"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");

const MAX_LEGACY_SCAN_BYTES = 64 * 1024 * 1024;
const MAX_SINGLE_TEXTURE_BYTES = 25 * 1024 * 1024;
const MAX_TEX_READ_BYTES = 96 * 1024 * 1024;
const MAX_DECOMP_OUTPUT_BYTES = 260 * 1024 * 1024;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
const PNG_IEND = Buffer.from([0x49, 0x45, 0x4E, 0x44]);
const JPG_MAGIC = Buffer.from([0xFF, 0xD8, 0xFF]);
const JPG_EOI = Buffer.from([0xFF, 0xD9]);
const WEBP_RIFF = Buffer.from("RIFF");
const WEBP_TAG = Buffer.from("WEBP");
const MP4_FTYP = Buffer.from("ftyp");

// Wallpaper Engine TEX pixel format enum
const TEX_FMT_RGBA8888 = 0;
const TEX_FMT_DXT5 = 4;
const TEX_FMT_DXT3 = 6;
const TEX_FMT_DXT1 = 7;

// CRC32 lookup table for pure-JS PNG encoder
const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        }
        tbl[i] = c >>> 0;
    }
    return tbl;
})();

function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
        c = CRC32_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function makePngChunk(typeStr, data) {
    const typeBuf = Buffer.from(typeStr, "ascii");
    const lenBuf = Buffer.allocUnsafe(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([typeBuf, data]);
    const crcBuf = Buffer.allocUnsafe(4);
    crcBuf.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([lenBuf, body, crcBuf]);
}

function encodeRgbaToPng(rgba, width, height) {
    const stride = width * 4;
    const raw = Buffer.allocUnsafe((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        const dstOff = y * (stride + 1);
        raw[dstOff] = 0; // Filter type 0 (None) for fastest encode
        rgba.copy(raw, dstOff + 1, y * stride, (y + 1) * stride);
    }
    const ihdr = Buffer.allocUnsafe(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;  // bit depth
    ihdr[9] = 6;  // RGBA
    ihdr[10] = 0; // compression
    ihdr[11] = 0; // filter
    ihdr[12] = 0; // interlace

    const idat = zlib.deflateSync(raw, { level: 1 });
    return Buffer.concat([
        PNG_MAGIC,
        makePngChunk("IHDR", ihdr),
        makePngChunk("IDAT", idat),
        makePngChunk("IEND", Buffer.alloc(0))
    ]);
}

/**
 * Pure-JS LZ4 block decompressor with optional early-stop byte limit
 * (so huge animated spritesheets only decompress the top slice needed for Frame 0).
 */
function decompressLz4Block(src, expectedOutSize, stopAtByte = expectedOutSize) {
    const targetLen = Math.min(expectedOutSize, Math.max(0, stopAtByte));
    if (targetLen <= 0 || targetLen > MAX_DECOMP_OUTPUT_BYTES) return null;
    const out = Buffer.allocUnsafe(targetLen);
    let sp = 0;
    let dp = 0;
    const sEnd = src.length;

    while (sp < sEnd && dp < targetLen) {
        const token = src[sp++];
        let litLen = token >>> 4;
        if (litLen === 15) {
            let b;
            do {
                if (sp >= sEnd) return dp > 0 ? out.subarray(0, dp) : null;
                b = src[sp++];
                litLen += b;
            } while (b === 255);
        }

        if (sp + litLen > sEnd) litLen = sEnd - sp;
        const copyLit = Math.min(litLen, targetLen - dp);
        if (copyLit > 0) {
            src.copy(out, dp, sp, sp + copyLit);
            dp += copyLit;
        }
        sp += litLen;
        if (dp >= targetLen || sp >= sEnd) break;

        if (sp + 2 > sEnd) break;
        const matchOffset = src[sp] | (src[sp + 1] << 8);
        sp += 2;
        if (matchOffset === 0 || matchOffset > dp) return null;

        let matchLen = (token & 0x0F) + 4;
        if ((token & 0x0F) === 15) {
            let b;
            do {
                if (sp >= sEnd) break;
                b = src[sp++];
                matchLen += b;
            } while (b === 255);
        }

        let mp = dp - matchOffset;
        const endDp = Math.min(targetLen, dp + matchLen);
        if (matchOffset >= endDp - dp) {
            out.copy(out, dp, mp, mp + (endDp - dp));
            dp = endDp;
        } else {
            while (dp < endDp) {
                out[dp++] = out[mp++];
            }
        }
    }

    return dp >= targetLen ? out : null;
}

function rgb565ToRgb(c) {
    const r = ((c >>> 11) & 0x1F);
    const g = ((c >>> 5) & 0x3F);
    const b = (c & 0x1F);
    return [
        (r << 3) | (r >>> 2),
        (g << 2) | (g >>> 4),
        (b << 3) | (b >>> 2)
    ];
}

function decodeDxtToRgba(src, texW, texH, cropX, cropY, cropW, cropH, fmt) {
    const blocksX = Math.max(1, (texW + 3) >> 2);
    const blocksY = Math.max(1, (texH + 3) >> 2);
    const blockBytes = fmt === TEX_FMT_DXT1 ? 8 : 16;

    const startBx = Math.max(0, cropX >> 2);
    const endBx = Math.min(blocksX, (cropX + cropW + 3) >> 2);
    const startBy = Math.max(0, cropY >> 2);
    const endBy = Math.min(blocksY, (cropY + cropH + 3) >> 2);

    const rgba = Buffer.alloc(cropW * cropH * 4);
    const cR = new Uint8Array(4);
    const cG = new Uint8Array(4);
    const cB = new Uint8Array(4);
    const cA = new Uint8Array(4);
    const aLut = new Uint8Array(8);

    for (let by = startBy; by < endBy; by++) {
        for (let bx = startBx; bx < endBx; bx++) {
            const bOff = (by * blocksX + bx) * blockBytes;
            if (bOff + blockBytes > src.length) continue;

            let colorOff = bOff;
            let alphaBitsLo = 0;
            let alphaBitsHi = 0;

            if (fmt === TEX_FMT_DXT5) {
                const a0 = src[bOff];
                const a1 = src[bOff + 1];
                aLut[0] = a0;
                aLut[1] = a1;
                if (a0 > a1) {
                    aLut[2] = Math.round((6 * a0 + 1 * a1) / 7);
                    aLut[3] = Math.round((5 * a0 + 2 * a1) / 7);
                    aLut[4] = Math.round((4 * a0 + 3 * a1) / 7);
                    aLut[5] = Math.round((3 * a0 + 4 * a1) / 7);
                    aLut[6] = Math.round((2 * a0 + 5 * a1) / 7);
                    aLut[7] = Math.round((1 * a0 + 6 * a1) / 7);
                } else {
                    aLut[2] = Math.round((4 * a0 + 1 * a1) / 5);
                    aLut[3] = Math.round((3 * a0 + 2 * a1) / 5);
                    aLut[4] = Math.round((2 * a0 + 3 * a1) / 5);
                    aLut[5] = Math.round((1 * a0 + 4 * a1) / 5);
                    aLut[6] = 0;
                    aLut[7] = 255;
                }
                // 48-bit alpha index table split into two 24-bit ints
                alphaBitsLo = src[bOff + 2] | (src[bOff + 3] << 8) | (src[bOff + 4] << 16);
                alphaBitsHi = src[bOff + 5] | (src[bOff + 6] << 8) | (src[bOff + 7] << 16);
                colorOff = bOff + 8;
            } else if (fmt === TEX_FMT_DXT3) {
                colorOff = bOff + 8;
            }

            const c0 = src.readUInt16LE(colorOff);
            const c1 = src.readUInt16LE(colorOff + 2);
            const rgb0 = rgb565ToRgb(c0);
            const rgb1 = rgb565ToRgb(c1);
            cR[0] = rgb0[0]; cG[0] = rgb0[1]; cB[0] = rgb0[2]; cA[0] = 255;
            cR[1] = rgb1[0]; cG[1] = rgb1[1]; cB[1] = rgb1[2]; cA[1] = 255;

            if (fmt !== TEX_FMT_DXT1 || c0 > c1) {
                cR[2] = ((2 * rgb0[0] + rgb1[0] + 1) / 3) | 0;
                cG[2] = ((2 * rgb0[1] + rgb1[1] + 1) / 3) | 0;
                cB[2] = ((2 * rgb0[2] + rgb1[2] + 1) / 3) | 0;
                cA[2] = 255;
                cR[3] = ((rgb0[0] + 2 * rgb1[0] + 1) / 3) | 0;
                cG[3] = ((rgb0[1] + 2 * rgb1[1] + 1) / 3) | 0;
                cB[3] = ((rgb0[2] + 2 * rgb1[2] + 1) / 3) | 0;
                cA[3] = 255;
            } else {
                cR[2] = (rgb0[0] + rgb1[0]) >> 1;
                cG[2] = (rgb0[1] + rgb1[1]) >> 1;
                cB[2] = (rgb0[2] + rgb1[2]) >> 1;
                cA[2] = 255;
                cR[3] = 0; cG[3] = 0; cB[3] = 0; cA[3] = 0;
            }

            const colorIndices = src.readUInt32LE(colorOff + 4);
            for (let py = 0; py < 4; py++) {
                const gy = (by << 2) + py;
                if (gy < cropY || gy >= cropY + cropH) continue;
                const outY = gy - cropY;
                for (let px = 0; px < 4; px++) {
                    const gx = (bx << 2) + px;
                    if (gx < cropX || gx >= cropX + cropW) continue;
                    const pIdx = (py << 2) | px;
                    const ci = (colorIndices >>> (pIdx * 2)) & 3;
                    let alpha = cA[ci];
                    if (fmt === TEX_FMT_DXT5) {
                        const aIdx = pIdx < 8
                            ? (alphaBitsLo >>> (pIdx * 3)) & 7
                            : (alphaBitsHi >>> ((pIdx - 8) * 3)) & 7;
                        alpha = aLut[aIdx];
                    } else if (fmt === TEX_FMT_DXT3) {
                        const aByte = src[bOff + (pIdx >> 1)];
                        const nib = (pIdx & 1) ? (aByte >>> 4) : (aByte & 0x0F);
                        alpha = nib | (nib << 4);
                    }
                    const dstOff = (outY * cropW + (gx - cropX)) * 4;
                    rgba[dstOff] = cR[ci];
                    rgba[dstOff + 1] = cG[ci];
                    rgba[dstOff + 2] = cB[ci];
                    rgba[dstOff + 3] = alpha;
                }
            }
        }
    }

    return rgba;
}

function readRangeSync(fd, offset, length) {
    const buffer = Buffer.allocUnsafe(length);
    let total = 0;
    while (total < length) {
        const n = fs.readSync(fd, buffer, total, length - total, offset + total);
        if (n <= 0) break;
        total += n;
    }
    return total === length ? buffer : buffer.subarray(0, total);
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

/**
 * Parses a structured Wallpaper Engine PKGV archive directory without loading file payloads.
 * Returns null if the file is not a valid structured PKGV archive.
 */
function parsePkgDirectory(fd, fileSize) {
    if (fileSize < 16) return null;
    const head = readRangeSync(fd, 0, Math.min(fileSize, 64));
    const vLen = head.readUInt32LE(0);
    if (vLen < 4 || vLen > 32 || 4 + vLen + 4 > head.length) return null;
    const magic = head.subarray(4, 4 + vLen).toString("utf8");
    if (!magic.startsWith("PKGV")) return null;

    const fileCount = head.readUInt32LE(4 + vLen);
    if (fileCount === 0 || fileCount > 50000) return null;

    // Read directory table (typically a few KB; cap at 4MB)
    const dirReadLen = Math.min(fileSize, Math.max(4096, fileCount * 160), 4 * 1024 * 1024);
    const dirBuf = readRangeSync(fd, 0, dirReadLen);
    let off = 4 + vLen + 4;
    const entries = [];

    for (let i = 0; i < fileCount; i++) {
        if (off + 4 > dirBuf.length) return null;
        const nameLen = dirBuf.readUInt32LE(off);
        off += 4;
        if (nameLen === 0 || nameLen > 1024 || off + nameLen + 8 > dirBuf.length) return null;
        const name = dirBuf.subarray(off, off + nameLen).toString("utf8");
        off += nameLen;
        const fOff = dirBuf.readUInt32LE(off);
        off += 4;
        const fSize = dirBuf.readUInt32LE(off);
        off += 4;
        entries.push({ name, fOff, fSize });
    }

    const dataStart = off;
    // Validate offsets lie within file bounds
    for (let i = 0; i < Math.min(entries.length, 8); i++) {
        if (dataStart + entries[i].fOff > fileSize) return null;
    }
    return { magic, dataStart, entries };
}

function readTexMeta(texBuf) {
    if (!texBuf || texBuf.length < 64) return null;
    const s0 = texBuf.subarray(0, 4).toString("ascii");
    if (s0 !== "TEXV") return null;

    let off = texBuf.indexOf(0, 0);
    if (off < 4 || off > 16) return null;
    off += 1;

    const s1End = texBuf.indexOf(0, off);
    if (s1End < off + 4 || s1End > off + 16) return null;
    const s1 = texBuf.subarray(off, s1End).toString("ascii");
    if (!s1.startsWith("TEXI")) return null;
    off = s1End + 1;

    if (off + 28 > texBuf.length) return null;
    const fmt = texBuf.readUInt32LE(off); off += 4;
    const flags = texBuf.readUInt32LE(off); off += 4;
    const texW = texBuf.readUInt32LE(off); off += 4;
    const texH = texBuf.readUInt32LE(off); off += 4;
    const imgW = texBuf.readUInt32LE(off); off += 4;
    const imgH = texBuf.readUInt32LE(off); off += 4;
    off += 4; // unk

    const texbEnd = texBuf.indexOf(0, off);
    if (texbEnd < off + 4 || texbEnd > off + 16) return null;
    const texb = texBuf.subarray(off, texbEnd).toString("ascii");
    if (!texb.startsWith("TEXB")) return null;
    off = texbEnd + 1;

    if (off + 4 > texBuf.length) return null;
    const imgCount = texBuf.readUInt32LE(off); off += 4;

    let freeImgFmt = -1;
    let isVideoMp4 = 0;
    if (texb === "TEXB0003" || texb === "TEXB0004") {
        if (off + 4 > texBuf.length) return null;
        freeImgFmt = texBuf.readInt32LE(off); off += 4;
        if (texb === "TEXB0004") {
            if (off + 4 > texBuf.length) return null;
            isVideoMp4 = texBuf.readUInt32LE(off); off += 4;
        }
    }

    if (off + 4 > texBuf.length) return null;
    const mipCount = texBuf.readUInt32LE(off); off += 4;
    if (mipCount === 0 || off + 20 > texBuf.length) return null;

    const mipW = texBuf.readUInt32LE(off); off += 4;
    const mipH = texBuf.readUInt32LE(off); off += 4;
    const lz4 = texBuf.readUInt32LE(off); off += 4;
    const decompSize = texBuf.readUInt32LE(off); off += 4;
    const dataSize = texBuf.readUInt32LE(off); off += 4;
    const dataOffset = off;

    return {
        fmt, flags, texW, texH, imgW, imgH,
        texb, imgCount, freeImgFmt, isVideoMp4,
        mipCount, mipW, mipH, lz4, decompSize, dataSize, dataOffset
    };
}

function parseTexsFrame0(texBuf, imgW, imgH) {
    // Check tail of TEX buffer (or full buffer if small) for TEXS sprite sheet frame table
    const scanStart = Math.max(0, texBuf.length - 65536);
    const idx = texBuf.indexOf(Buffer.from("TEXS"), scanStart);
    if (idx < 0 || idx + 45 > texBuf.length) return null;
    const magic = texBuf.subarray(idx, idx + 8).toString("ascii");
    let off = idx + 9;
    const frameCount = texBuf.readUInt32LE(off); off += 4;
    if (frameCount === 0 || frameCount > 10000) return null;

    if (magic === "TEXS0003") {
        if (off + 40 > texBuf.length) return null;
        const gw = texBuf.readUInt32LE(off); off += 4;
        const gh = texBuf.readUInt32LE(off); off += 4;
        off += 4; // imageId
        off += 4; // frametime
        const fx = Math.round(texBuf.readFloatLE(off)); off += 4;
        const fy = Math.round(texBuf.readFloatLE(off)); off += 4;
        const fw = Math.round(Math.abs(texBuf.readFloatLE(off))); off += 4;
        off += 4; // widthY
        off += 4; // heightX
        const fh = Math.round(Math.abs(texBuf.readFloatLE(off))); off += 4;
        const w = fw > 0 ? fw : gw;
        const h = fh > 0 ? fh : gh;
        if (w >= 256 && h >= 144 && fx >= 0 && fy >= 0 && fx + w <= imgW && fy + h <= imgH) {
            return { x: fx, y: fy, w, h };
        }
    } else if (magic === "TEXS0002") {
        if (off + 32 > texBuf.length) return null;
        off += 4; // imageId
        off += 4; // frametime
        const fx = Math.round(texBuf.readFloatLE(off)); off += 4;
        const fy = Math.round(texBuf.readFloatLE(off)); off += 4;
        const fw = Math.round(Math.abs(texBuf.readFloatLE(off))); off += 4;
        off += 4; // widthY
        off += 4; // heightX
        const fh = Math.round(Math.abs(texBuf.readFloatLE(off))); off += 4;
        if (fw >= 256 && fh >= 144 && fx >= 0 && fy >= 0 && fx + fw <= imgW && fy + fh <= imgH) {
            return { x: fx, y: fy, w: fw, h: fh };
        }
    }
    return null;
}

function isExcludedPkgEntry(entryName) {
    const lower = String(entryName || "").toLowerCase().replace(/\\/g, "/");
    if (!lower.endsWith(".tex")) return true;
    if (lower.startsWith("sounds/") || lower.startsWith("shaders/") || lower.startsWith("models/")) return true;
    if (/(^|\/)(masks?|particles?|effects?|overlays?|ui|icons?|cursors?|noise|lut|brush|water|rain|snow|spark|fog|smoke|cloud_?mask)\b/i.test(lower)) {
        return true;
    }
    return false;
}

function isOpaqueNonBlankRgba(rgba, width, height) {
    if (!rgba || width < 16 || height < 16) return false;
    const grid = 8;
    let total = 0;
    let transparent = 0;
    let minLuma = 255;
    let maxLuma = 0;

    for (let gy = 0; gy < grid; gy++) {
        const y = Math.min(height - 1, Math.floor(((gy + 0.5) * height) / grid));
        for (let gx = 0; gx < grid; gx++) {
            const x = Math.min(width - 1, Math.floor(((gx + 0.5) * width) / grid));
            const off = (y * width + x) * 4;
            if (off + 3 >= rgba.length) continue;
            total++;
            const a = rgba[off + 3];
            if (a < 200) {
                transparent++;
            } else {
                const luma = (rgba[off] * 77 + rgba[off + 1] * 150 + rgba[off + 2] * 29) >> 8;
                if (luma < minLuma) minLuma = luma;
                if (luma > maxLuma) maxLuma = luma;
            }
        }
    }

    if (total === 0) return false;
    // Reject transparent foreground cutouts (>15% alpha holes) and blank/solid-black frames
    if ((transparent / total) > 0.15) return false;
    if (maxLuma < 16 && (maxLuma - minLuma) < 10) return false;
    return true;
}

function extractPrimaryMediaFromTex(texBuf, outputDir, cachePrefix, minBytes) {
    const meta = readTexMeta(texBuf);
    if (!meta) return "";
    if (meta.dataOffset + meta.dataSize > texBuf.length || meta.dataSize < 64) return "";

    const payload = texBuf.subarray(meta.dataOffset, meta.dataOffset + meta.dataSize);

    // 1. Embedded MP4 video inside TEXB0003/TEXB0004 video texture (exact byte slice!)
    if (payload.length >= 16 && payload.subarray(4, 8).equals(MP4_FTYP)) {
        const outPath = path.join(outputDir, `${cachePrefix}.mp4`);
        writeFileAtomic(outPath, payload);
        return outPath;
    }
    const ftypIdx = payload.subarray(0, Math.min(256, payload.length)).indexOf(MP4_FTYP);
    if (ftypIdx >= 4 && payload.length - (ftypIdx - 4) > minBytes) {
        const outPath = path.join(outputDir, `${cachePrefix}.mp4`);
        writeFileAtomic(outPath, payload.subarray(ftypIdx - 4));
        return outPath;
    }

    // 2. Embedded native PNG / JPEG / WebP inside TEX mip0
    if (payload.length > minBytes) {
        if (payload.subarray(0, 8).equals(PNG_MAGIC)) {
            const outPath = path.join(outputDir, `${cachePrefix}.png`);
            writeFileAtomic(outPath, payload);
            return outPath;
        }
        if (payload.subarray(0, 3).equals(JPG_MAGIC)) {
            const outPath = path.join(outputDir, `${cachePrefix}.jpg`);
            writeFileAtomic(outPath, payload);
            return outPath;
        }
        if (payload.length > 12 && payload.subarray(0, 4).equals(WEBP_RIFF) && payload.subarray(8, 12).equals(WEBP_TAG)) {
            const outPath = path.join(outputDir, `${cachePrefix}.webp`);
            writeFileAtomic(outPath, payload);
            return outPath;
        }
    }

    // 3. Raw or LZ4-compressed RGBA8888 / DXT1 / DXT3 / DXT5 texture -> crisp HD/4K PNG!
    const supportedRaw = meta.fmt === TEX_FMT_RGBA8888 || meta.fmt === TEX_FMT_DXT5 || meta.fmt === TEX_FMT_DXT3 || meta.fmt === TEX_FMT_DXT1;
    if (!supportedRaw) return "";
    if (meta.mipW < 320 || meta.mipH < 180 || meta.mipW > 16384 || meta.mipH > 16384) return "";

    const frame0 = parseTexsFrame0(texBuf, meta.mipW, meta.mipH);
    const cropX = frame0 ? frame0.x : 0;
    const cropY = frame0 ? frame0.y : 0;
    const cropW = frame0 ? frame0.w : Math.min(meta.imgW || meta.mipW, meta.mipW);
    const cropH = frame0 ? frame0.h : Math.min(meta.imgH || meta.mipH, meta.mipH);
    if (cropW < 256 || cropH < 144 || cropW * cropH > 3840 * 2160 * 2) return "";

    // Calculate minimum decompressed bytes needed to cover cropY + cropH
    const rowsNeeded = Math.min(meta.mipH, cropY + cropH);
    let stopBytes = meta.decompSize;
    if (meta.fmt === TEX_FMT_RGBA8888) {
        stopBytes = rowsNeeded * meta.mipW * 4;
    } else {
        const blocksX = (meta.mipW + 3) >> 2;
        const blocksYNeeded = (rowsNeeded + 3) >> 2;
        const blockBytes = meta.fmt === TEX_FMT_DXT1 ? 8 : 16;
        stopBytes = blocksX * blocksYNeeded * blockBytes;
    }

    let rawData = payload;
    if (meta.lz4 === 1) {
        const expected = meta.decompSize > 0 ? meta.decompSize : stopBytes;
        rawData = decompressLz4Block(payload, expected, Math.min(expected, stopBytes));
        if (!rawData) return "";
    }

    let rgba = null;
    if (meta.fmt === TEX_FMT_RGBA8888) {
        const srcStride = meta.mipW * 4;
        if (rawData.length < rowsNeeded * srcStride) return "";
        rgba = Buffer.allocUnsafe(cropW * cropH * 4);
        const dstStride = cropW * 4;
        for (let y = 0; y < cropH; y++) {
            const sOff = (cropY + y) * srcStride + cropX * 4;
            rawData.copy(rgba, y * dstStride, sOff, sOff + dstStride);
        }
    } else {
        rgba = decodeDxtToRgba(rawData, meta.mipW, meta.mipH, cropX, cropY, cropW, cropH, meta.fmt);
    }

    if (!rgba) return "";
    if (!isOpaqueNonBlankRgba(rgba, cropW, cropH)) return "";
    const pngBuf = encodeRgbaToPng(rgba, cropW, cropH);
    const outPath = path.join(outputDir, `${cachePrefix}.png`);
    writeFileAtomic(outPath, pngBuf);
    return outPath;
}

function legacyMagicScanExtract(pkgPath, outputDir, cachePrefix, minBytes, fileSize) {
    const fd = fs.openSync(pkgPath, "r");
    let buffer;
    try {
        buffer = readRangeSync(fd, 0, Math.min(fileSize, MAX_LEGACY_SCAN_BYTES));
    } finally {
        fs.closeSync(fd);
    }

    let bestCandidate = null;
    let maxCandidateSize = 0;

    let pos = 0;
    while (pos < buffer.length - 16) {
        const start = buffer.indexOf(PNG_MAGIC, pos);
        if (start === -1) break;
        const iendPos = buffer.indexOf(PNG_IEND, start + 8);
        if (iendPos !== -1 && iendPos + 8 <= buffer.length && (iendPos + 8 - start) <= MAX_SINGLE_TEXTURE_BYTES) {
            const end = iendPos + 8;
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
    return "";
}

function extractPkgTexture(pkgPath, outputDir, minBytes = 30000) {
    try {
        if (!pkgPath || !outputDir || !fs.existsSync(pkgPath)) return "";
        const stat = fs.statSync(pkgPath);
        if (!stat.isFile() || stat.size < 16) return "";

        const hash = crypto.createHash("md5").update(pkgPath + stat.mtimeMs).digest("hex").slice(0, 12);
        const rawFolderId = path.basename(path.dirname(pkgPath)) || "scene";
        const folderId = rawFolderId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "scene";
        // v2 prefix automatically supersedes stale v1 blindly-carved cache files
        const cachePrefix = `scene_v2_${folderId}_${hash}`;

        for (const ext of [".mp4", ".png", ".jpg", ".webp"]) {
            const cached = path.join(outputDir, `${cachePrefix}${ext}`);
            if (fs.existsSync(cached) && fs.statSync(cached).size > 0) {
                return cached;
            }
        }

        const fd = fs.openSync(pkgPath, "r");
        let pkgDir = null;
        try {
            pkgDir = parsePkgDirectory(fd, stat.size);
            if (pkgDir) {
                // Strictly parse materials/*.tex entries from PKGV table — NEVER scan sounds/*.mp3!
                const candidates = pkgDir.entries
                    .filter((e) => !isExcludedPkgEntry(e.name) && e.fSize >= 128 && e.fSize <= MAX_TEX_READ_BYTES)
                    .sort((a, b) => b.fSize - a.fSize);

                // Inspect up to 8 largest candidate .tex entries and prefer highest-resolution landscape / video textures
                const scored = [];
                for (const entry of candidates.slice(0, 8)) {
                    const hdrLen = Math.min(entry.fSize, 512);
                    const hdr = readRangeSync(fd, pkgDir.dataStart + entry.fOff, hdrLen);
                    const meta = readTexMeta(hdr);
                    if (!meta) continue;
                    const isVideo = hdr.subarray(meta.dataOffset, Math.min(hdr.length, meta.dataOffset + 128)).includes(MP4_FTYP);
                    const w = meta.imgW || meta.mipW || 0;
                    const h = meta.imgH || meta.mipH || 0;
                    const area = w * h;
                    const landscapeBonus = (w >= h && w >= 640) ? 2.0 : 1.0;
                    const videoBonus = isVideo ? 5.0 : 1.0;
                    const nameBonus = /(background|bg|wall|main|scene|comp|precomp|4k|背景|壁纸)/i.test(entry.name) ? 1.4 : 1.0;
                    scored.push({
                        entry,
                        score: (area > 0 ? area : entry.fSize) * landscapeBonus * videoBonus * nameBonus
                    });
                }

                scored.sort((a, b) => b.score - a.score);

                for (const item of scored) {
                    const texBuf = readRangeSync(fd, pkgDir.dataStart + item.entry.fOff, item.entry.fSize);
                    const extracted = extractPrimaryMediaFromTex(texBuf, outputDir, cachePrefix, minBytes);
                    if (extracted) return extracted;
                }
                // Valid PKGV with no usable texture -> return "" so caller cleanly falls back to preview.gif/preview.jpg
                return "";
            }
        } finally {
            fs.closeSync(fd);
        }

        // Non-PKGV blob fallback (preserves legacy unit test compatibility)
        return legacyMagicScanExtract(pkgPath, outputDir, cachePrefix, minBytes, stat.size);
    } catch (e) {
        console.error("[PKG Extractor] Lỗi trích xuất texture:", e.message);
    }
    return "";
}

module.exports = {
    extractPkgTexture,
    parsePkgDirectory,
    decompressLz4Block,
    decodeDxtToRgba,
    encodeRgbaToPng
};
