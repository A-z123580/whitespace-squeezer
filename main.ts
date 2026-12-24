// Whitespace Squeezer: collapse runs of spaces/tabs to one space,
// trim every line, preserve the line structure exactly.
// Usage: node main.ts <path-to-utf8-text-file>
import { readFileSync } from "node:fs";

const buf = readFileSync(process.argv[2]);
const out = Buffer.allocUnsafe(buf.length);
const n = buf.length;
let o = 0;
let lineStart = true; // nothing but whitespace seen yet on this line
let pendingSpace = false; // a collapsed space is owed if more text follows

// Single byte pass: UTF-8 multibyte sequences never contain 0x09/0x0a/0x20,
// so byte-level handling is exact and avoids decoding the whole file.
for (let i = 0; i < n; i++) {
  const b = buf[i];
  if (b === 0x0a) {
    // newline: drop any pending space (trailing trim), keep structure
    pendingSpace = false;
    lineStart = true;
    out[o++] = b;
  } else if (b === 0x20 || b === 0x09) {
    if (!lineStart) pendingSpace = true;
  } else {
    if (pendingSpace) {
      out[o++] = 0x20;
      pendingSpace = false;
    }
    lineStart = false;
    out[o++] = b;
  }
}

process.stdout.write(out.subarray(0, o));
