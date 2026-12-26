// Whitespace Squeezer: collapse runs of spaces/tabs to one space,
// trim every line, preserve the line structure exactly.
// Usage: node main.ts <path-to-utf8-text-file>
//
// Strategy (byte-level throughout: UTF-8 multibyte sequences never
// contain 0x09/0x0a/0x20, so no decoding is needed):
//  - Small files: in-place JS loop starting at the first "anomaly"
//    (tab, double space, leading/trailing space); the prefix before it
//    is already squeezed and is emitted verbatim.
//  - Large files are read directly into WebAssembly memory. If spaces
//    are dense, an embedded WASM SIMD routine squeezes the whole file
//    in two compaction passes (see C source below). If spaces are
//    sparse, native indexOf scans find the first anomaly cheaply and
//    only the dirty tail goes through SIMD. No space/tab at all means
//    the file is already squeezed.
//  - If WASM SIMD is unavailable, everything falls back to the JS loop.
const {
  openSync, fstatSync, readSync, closeSync, readFileSync, writeSync,
} = require("node:fs");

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

// WASM_B64 is this C compiled with:
//   clang --target=wasm32 -O3 -nostdlib -msimd128 -Wl,--no-entry
//     -Wl,--export=squeeze_simd -Wl,--import-memory
// Input p[0..n), intermediate p[n..2n), output p[start..o), shuffle
// index table (2048 bytes) at the table pointer passed from JS.
//
// #include <wasm_simd128.h>
// typedef unsigned long long uint64_t;
// #define memcpy __builtin_memcpy
// #define memset __builtin_memset
// static int compact16(v128_t v, unsigned int keepMask, unsigned char *out,
//                      int o, const unsigned char *table) {
//   unsigned int m0 = keepMask & 0xff;
//   unsigned int m1 = (keepMask >> 8) & 0xff;
//   v128_t idx0 = wasm_v128_load64_zero(table + m0 * 8);
//   v128_t s0 = wasm_i8x16_swizzle(v, idx0);
//   uint64_t w0 = wasm_i64x2_extract_lane(s0, 0);
//   memcpy(out + o, &w0, 8);
//   o += __builtin_popcount(m0);
//   v128_t idx1 = wasm_v128_load64_zero(table + m1 * 8);
//   idx1 = wasm_i8x16_add(idx1, wasm_i8x16_splat(8));
//   v128_t s1 = wasm_i8x16_swizzle(v, idx1);
//   uint64_t w1 = wasm_i64x2_extract_lane(s1, 0);
//   memcpy(out + o, &w1, 8);
//   o += __builtin_popcount(m1);
//   return o;
// }
// int squeeze_simd(unsigned char *p, int n, int start,
//                  unsigned char *table) {
//   for (int mask = 0; mask < 256; mask++) {
//     int idx = 0;
//     for (int bit = 0; bit < 8; bit++)
//       if (mask & (1 << bit)) table[mask * 8 + idx++] = bit;
//     while (idx < 8) table[mask * 8 + idx++] = 16;
//   }
//   unsigned char *mid = p + n;
//   int o = 0;
//   unsigned char pb0 = start > 0 ? p[start - 1] : 0x0a;
//   v128_t prev = wasm_i8x16_splat(pb0);
//   v128_t space = wasm_i8x16_splat(0x20);
//   v128_t tab = wasm_i8x16_splat(0x09);
//   v128_t nl = wasm_i8x16_splat(0x0a);
//   int i = start;
//   int nFull = start + ((n - start) & ~15);
//   // Pass 1: keep a space/tab only if the previous byte is text
//   // (not space/tab/newline); convert kept tabs to spaces. This
//   // collapses runs and trims line starts, but a single trailing
//   // space before a newline may remain for pass 2.
//   for (; i < nFull; i += 16) {
//     v128_t v = wasm_v128_load(p + i);
//     v128_t prevVec = wasm_i8x16_shuffle(prev, v,
//       15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30);
//     v128_t isWs = wasm_v128_or(wasm_i8x16_eq(v, space),
//                                wasm_i8x16_eq(v, tab));
//     v128_t prevBad = wasm_v128_or(
//       wasm_v128_or(wasm_i8x16_eq(prevVec, space),
//                    wasm_i8x16_eq(prevVec, tab)),
//       wasm_i8x16_eq(prevVec, nl));
//     v128_t keep = wasm_v128_or(wasm_v128_not(isWs),
//                                wasm_v128_not(prevBad));
//     v128_t v2 = wasm_v128_bitselect(space, v, wasm_i8x16_eq(v, tab));
//     o = compact16(v2, wasm_i8x16_bitmask(keep), mid, o, table);
//     prev = v;
//   }
//   for (; i < n; i++) { // scalar tail, same rule
//     unsigned char b = p[i];
//     unsigned char pb = i > 0 ? p[i - 1] : 0x0a;
//     if (b == 0x20 || b == 0x09) {
//       if (pb != 0x20 && pb != 0x09 && pb != 0x0a) mid[o++] = 0x20;
//     } else mid[o++] = b;
//   }
//   int m = o;
//   // Pass 2: delete a space that sits before a newline or at EOF.
//   memset(mid + m, 0x0a, 32);
//   o = start;
//   int mFull = m & ~15;
//   i = 0;
//   for (; i < mFull; i += 16) {
//     v128_t v = wasm_v128_load(mid + i);
//     v128_t next = wasm_v128_load(mid + i + 16);
//     v128_t nextVec = wasm_i8x16_shuffle(v, next,
//       1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16);
//     v128_t drop = wasm_v128_and(wasm_i8x16_eq(v, space),
//                                 wasm_i8x16_eq(nextVec, nl));
//     unsigned int keepMask =
//       wasm_i8x16_bitmask(wasm_v128_not(drop)) & 0xffff;
//     o = compact16(v, keepMask, p, o, table);
//   }
//   for (; i < m; i++) {
//     unsigned char b = mid[i];
//     if (b == 0x20 && (i + 1 >= m || mid[i + 1] == 0x0a)) continue;
//     p[o++] = b;
//   }
//   return o;
// }

