"use strict";

function parseByteRange(rangeHeader, fileSize) {
    if (typeof rangeHeader !== "string" || !rangeHeader.trim() || !Number.isSafeInteger(fileSize) || fileSize <= 0) {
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
        const suffixLen = Number(endStr);
        if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) {
            return { invalid: true, start: 0, end: 0 };
        }
        start = Math.max(0, fileSize - suffixLen);
    } else {
        start = Number(startStr);
        const parsedEnd = endStr !== "" ? Number(endStr) : fileSize - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(parsedEnd) || start < 0 || start >= fileSize || start > parsedEnd) {
            return { invalid: true, start: 0, end: 0 };
        }
        end = Math.min(parsedEnd, fileSize - 1);
    }

    return { invalid: false, start, end };
}

module.exports = { parseByteRange };
