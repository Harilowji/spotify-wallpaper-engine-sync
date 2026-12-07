import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parseByteRange } = require("../server/range.js");
const { createWsTextFrame } = require("../server/ws_frames.js");
const { parseWeConfigJson, extractMonitorWallpaperPath } = require("../server/we_config.js");
const { extractPkgTexture } = require("../server/pkg_parser.js");

test("parseByteRange parses explicit, open-ended, suffix, and invalid ranges", () => {
  assert.deepEqual(parseByteRange("bytes=0-499", 1000), { invalid: false, start: 0, end: 499 });
  assert.deepEqual(parseByteRange("bytes=250-", 1000), { invalid: false, start: 250, end: 999 });
  assert.deepEqual(parseByteRange("bytes=-100", 1000), { invalid: false, start: 900, end: 999 });
  assert.equal(parseByteRange("bytes=1000-1200", 1000).invalid, true);
  assert.equal(parseByteRange("bytes=-", 1000).invalid, true);
});

test("createWsTextFrame encodes short and extended RFC 6455 text frames", () => {
  const shortFrame = createWsTextFrame("hi");
  assert.equal(shortFrame[0], 0x81);
  assert.equal(shortFrame[1], 2);
  assert.equal(shortFrame.subarray(2).toString("utf8"), "hi");

  const mediumPayload = "a".repeat(200);
  const mediumFrame = createWsTextFrame(mediumPayload);
  assert.equal(mediumFrame[0], 0x81);
  assert.equal(mediumFrame[1], 126);
  assert.equal(mediumFrame.readUInt16BE(2), 200);
  assert.equal(mediumFrame.subarray(4).toString("utf8"), mediumPayload);
});

test("extractMonitorWallpaperPath prefers Monitor0 and strips UTF-8 BOM", () => {
  const cfg = parseWeConfigJson('\uFEFF{"user":{"general":{"wallpaperconfig":{"selectedwallpapers":{"Monitor1":{"file":"D:/wp/other.mp4"},"Monitor0":{"file":"D:/wp/main.webm"}}}}}}');
  assert.equal(extractMonitorWallpaperPath(cfg), "D:\\wp\\main.webm");

  const fallbackCfg = { user: { general: { wallpaperconfig: { selectedwallpapers: { Monitor2: { file: "E:/wp/alt.png" } } } } } };
  assert.equal(extractMonitorWallpaperPath(fallbackCfg), "E:\\wp\\alt.png");
});

test("extractPkgTexture extracts embedded PNG from scene.pkg", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "we_pkg_test_"));
  try {
    const pkgPath = path.join(tmpDir, "scene.pkg");
    const pngHeader = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    const pngBody = Buffer.alloc(128, 0x41);
    const pngEnd = Buffer.from([0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82]);
    fs.writeFileSync(pkgPath, Buffer.concat([Buffer.from("PKGV0001"), pngHeader, pngBody, pngEnd]));

    const out = extractPkgTexture(pkgPath, tmpDir, 10);
    assert.ok(out.endsWith(".png"));
    assert.ok(fs.existsSync(out));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
