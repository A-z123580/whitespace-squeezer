// Whitespace squeezer (Node 22): collapse every run of spaces/tabs
// to one space, trim line starts/ends, keep LF structure exactly.
// Gate contract: read the single /input/<id>.in, write
// /output/<id>.out (stdout is not read). Local fallbacks: argv[2]
// file, else stdin; both write to stdout.
// Byte-level throughout (UTF-8 multibyte bytes are never 0x09/0x0a/
// 0x20): large dense files go through an embedded WASM SIMD two-pass
// squeeze, sparse large files only send their dirty tail there, and
// small files / no-SIMD environments use an in-place JS loop that
// starts at the first anomaly.
const fs = require("node:fs");

const WASM_B64 =
  "AGFzbQEAAAABCQFgBH9/f38BfwIPAQNlbnYGbWVtb3J5AgABAwIBAAQFAXABAQEHEAEMc3F1ZWV6ZV9zaW1kAAAK4AsB3QsCBn8F" +
  "e0GAcCEEQQAhBQNAQQAhBgJAIAVBAXFFDQAgAyAEakGAEGpBADoAAEEBIQYLAkAgBUECcUUNACADIAQgBmpqQYAQakEBOgAAIAZB" +
  "AWohBgsCQCAFQQRxRQ0AIAMgBiAEampBgBBqQQI6AAAgBkEBaiEGCwJAIAVBCHFFDQAgAyAGIARqakGAEGpBAzoAACAGQQFqIQYL" +
  "AkAgBUEQcUUNACADIAYgBGpqQYAQakEEOgAAIAZBAWohBgsCQCAFQSBxRQ0AIAMgBiAEampBgBBqQQU6AAAgBkEBaiEGCwJAIAVB" +
  "wABxRQ0AIAMgBiAEampBgBBqQQY6AAAgBkEBaiEGCwJAAkAgBUGAAXFFDQAgAyAGIARqakGAEGpBBzoAACAGQQdPDQEgBkEBaiEG" +
  "C0EIIAZrIgdFDQAgAyAGIARqakGAEGpBECAH/AsACyAFQQFqIQUgBEEIaiIEDQALQQAhBQJAAkAgAkEASg0AQQohBwwBCyAAIAJq" +
  "QX9qLQAAIQcLIAAgAWohBCACIQYCQCABIAJrIghBEEgNACAIQXBxIAJqIQkgB/0PIQpBACEFIAIhBgNAIAQgBWr9DCAgICAgICAg" +
  "ICAgICAgICAgACAGav0AAAAiCyAL/QwJCQkJCQkJCQkJCQkJCQkJ/SMiDP1SIg0gAyAKIAv9DQ8QERITFBUWFxgZGhscHR4iCv0M" +
  "ICAgICAgICAgICAgICAgICIO/SQgCv0M9fX19fX19fX19fX19fX19f1u/Qz+/v7+/v7+/v7+/v7+/v7+/Sb9TiALIA79IyAM/VD9" +
  "Tf1Q/WQiB0H/AXEiCEEDdGr9XQAA/Q79WwAAACAEIAhpIAVqIgVqIA0gAyAHQQh2IgdBA3Rq/V0AAP0MCAgICAgICAgICAgICAgI" +
  "CP1u/Q79WwAAACAFIAdpaiEFIAshCiAGQRBqIgYgCUgNAAsLAkAgASAGTA0AIAZBAWohBwJAIAEgBmtBAXFFDQAgACAGaiIJLQAA" +
  "IQgCQAJAIAZBAU4NAEEKIQkMAQsgCUF/ai0AACEJCwJAAkACQCAIQSBGDQAgCEEJRw0BCwJAIAlB/wFxQXdqIglBF00NAEEgIQgM" +
  "AQtBICEIQQEgCXRBg4CABHENAQsgBCAFaiAIOgAAIAVBAWohBQsgBkEBaiEGCyABIAdGDQADQCAAIAZqIggtAAAhBwJAAkAgBkEB" +
  "Tg0AQQohCQwBCyAIQX9qLQAAIQkLAkACQAJAIAdBIEYNACAHQQlHDQELQSAhByAJQf8BcUF3aiIJQRdLDQBBASAJdEGDgIAEcQ0B" +
  "CyAEIAVqIAc6AAAgBUEBaiEFCyAIQQFqLQAAIQcCQAJAIAZBAE4NAEEKIQgMAQsgCC0AACEICwJAAkACQCAHQSBGDQAgB0EJRw0B" +
  "C0EgIQcgCEH/AXFBd2oiCEEXSw0AQQEgCHRBg4CABHENAQsgBCAFaiAHOgAAIAVBAWohBQsgASAGQQJqIgZHDQALCyAEIAVqIgZC" +
  "ipSo0KDBgoUKNwAYIAZCipSo0KDBgoUKNwAQIAZCipSo0KDBgoUKNwAIIAZCipSo0KDBgoUKNwAAQQAhBgJAIAVBEEgNACAFQXBx" +
  "IQlBACEGA0AgACACaiAEIAZqIgf9AAAAIgsgAyAL/QwgICAgICAgICAgICAgICAg/SQgCyAHQRBq/QAAAP0NAQIDBAUGBwgJCgsM" +
  "DQ4PEP0MCgoKCgoKCgoKCgoKCgoKCv0k/VD9ZCIHQf8BcSIIQQN0av1dAAD9Dv1bAAAAIAAgCGkgAmoiAmogCyADIAdBCHYiB0ED" +
  "dGr9XQAA/QwICAgICAgICAgICAgICAgI/W79Dv1bAAAAIAIgB2lqIQIgBkEQaiIGIAlIDQALCwJAIAYgBU4NAANAIAYiA0EBaiEG" +
  "AkACQCAEIANqIgctAAAiA0EgRw0AIAYgBU4NASAHQQFqLQAAQQpGDQELIAAgAmogAzoAACACQQFqIQILIAUgBkcNAAsLIAILACkE" +
  "bmFtZQAREHNpbWQtaW1wb3J0Lndhc20BDwEADHNxdWVlemVfc2ltZABnCXByb2R1Y2VycwEMcHJvY2Vzc2VkLWJ5AQxVYnVudHUg" +
  "Y2xhbmdAMjMuMS44ICgrKzIwMjYxMjAxMDc0MDI1KzA3ZDFlZWQ3ODNmMy0xfmV4cDF+MjAyNjEyMDExOTQwMzYuMTA0KQCdAQ90" +
  "YXJnZXRfZmVhdHVyZXMJKwtidWxrLW1lbW9yeSsPYnVsay1tZW1vcnktb3B0KxZjYWxsLWluZGlyZWN0LW92ZXJsb25nKwptdWx0" +
  "aXZhbHVlKw9tdXRhYmxlLWdsb2JhbHMrE25vbnRyYXBwaW5nLWZwdG9pbnQrD3JlZmVyZW5jZS10eXBlcysIc2lnbi1leHQrB3Np" +
  "bWQxMjg=";

