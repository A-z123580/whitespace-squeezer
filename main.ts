// whitespace-squeezer — collapse every run of spaces/tabs to a single
// space, trim leading/trailing spaces/tabs on each line, and preserve the
// line structure exactly (same LF count, same final-newline presence,
// blank lines stay blank).
//
// Pure JS, one in-place byte pass over a Buffer, no text decoding at all.
// That makes it UTF-8 safe by construction: every byte of a multi-byte
// UTF-8 sequence is >= 0x80, so it can never be mistaken for space (0x20),
// tab (0x09), LF (0x0A) or CR (0x0D). Invalid byte sequences, NULs, VT/FF
// and NBSP bytes likewise pass through untouched — only 0x20/0x09 runs
// are squeezed, exactly as specified.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";

// Squeeze buf in place and return the new length. The write index w never
// passes the read index i (the output is never longer than the input), so
// no second buffer is needed.
//
// state: 0 = at line start, nothing emitted yet (blanks are skipped,
//            which is the left trim)
//        1 = inside content
//        2 = a blank run followed content: exactly one space is "owed",
//            paid only if more content follows on this line. At LF/CR/EOF
//            the owed space is simply never written, which is the
//            right trim.
//
// The loop is run-oriented rather than byte-at-a-time: content runs
// (bytes > 0x20, which includes every UTF-8 byte) are copied by a tight
// inner loop with a single comparison per byte, and blank runs are
// skipped by their own tight loop. When a 64 KiB sample shows long
// average content runs (long lines / few blanks), long runs are instead
// scanned once and moved with the native copyWithin memmove, which is
// several times faster there; the peek of 16 consecutive content bytes
// keeps short words on the byte loop so copyWithin call overhead never
// hits word-sized runs. Both paths are the same single in-place pass.
function squeeze(buf) {
  const n = buf.length;
  let longRuns = false;
  if (n > 262144) {
    // Sample only: count content bytes and content runs, mutate nothing.
    let content = 0;
    let runs = 0;
    let inRun = false;
    const m = 65536;
    for (let i = 0; i < m; i++) {
      if (buf[i] > 32) {
        content++;
        if (!inRun) {
          runs++;
          inRun = true;
        }
      } else {
        inRun = false;
      }
    }
    longRuns = runs > 0 && content >= runs * 20;
  }
  let w = 0;
  let i = 0;
  let state = 0;
  while (i < n) {
    let c = buf[i];
    if (c > 32) {
      // Content run. Pay the single owed space first (w < i whenever
      // state is 2, since at least one blank was skipped).
      if (state === 2) buf[w++] = 32;
      state = 1;
      if (
        longRuns &&
        i + 16 < n &&
        buf[i + 1] > 32 && buf[i + 2] > 32 && buf[i + 3] > 32 &&
        buf[i + 4] > 32 && buf[i + 5] > 32 && buf[i + 6] > 32 &&
        buf[i + 7] > 32 && buf[i + 8] > 32 && buf[i + 9] > 32 &&
        buf[i + 10] > 32 && buf[i + 11] > 32 && buf[i + 12] > 32 &&
        buf[i + 13] > 32 && buf[i + 14] > 32 && buf[i + 15] > 32 &&
        buf[i + 16] > 32
      ) {
        const start = i;
        i += 17;
        while (i < n && buf[i] > 32) i++;
        if (w !== start) buf.copyWithin(w, start, i);
        w += i - start;
      } else {
        do {
          buf[w++] = c;
          c = buf[++i];
        } while (i < n && c > 32);
      }
    } else if (c === 32 || c === 9) {
      // Blank run: emit nothing, just owe one space if the line already
      // has content. Skipping the whole run here is the compression.
      if (state === 1) state = 2;
      do {
        c = buf[++i];
      } while (i < n && (c === 32 || c === 9));
    } else if (c === 10 || c === 13) {
      // LF or CR: line structure copied verbatim (CRLF stays CRLF, a
      // lone CR stays a lone CR), owed space dropped, back to line start.
      buf[w++] = c;
      i++;
      state = 0;
    } else {
      // Other control bytes (NUL, VT, FF, ...) are content, one at a time.
      if (state === 2) buf[w++] = 32;
      buf[w++] = c;
      i++;
      state = 1;
    }
  }
  return w;
}

function runFile(inPath, outPath) {
  const buf = readFileSync(inPath);
  const out = buf.subarray(0, squeeze(buf));
  if (outPath === null) process.stdout.write(out);
  else writeFileSync(outPath, out);
}

// Gate mode first: every /input/<id>.in becomes /output/<id>.out.
// Local fallbacks: `node main.ts <file>` writes to stdout, and with no
// argument stdin is squeezed to stdout.
let gateFiles = [];
try {
  gateFiles = readdirSync("/input").filter((f) => f.endsWith(".in"));
} catch {}
if (gateFiles.length) {
  try {
    mkdirSync("/output", { recursive: true });
  } catch {}
  for (const f of gateFiles) {
    runFile("/input/" + f, "/output/" + f.slice(0, -3) + ".out");
  }
} else if (process.argv[2]) {
  runFile(process.argv[2], null);
} else {
  const buf = readFileSync(0);
  process.stdout.write(buf.subarray(0, squeeze(buf)));
}
