"use strict";

function parseByteRange(rangeHeader, fileSize) {
    if (typeof rangeHeader !== "string" || !rangeHeader.trim() || fileSize <= 0) {
        return { invalid: true, start: 0, end: 0 };
    }

    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) {
        return { invalid: true, start: 0, end: 0 };
    }

    const [, startStr, endStr] = match;
    if (startStr === "" && endStr === "") {
        return { invalid: true, start: 0, end: 0 };
    }

    let start = 0;
    let end = fileSize - 1;

    if (startStr === "") {
        const suffixLen = parseInt(endStr, 10);
        if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
            return { invalid: true, start: 0, end: 0 };
        }
        start = Math.max(0, fileSize - suffixLen);
    } else {
        start = parseInt(startStr, 10);
        end = endStr !== "" ? Math.min(parseInt(endStr, 10), fileSize - 1) : fileSize - 1;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || start > end) {
            return { invalid: true, start: 0, end: 0 };
        }
    }

    return { invalid: false, start, end };
}

module.exports = { parseByteRange };
