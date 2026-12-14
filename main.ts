// Fastest Top-10 Word Frequency Sprint in Node (entrypoint main.ts)
// Byte-scan + open-addressing hash table over typed arrays (stdlib only).
// No string is created per word occurrence; strings are materialised
// only for the (at most) 10 words in the final output.
// Interface: /input/<id>.in -> /output/<id>.out, with stdin/stdout
// fallback (the public sample pipes through stdin).
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';

const inDir = process.env.INPUT_DIR || '/input';
const outDir = process.env.OUTPUT_DIR || '/output';

let buf = null;
let outPath = null;
try {
  const names = readdirSync(inDir);
  let name = null;
  for (let i = 0; i < names.length; i++) {
    if (names[i].endsWith('.in')) { name = names[i]; break; }
  }
  if (name === null && names.length > 0) name = names[0];
  if (name !== null) {
    buf = readFileSync(inDir + '/' + name);
    const base = name.endsWith('.in') ? name.slice(0, -3) : name;
    outPath = outDir + '/' + base + '.out';
  }
} catch {
  buf = null;
}
if (buf === null) {
  try { buf = readFileSync(0); } catch { buf = Buffer.alloc(0); }
}

const n = buf.length;

// Capacity: power of two, sized from input length so the load factor
// stays low even if almost every word is distinct. Grows if needed.
let cap = 16;
while (cap * 5 < n && cap < (1 << 26)) cap <<= 1;
let mask = cap - 1;
let offs = new Int32Array(cap).fill(-1);
let lens = new Int32Array(cap);
let cnts = new Uint32Array(cap);
let hashes = new Int32Array(cap);
let used = 0;
const usedIdx = [];

function grow() {
  const oldOffs = offs, oldLens = lens, oldCnts = cnts, oldHashes = hashes;
  cap <<= 1;
  mask = cap - 1;
  offs = new Int32Array(cap).fill(-1);
  lens = new Int32Array(cap);
  cnts = new Uint32Array(cap);
  hashes = new Int32Array(cap);
  usedIdx.length = 0;
  for (let i = 0; i < oldOffs.length; i++) {
    const o = oldOffs[i];
    if (o < 0) continue;
    let idx = oldHashes[i] & mask;
    while (offs[idx] >= 0) idx = (idx + 1) & mask;
    offs[idx] = o;
    lens[idx] = oldLens[i];
    cnts[idx] = oldCnts[i];
    hashes[idx] = oldHashes[i];
    usedIdx.push(idx);
  }
}

// Insert or increment the word buf[start .. start+len) with hash h.
function addWord(start, len, h) {
  let idx = h & mask;
  for (;;) {
    const o = offs[idx];
    if (o < 0) {
      offs[idx] = start;
      lens[idx] = len;
      cnts[idx] = 1;
      hashes[idx] = h;
      usedIdx.push(idx);
      if (++used * 10 > cap * 7) grow();
      return;
    }
    if (hashes[idx] === h && lens[idx] === len) {
      let same = true;
      for (let j = 0; j < len; j++) {
        if (buf[o + j] !== buf[start + j]) { same = false; break; }
      }
      if (same) { cnts[idx]++; return; }
    }
    idx = (idx + 1) & mask;
  }
}

// Single byte scan: hash while scanning, finalise at separators.
let start = -1;
let h = 5381;
for (let i = 0; i < n; i++) {
  const b = buf[i];
  if (b >= 97 && b <= 122) {
    if (start < 0) { start = i; h = 5381; }
    h = ((h << 5) + h + b) | 0;
  } else if (start >= 0) {
    addWord(start, i - start, h);
    start = -1;
  }
}
if (start >= 0) addWord(start, n - start, h);

// Lexicographic compare of two table slots by their bytes in buf.
function lexLess(a, b) {
  const oa = offs[a], ob = offs[b];
  const la = lens[a], lb = lens[b];
  const m = la < lb ? la : lb;
  for (let j = 0; j < m; j++) {
    const d = buf[oa + j] - buf[ob + j];
    if (d !== 0) return d < 0;
  }
  return la < lb;
}

// Top-10 insertion: best first (count desc, then word asc).
const top = [];
for (let u = 0; u < usedIdx.length; u++) {
  const idx = usedIdx[u];
  const c = cnts[idx];
  if (top.length === 10) {
    const last = top[9];
    if (c < cnts[last]) continue;
    if (c === cnts[last] && !lexLess(idx, last)) continue;
  }
  let pos = top.length;
  while (pos > 0) {
    const prev = top[pos - 1];
    if (cnts[prev] > c) break;
    if (cnts[prev] === c && lexLess(prev, idx)) break;
    pos--;
  }
  top.splice(pos, 0, idx);
  if (top.length > 10) top.length = 10;
}

let out = '';
for (let i = 0; i < top.length; i++) {
  const idx = top[i];
  out += buf.toString('ascii', offs[idx], offs[idx] + lens[idx]) + ' ' + cnts[idx] + '\n';
}

if (outPath !== null) {
  try { mkdirSync(outDir, { recursive: true }); } catch { /* exists */ }
  writeFileSync(outPath, out);
} else {
  process.stdout.write(out);
}
