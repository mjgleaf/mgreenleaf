// Shared helpers for main-process unit tests (not loaded by the app).
const fs = require('fs');
const os = require('os');
const path = require('path');

function tmpDir(prefix = 'oscar-test-') {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// A T24 Data Provider packet: report 0x0B, tag at byte 4 (BE), float at byte 8.
function makePacket(tagHex, value, { le = false, length = 16 } = {}) {
    const buf = Buffer.alloc(length);
    buf[0] = 0x0B;
    buf.writeUInt16BE(parseInt(tagHex, 16), 4);
    if (le) buf.writeFloatLE(value, 8); else buf.writeFloatBE(value, 8);
    return buf;
}

module.exports = { tmpDir, makePacket };
