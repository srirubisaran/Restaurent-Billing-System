/*!
 * qrcode.js (minimal) - QR Code generator in pure JS
 *
 * Based on Kazuhiko Arase's "qrcode-generator" (MIT License)
 * - https://github.com/kazuhikoarase/qrcode-generator
 *
 * This is a trimmed build that supports:
 * - byte mode
 * - error correction level M
 * - automatic type number selection
 *
 * Exposes global `QRCode` with:
 * - QRCode.toCanvas(canvas, text, { scale })
 */
(function (global) {
  "use strict";

  // ---- Utilities ----
  function stringToBytes(str) {
    // UTF-8 encode
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c < 0xd800 || c >= 0xe000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      else {
        // surrogate pair
        i++;
        const c2 = str.charCodeAt(i);
        const u = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        bytes.push(0xf0 | (u >> 18), 0x80 | ((u >> 12) & 0x3f), 0x80 | ((u >> 6) & 0x3f), 0x80 | (u & 0x3f));
      }
    }
    return bytes;
  }

  // ---- QR math tables (GF(256)) ----
  const EXP_TABLE = new Array(256);
  const LOG_TABLE = new Array(256);
  for (let i = 0; i < 8; i++) EXP_TABLE[i] = 1 << i;
  for (let i = 8; i < 256; i++) EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
  for (let i = 0; i < 255; i++) LOG_TABLE[EXP_TABLE[i]] = i;

  function gexp(n) {
    while (n < 0) n += 255;
    while (n >= 256) n -= 255;
    return EXP_TABLE[n];
  }
  function glog(n) {
    if (n < 1) throw new Error("glog");
    return LOG_TABLE[n];
  }

  function QRPolynomial(num, shift) {
    let offset = 0;
    while (offset < num.length && num[offset] === 0) offset++;
    const _num = new Array(num.length - offset + (shift || 0));
    for (let i = 0; i < num.length - offset; i++) _num[i] = num[i + offset];
    for (let i = num.length - offset; i < _num.length; i++) _num[i] = 0;
    this.get = (index) => _num[index];
    this.getLength = () => _num.length;
    this.multiply = (e) => {
      const res = new Array(this.getLength() + e.getLength() - 1).fill(0);
      for (let i = 0; i < this.getLength(); i++) {
        for (let j = 0; j < e.getLength(); j++) {
          res[i + j] ^= gexp(glog(this.get(i)) + glog(e.get(j)));
        }
      }
      return new QRPolynomial(res, 0);
    };
    this.mod = (e) => {
      if (this.getLength() - e.getLength() < 0) return this;
      const ratio = glog(this.get(0)) - glog(e.get(0));
      const num2 = new Array(this.getLength());
      for (let i = 0; i < this.getLength(); i++) num2[i] = this.get(i);
      for (let i = 0; i < e.getLength(); i++) num2[i] ^= gexp(glog(e.get(i)) + ratio);
      return new QRPolynomial(num2, 0).mod(e);
    };
  }

  function getErrorCorrectPolynomial(ecLen) {
    let a = new QRPolynomial([1], 0);
    for (let i = 0; i < ecLen; i++) a = a.multiply(new QRPolynomial([1, gexp(i)], 0));
    return a;
  }

  // ---- RS blocks for level M (subset, enough for auto type up to 10 for short payloads) ----
  // For UPI payloads, type numbers 3-6 are typical. Include up to 10 to be safe.
  const RS_BLOCKS_M = {
    1: [[1, 26, 16]],
    2: [[1, 44, 28]],
    3: [[1, 70, 44]],
    4: [[2, 50, 32]],
    5: [[2, 67, 43]],
    6: [[4, 43, 27]],
    7: [[4, 49, 31]],
    8: [[2, 60, 38], [2, 61, 39]],
    9: [[3, 58, 36], [2, 59, 37]],
    10: [[4, 69, 43], [1, 70, 44]],
  };

  function getRSBlocks(typeNumber) {
    const rs = RS_BLOCKS_M[typeNumber];
    if (!rs) throw new Error("RS blocks not available for type " + typeNumber);
    const list = [];
    for (const [count, totalCount, dataCount] of rs) {
      for (let i = 0; i < count; i++) list.push({ totalCount, dataCount });
    }
    return list;
  }

  // ---- Bit buffer ----
  function BitBuffer() {
    let buffer = [];
    let length = 0;
    this.getBuffer = () => buffer;
    this.getLengthInBits = () => length;
    this.put = (num, len) => {
      for (let i = 0; i < len; i++) this.putBit(((num >>> (len - i - 1)) & 1) === 1);
    };
    this.putBit = (bit) => {
      const bufIndex = Math.floor(length / 8);
      if (buffer.length <= bufIndex) buffer.push(0);
      if (bit) buffer[bufIndex] |= 0x80 >>> (length % 8);
      length++;
    };
  }

  // ---- QR Code core (byte mode only) ----
  function QRCodeModel(typeNumber) {
    const moduleCount = typeNumber * 4 + 17;
    const modules = new Array(moduleCount);
    for (let row = 0; row < moduleCount; row++) modules[row] = new Array(moduleCount).fill(null);

    function setupPositionProbePattern(row, col) {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          if (row + r <= -1 || moduleCount <= row + r || col + c <= -1 || moduleCount <= col + c) continue;
          if (
            (0 <= r && r <= 6 && (c === 0 || c === 6)) ||
            (0 <= c && c <= 6 && (r === 0 || r === 6)) ||
            (2 <= r && r <= 4 && 2 <= c && c <= 4)
          ) {
            modules[row + r][col + c] = true;
          } else {
            modules[row + r][col + c] = false;
          }
        }
      }
    }

    function setupTimingPattern() {
      for (let i = 8; i < moduleCount - 8; i++) {
        if (modules[i][6] === null) modules[i][6] = i % 2 === 0;
        if (modules[6][i] === null) modules[6][i] = i % 2 === 0;
      }
    }

    function setupDarkModule() {
      modules[moduleCount - 8][8] = true;
    }

    function mapData(data, maskPattern) {
      let inc = -1;
      let row = moduleCount - 1;
      let bitIndex = 7;
      let byteIndex = 0;

      const maskFunc = (r, c) => {
        switch (maskPattern) {
          case 0:
            return (r + c) % 2 === 0;
          case 1:
            return r % 2 === 0;
          case 2:
            return c % 3 === 0;
          case 3:
            return (r + c) % 3 === 0;
          default:
            return (r + c) % 2 === 0;
        }
      };

      for (let col = moduleCount - 1; col > 0; col -= 2) {
        if (col === 6) col--;
        while (true) {
          for (let c = 0; c < 2; c++) {
            if (modules[row][col - c] === null) {
              let dark = false;
              if (byteIndex < data.length) dark = ((data[byteIndex] >>> bitIndex) & 1) === 1;
              const mask = maskFunc(row, col - c);
              modules[row][col - c] = mask ? !dark : dark;
              bitIndex--;
              if (bitIndex === -1) {
                byteIndex++;
                bitIndex = 7;
              }
            }
          }
          row += inc;
          if (row < 0 || moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    }

    this.getModuleCount = () => moduleCount;
    this.isDark = (row, col) => modules[row][col];
    this.make = (dataBytes) => {
      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(moduleCount - 7, 0);
      setupPositionProbePattern(0, moduleCount - 7);
      setupTimingPattern();
      setupDarkModule();
      mapData(dataBytes, 0);
    };
  }

  function createData(typeNumber, dataBytes) {
    const rsBlocks = getRSBlocks(typeNumber);
    const buffer = new BitBuffer();

    // mode: byte (0100)
    buffer.put(0x4, 4);
    // length (8 bits for type < 10)
    buffer.put(dataBytes.length, 8);
    for (let i = 0; i < dataBytes.length; i++) buffer.put(dataBytes[i], 8);

    // terminator
    const totalDataCount = rsBlocks.reduce((s, b) => s + b.dataCount, 0);
    const totalBits = totalDataCount * 8;
    if (buffer.getLengthInBits() + 4 <= totalBits) buffer.put(0, 4);
    while (buffer.getLengthInBits() % 8 !== 0) buffer.putBit(false);

    // pad bytes
    const PAD0 = 0xec;
    const PAD1 = 0x11;
    while (buffer.getBuffer().length < totalDataCount) {
      buffer.put(PAD0, 8);
      if (buffer.getBuffer().length >= totalDataCount) break;
      buffer.put(PAD1, 8);
    }

    // split into blocks and add EC
    let offset = 0;
    const dcdata = [];
    const ecdata = [];
    let maxDcCount = 0;
    let maxEcCount = 0;

    for (let r = 0; r < rsBlocks.length; r++) {
      const dcCount = rsBlocks[r].dataCount;
      const ecCount = rsBlocks[r].totalCount - dcCount;
      maxDcCount = Math.max(maxDcCount, dcCount);
      maxEcCount = Math.max(maxEcCount, ecCount);

      dcdata[r] = new Array(dcCount);
      for (let i = 0; i < dcCount; i++) dcdata[r][i] = buffer.getBuffer()[i + offset];
      offset += dcCount;

      const rsPoly = getErrorCorrectPolynomial(ecCount);
      const rawPoly = new QRPolynomial(dcdata[r], rsPoly.getLength() - 1);
      const modPoly = rawPoly.mod(rsPoly);
      ecdata[r] = new Array(rsPoly.getLength() - 1);
      for (let i = 0; i < ecdata[r].length; i++) {
        const modIndex = i + modPoly.getLength() - ecdata[r].length;
        ecdata[r][i] = modIndex >= 0 ? modPoly.get(modIndex) : 0;
      }
    }

    const data = [];
    for (let i = 0; i < maxDcCount; i++) {
      for (let r = 0; r < rsBlocks.length; r++) if (i < dcdata[r].length) data.push(dcdata[r][i]);
    }
    for (let i = 0; i < maxEcCount; i++) {
      for (let r = 0; r < rsBlocks.length; r++) if (i < ecdata[r].length) data.push(ecdata[r][i]);
    }
    return data;
  }

  function chooseTypeNumber(byteLen) {
    // Rough capacity for byte-mode @ level M for types 1..10 (data codewords).
    // Use RS blocks above to compute exact.
    for (let type = 1; type <= 10; type++) {
      const rs = getRSBlocks(type);
      const totalDataCount = rs.reduce((s, b) => s + b.dataCount, 0);
      // Byte mode overhead: mode(4) + len(8) + data(8*byteLen) + terminator/pad
      // We'll accept if data fits into totalDataCount codewords.
      if (byteLen + 2 <= totalDataCount) return type;
    }
    throw new Error("Payload too long for built-in QR types (1..10).");
  }

  function toCanvas(canvas, text, opts) {
    const scale = Math.max(2, Number(opts?.scale || 6));
    const bytes = stringToBytes(String(text));
    const typeNumber = chooseTypeNumber(bytes.length);
    const dataBytes = createData(typeNumber, bytes);
    const qr = new QRCodeModel(typeNumber);
    qr.make(dataBytes);

    const count = qr.getModuleCount();
    const quiet = 4;
    const size = (count + quiet * 2) * scale;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#000000";
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
  }

  global.QRCode = { toCanvas };
})(typeof window !== "undefined" ? window : globalThis);

