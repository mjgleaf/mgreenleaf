// T24 HID packet encoding/decoding. Pure functions (Buffer in, values out) so
// the measurement path can be unit-tested without a dongle.
//
// T24 Data Provider Packet Format (Report ID 0x0B):
//   Byte 0:    Report ID (must be 0x0B for data packets)
//   Byte 4-5:  Data Tag (Uint16, Big Endian)
//   Byte 8-11: Weight Value (Float32, Big Endian unless calibration says LE, in Metric Tonnes
//              unless calibration says skipTonnesConversion)
const {
    HID_BUFFER_SIZE, REPORT_ID_POLL, REPORT_ID_CONTROL, REPORT_ID_DATA,
    CMD_REQUEST_DATA, BROADCAST_ADDR, DATA_TAG_OFFSET, WEIGHT_VALUE_OFFSET,
    MIN_PACKET_LENGTH, MAX_REASONABLE_VALUE, WEIGHT_CONVERSION,
} = require('../config/hardware');

// True when the buffer is a Data Provider packet long enough to parse.
function isDataPacket(data) {
    if (data.length < MIN_PACKET_LENGTH) return false;
    // CRITICAL: Only process Data Provider packets
    return data[0] === REPORT_ID_DATA;
}

// Data tag as 4-char upper-case hex (e.g. "58E3").
function readTagHex(data) {
    const dataTag = data.readUInt16BE(DATA_TAG_OFFSET);
    return dataTag.toString(16).toUpperCase().padStart(4, '0');
}

function readWeightFloat(data, useFloatLE) {
    return useFloatLE ? data.readFloatLE(WEIGHT_VALUE_OFFSET) : data.readFloatBE(WEIGHT_VALUE_OFFSET);
}

// Raw float → lbs using the tag's calibration entry, in this exact order:
//   1. read float with the tag's endianness (default big endian)
//   2. tonnes → lbs unless skipTonnesConversion
//   3. subtract calibration zeroOffset
//   4. multiply by calibration scaleFactor
// (Smoothing, tare and the user scale factor are applied later, by T24Reader.)
function calibratedValue(data, config) {
    const cfg = config || {};
    const useFloatLE = cfg.useFloatLE !== undefined ? cfg.useFloatLE : false; // Default big endian
    const tonnes = readWeightFloat(data, useFloatLE);

    let value;
    if (cfg.skipTonnesConversion) {
        value = tonnes; // Use raw float
    } else {
        value = tonnes * WEIGHT_CONVERSION.TONNES_TO_LBS; // Convert Metric Tonnes to LBS
    }

    // Apply Zero Offset if configured
    if (cfg.zeroOffset !== undefined) {
        value -= cfg.zeroOffset;
    }

    // Calibration scale factor first; any dynamic scaling (tare etc.) comes later.
    if (cfg.scaleFactor !== undefined) {
        value *= cfg.scaleFactor;
    }
    return value;
}

// Sanity check: filter out garbage values (reasonable range: -1M to +1M lbs)
function isSaneValue(value) {
    return isFinite(value) && Math.abs(value) <= MAX_REASONABLE_VALUE;
}

// Broadcast control packet (stay-awake / wake-up) to a group.
function buildControlPacket(cmd, groupId) {
    const buf = Buffer.alloc(HID_BUFFER_SIZE);
    buf[0] = REPORT_ID_CONTROL;
    buf[1] = cmd;
    buf[2] = BROADCAST_ADDR;
    buf[3] = BROADCAST_ADDR;
    buf[4] = groupId;
    return buf;
}

// Direct data request to one tag ("58E3" → bytes 0x58, 0xE3).
function buildPollPacket(tag) {
    const buf = Buffer.alloc(HID_BUFFER_SIZE);
    buf[0] = REPORT_ID_POLL;
    buf[1] = CMD_REQUEST_DATA;
    buf[2] = parseInt(tag.slice(0, 2), 16);
    buf[3] = parseInt(tag.slice(2, 4), 16);
    return buf;
}

module.exports = {
    isDataPacket, readTagHex, readWeightFloat, calibratedValue, isSaneValue,
    buildControlPacket, buildPollPacket,
};