// First index where output can differ from input, or n if already squeezed.
function firstAnomaly(buf, n) {
  let start = n;
  if (n > 0 && buf[0] === 0x20) start = 0;
  if (start > 0) {
    let idx = buf.indexOf("  ");
    if (idx !== -1) start = Math.min(start, idx + 1);
    if (start > 0) {
      idx = buf.subarray(0, start).indexOf(0x09);
      if (idx !== -1) start = idx;
    }
    if (start > 0) {
      idx = buf.subarray(0, start).indexOf("\n ");
      if (idx !== -1) start = Math.min(start, idx + 1);
    }
    if (start > 0) {
      idx = buf.subarray(0, Math.min(n, start + 1)).indexOf(" \n");
      if (idx !== -1) start = Math.min(start, idx);
    }
    if (start === n && n > 0 && buf[n - 1] === 0x20) start = n - 1;
  }
  return start;
}

// In-place JS squeeze of buf[start..n); prefix buf[0..start) is already
// squeezed. Optimistic space: emit one space at the start of an internal
// space/tab run, back it out if a newline or EOF follows.
function jsSqueeze(buf, n, start) {
  let o = start;
  for (let i = start; i < n; i++) {
    const b = buf[i];
    if (b > 0x20) {
      buf[o++] = b;
    } else if (b === 0x20 || b === 0x09) {
      if (o > 0) {
        const p = buf[o - 1];
        if (p !== 0x0a && p !== 0x20) buf[o++] = 0x20;
      }
    } else if (b === 0x0a) {
      if (o > 0 && buf[o - 1] === 0x20) o--;
      buf[o++] = b;
    } else {
      buf[o++] = b; // other control bytes are ordinary content
    }
  }
  if (o > 0 && buf[o - 1] === 0x20) o--;
  return o;
}

const path = process.argv[2];
const fd = openSync(path, "r");
const size = fstatSync(fd).size;
let buf;
let mem = null;
if (size >= 65536) {
  // Read large files straight into WASM memory: no extra copy, and the
  // SIMD routine works in place there (grown later for its scratch area).
  mem = new WebAssembly.Memory({ initial: Math.ceil(size / 65536) });
  buf = Buffer.from(mem.buffer, 0, size);
} else if (size > 0) {
  buf = Buffer.allocUnsafe(size);
} else {
  closeSync(fd);
  buf = readFileSync(path); // empty or special file: let Node handle it
}
let n = buf.length;
if (size > 0) {
  let read = 0;
  while (read < size) {
    const r = readSync(fd, buf, read, size - read, null);
    if (r === 0) break;
    read += r;
  }
  closeSync(fd);
  n = read;
  if (n < size) buf = buf.subarray(0, n);
}

let o = -1;
if (mem !== null && n >= 65536) {
  if (buf.indexOf(0x20) === -1 && buf.indexOf(0x09) === -1) {
    o = n; // no spaces or tabs anywhere: already squeezed
  } else {
    // Sample space/tab density: dense input goes straight to SIMD
    // (anomaly scans would cost more than squeezing); sparse input
    // is usually clean or dirty only in a tail, which indexOf finds.
    const sampleEnd = Math.min(n, 16384);
    let ws = 0;
    for (let i = 0; i < sampleEnd; i++) {
      const b = buf[i];
      if (b === 0x20 || b === 0x09) ws++;
    }
    let start = 0;
    if (ws * 50 < sampleEnd) {
      start = firstAnomaly(buf, n);
      if (start === n) o = n;
      else if (start > 0 && buf[start - 1] === 0x20) start--;
    }
    if (o < 0 && n - start >= 65536) {
      let inst = null;
      try {
        mem.grow(Math.ceil((n + 4096) / 65536));
        buf = Buffer.from(mem.buffer, 0, n);
        const bytes = Buffer.from(WASM_B64, "base64");
        inst = new WebAssembly.Instance(
          new WebAssembly.Module(bytes), { env: { memory: mem } });
      } catch (e) {
        inst = null; // no WASM SIMD: fall through to the JS loop
      }
      if (inst !== null) o = inst.exports.squeeze_simd(0, n, start, n * 2 + 64);
    }
  }
}
if (o < 0) o = jsSqueeze(buf, n, firstAnomaly(buf, n));

let w = 0;
while (w < o) w += writeSync(1, buf, w, o - w);