// First index where the output can differ from the input (n = clean).
function firstAnomaly(buf, n) {
  let start = n;
  if (n > 0 && buf[0] === 0x20) start = 0;
  const probes = [["  ", 1], [0x09, 0], ["\n ", 1], [" \n", 0]];
  for (const [needle, shift] of probes) {
    if (start === 0) break;
    const limit = needle === " \n" ? Math.min(n, start + 1) : start;
    const idx = buf.subarray(0, limit).indexOf(needle);
    if (idx !== -1) start = Math.min(start, idx + shift);
  }
  if (start === n && n > 0 && buf[n - 1] === 0x20) start = n - 1;
  return start;
}

// In-place squeeze of buf[start..n); the prefix is already clean. A
// space is emitted optimistically at a run start and backed out if
// a newline or EOF follows it.
function jsSqueeze(buf, n, start) {
  let o = start;
  for (let i = start; i < n; i++) {
    const b = buf[i];
    if (b === 0x20 || b === 0x09) {
      if (o > 0 && buf[o - 1] !== 0x0a && buf[o - 1] !== 0x20) buf[o++] = 0x20;
    } else if (b === 0x0a) {
      if (o > 0 && buf[o - 1] === 0x20) o--;
      buf[o++] = b;
    } else {
      buf[o++] = b;
    }
  }
  if (o > 0 && buf[o - 1] === 0x20) o--;
  return o;
}

function gateName() {
  try {
    const names = fs.readdirSync("/input").filter((x) => x.endsWith(".in"));
    return names.length ? names.sort()[0] : null;
  } catch {
    return null;
  }
}

const gate = gateName();
const inPath = gate ? "/input/" + gate : process.argv[2];
let buf;
let mem = null;
let n;
if (inPath) {
  const fd = fs.openSync(inPath, "r");
  const size = fs.fstatSync(fd).size;
  if (size >= 65536) {
    mem = new WebAssembly.Memory({ initial: Math.ceil(size / 65536) });
    buf = Buffer.from(mem.buffer, 0, size);
  } else {
    buf = Buffer.allocUnsafe(Math.max(size, 0));
  }
  n = 0;
  while (n < size) {
    const r = fs.readSync(fd, buf, n, size - n, null);
    if (r === 0) break;
    n += r;
  }
  fs.closeSync(fd);
  if (n < size) buf = buf.subarray(0, n);
} else {
  buf = fs.readFileSync(0);
  n = buf.length;
}

let o = -1;
if (mem !== null && n >= 65536) {
  if (buf.indexOf(0x20) === -1 && buf.indexOf(0x09) === -1) {
    o = n;
  } else {
    const sampleEnd = Math.min(n, 16384);
    let ws = 0;
    for (let i = 0; i < sampleEnd; i++) {
      if (buf[i] === 0x20 || buf[i] === 0x09) ws++;
    }
    let start = 0;
    if (ws * 50 < sampleEnd) {
      start = firstAnomaly(buf, n);
      if (start === n) o = n;
      else if (start > 0 && buf[start - 1] === 0x20) start--;
    }
    if (o < 0 && n - start >= 65536) {
      try {
        mem.grow(Math.ceil((n + 4096) / 65536));
        buf = Buffer.from(mem.buffer, 0, n);
        const inst = new WebAssembly.Instance(
          new WebAssembly.Module(Buffer.from(WASM_B64, "base64")),
          { env: { memory: mem } });
        o = inst.exports.squeeze_simd(0, n, start, n * 2 + 64);
      } catch {
        o = -1;
      }
    }
  }
}
if (o < 0) o = jsSqueeze(buf, n, firstAnomaly(buf, n));

const outFd = gate
  ? (fs.mkdirSync("/output", { recursive: true }),
     fs.openSync("/output/" + gate.slice(0, -3) + ".out", "w"))
  : 1;
let w = 0;
while (w < o) w += fs.writeSync(outFd, buf, w, o - w);
if (gate) fs.closeSync(outFd);
