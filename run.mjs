// Fastest Phone Normalizer: one pass over the input bytes.
// Each line is read by the seven steps of the task: drop a well-formed
// extension, keep digits and at most one leading +, take at most one
// international prefix (00 or 011), match a calling code from the table,
// drop one trunk 0 where the table has one, and check the national length.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

// Calling codes: [code, has trunk 0, allowed national lengths...]
const ROWS = [
  [1, 0, 10], [20, 1, 8, 9, 10], [27, 1, 9], [30, 0, 10], [31, 1, 9],
  [32, 1, 8, 9], [33, 1, 9], [34, 0, 9], [39, 0, 6, 7, 8, 9, 10, 11],
  [40, 1, 9], [41, 1, 9], [44, 1, 9, 10], [45, 0, 8], [46, 1, 7, 8, 9],
  [47, 0, 8], [48, 0, 9], [49, 1, 6, 7, 8, 9, 10, 11], [51, 1, 8, 9],
  [52, 0, 10], [55, 1, 10, 11], [56, 0, 9], [60, 1, 8, 9, 10],
  [61, 1, 9], [64, 1, 8, 9, 10], [65, 0, 8], [66, 1, 8, 9], [81, 1, 9, 10],
  [82, 1, 8, 9, 10], [84, 1, 9, 10], [86, 1, 10, 11], [90, 1, 10],
  [91, 1, 10], [92, 1, 9, 10], [94, 1, 9], [212, 1, 9], [234, 1, 8, 10],
  [254, 1, 9], [351, 0, 9], [353, 1, 7, 8, 9], [380, 1, 9], [420, 0, 9],
  [852, 0, 8], [886, 1, 8, 9], [966, 1, 9], [971, 1, 8, 9], [972, 1, 8, 9],
];
// info[code]: bit 13 = trunk 0, bit L set = national length L allowed.
// No calling code begins with another, so probing 3, 2, then 1 digits
// can match at most one row.
const INFO = new Int16Array(1000);
for (const row of ROWS) {
  let v = row[1] << 13;
  for (let i = 2; i < row.length; i++) v |= 1 << row[i];
  INFO[row[0]] = v;
}

// Character classes: 1 digit, 2 noise, 3 plus, 4 letter or #, 0 other.
const CLS = new Uint8Array(128);
for (let c = 48; c <= 57; c++) CLS[c] = 1;
for (const c of [32, 9, 45, 46, 47, 40, 41]) CLS[c] = 2;
CLS[43] = 3;
for (let c = 65; c <= 90; c++) CLS[c] = 4;
for (let c = 97; c <= 122; c++) CLS[c] = 4;
CLS[35] = 4;

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inDir).find((f) => f.endsWith(".in"));
const buf = readFileSync(inDir + "/" + name);
const n = buf.length;
const out = Buffer.allocUnsafe(n * 8 + 16);
const d = new Uint8Array(72); // digits of the current line, values 0-9
let o = 0;
let s = 0;

while (s < n) {
  let e = buf.indexOf(10, s); // LF
  if (e < 0) e = n;
  let end = e;
  if (end > s && buf[end - 1] === 13) end--; // CR of a CR LF ending

  let nd = 0;
  let plus = 0;
  let bad = 0;
  let i = s;
  for (; i < end; i++) {
    const c = buf[i];
    const cls = CLS[c];
    if (cls === 1) {
      d[nd++] = c - 48;
    } else if (cls === 2) {
      // noise: space, tab, hyphen, dot, slash, brackets
    } else if (cls === 3) { // +
      if (plus || nd) { bad = 1; break; }
      plus = 1;
    } else if (cls === 4) {
      // Step 1: the tail from here must be exactly an extension.
      let p = i;
      const c0 = c | 32;
      if (c === 35) { // #
        p = i + 1;
      } else if (c0 === 120) { // x
        p = i + 1;
      } else if (c0 === 101 && end - i >= 3 &&
                 (buf[i + 1] | 32) === 120 && (buf[i + 2] | 32) === 116) {
        // ext, ext. or extension (longest first)
        if (end - i >= 9 && (buf[i + 3] | 32) === 101 &&
            (buf[i + 4] | 32) === 110 && (buf[i + 5] | 32) === 115 &&
            (buf[i + 6] | 32) === 105 && (buf[i + 7] | 32) === 111 &&
            (buf[i + 8] | 32) === 110) {
          p = i + 9;
        } else if (buf[i + 3] === 46) {
          p = i + 4;
        } else {
          p = i + 3;
        }
      } else {
        bad = 1;
        break;
      }
      while (p < end && (buf[p] === 32 || buf[p] === 9)) p++;
      let extDigits = 0;
      while (p < end && buf[p] >= 48 && buf[p] <= 57) { p++; extDigits++; }
      while (p < end && (buf[p] === 32 || buf[p] === 9)) p++;
      if (extDigits < 1 || extDigits > 6 || p !== end) bad = 1;
      break; // the number part is done either way
    } else {
      bad = 1;
      break;
    }
  }

  // Steps 3-7 on the collected digits.
  let a = 0; // first digit of calling code + national part
  let codeLen = 0;
  let natStart = 0;
  if (!bad && nd > 0) {
    if (plus) {
      a = 0;
    } else if (nd >= 2 && d[0] === 0 && d[1] === 0) {
      a = 2;
    } else if (nd >= 3 && d[0] === 0 && d[1] === 1 && d[2] === 1) {
      a = 3;
    } else if (d[0] === 0) {
      bad = 1;
    } else if (nd === 10 && d[0] >= 2) {
      // Ten digits with no prefix: a North American national number.
      out[o++] = 43;
      out[o++] = 49;
      for (let k = 0; k < 10; k++) out[o++] = d[k] + 48;
      out[o++] = 10;
      s = e + 1;
      continue;
    }
    if (!bad) {
      const m = nd - a;
      if (m < 1 || d[a] === 0) bad = 1; // no calling code begins with 0
      let info = 0;
      let code = 0;
      if (m >= 3) {
        code = d[a] * 100 + d[a + 1] * 10 + d[a + 2];
        info = INFO[code];
        if (info) codeLen = 3;
      }
      if (!info && m >= 2) {
        code = d[a] * 10 + d[a + 1];
        info = INFO[code];
        if (info) codeLen = 2;
      }
      if (!info && m >= 1) {
        code = d[a];
        info = INFO[code];
        if (info) codeLen = 1;
      }
      if (!info) {
        bad = 1;
      } else {
        natStart = a + codeLen;
        if ((info & 8192) && natStart < nd && d[natStart] === 0) natStart++;
        const natLen = nd - natStart;
        if (natLen > 11 || !(info & (1 << natLen))) {
          bad = 1;
        } else if (code === 1) {
          if (d[natStart] < 2) bad = 1;
        } else if (code !== 39 && d[natStart] === 0) {
          bad = 1; // only Italy keeps a leading 0
        }
      }
    }
  } else {
    bad = 1;
  }

  if (bad) {
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
  } else {
    out[o++] = 43; // +
    for (let k = a; k < a + codeLen; k++) out[o++] = d[k] + 48;
    for (let k = natStart; k < nd; k++) out[o++] = d[k] + 48;
    out[o++] = 10;
  }
  s = e + 1;
}

writeFileSync(outDir + "/" + name.slice(0, -3) + ".out", out.subarray(0, o));
