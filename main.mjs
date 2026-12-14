// Fastest Top-10 Word Frequency Sprint in Node.
//
// main.ts is a one-line shim importing this file: Node's type-stripping
// transform of a full-size main.ts costs measurable CPU on every cold
// run, while this .mjs is parsed as plain JavaScript.
//
// Strategy, chosen by cold-process timing (each test is a fresh
// `node main.ts`, so JIT warm-up is part of the cost):
//
//  * Normal inputs: one pass over the raw bytes with a hand-rolled
//    open-addressing hash table. No per-word string is ever allocated;
//    the only strings built are the (at most ten) answer lines. This
//    beat split/match + Map counting by roughly 3x cold.
//  * Very-long-word inputs (detected by sampling): native split + Map,
//    because then there are few words and the scanning happens in
//    native code instead of a per-byte JS loop.
//
// Everything runs inside main(): V8 optimises long loops inside a
// function (on-stack replacement), while the same loop at top level
// stays interpreted — measured at several times slower cold.
//
// Hash table layout: one Int32Array, four slots per entry
//   [hash, startOffset, length, count]
// so a probe touches a single cache line. A word is identified by its
// full byte sequence: the 32-bit hash only picks the probe chain, and a
// slot counts as the same word only after length, hash AND every byte
// match, so engineered hash collisions (and words like "constructor")
// count correctly. Counts are Int32, far above the largest test count.
//
// The scan treats any byte outside a-z as a separator (the input holds
// only lowercase words and spaces/tabs/CR/LF), which handles whitespace
// runs, CRLF, lone CRs, and a first/last word with no whitespace around
// it. Finally one sweep over the table keeps the best ten entries in a
// tiny insertion-sorted array ordered by count descending, then word
// ascending in byte order (a word that prefixes another comes first).
// Candidates below the current 10th count are rejected without a word
// comparison; ties at the 10th place are settled by the byte
// comparison, so exactly the right ten survive.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

function main() {
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

  const names = readdirSync(inDir);
  let name = names[0];
  for (let k = 0; k < names.length; k++) {
    if (names[k].endsWith('.in')) { name = names[k]; break; }
  }
  const id = name.endsWith('.in') ? name.slice(0, -3) : name;
  const buf = readFileSync(inDir + '/' + name);
  const n = buf.length;

  // Adaptive path for very long words. Sample four 512-byte windows
  // spread over the file so a single long word at the start cannot
  // trigger it: if separators are rarer than 1 in 16 sampled bytes,
  // words average well over 15 letters and split + Map wins. Every
  // other shape (prose, ties, many distinct, short words) averages
  // under 9 letters per word and takes the hash-table path.
  if (n > 1048576) {
    let seps = 0;
    const step = n >> 2;
    for (let w = 0; w < 4; w++) {
      const base = w * step;
      for (let k = 0; k < 512; k++) {
        const b = buf[base + k];
        if (b < 97 || b > 122) seps++;
      }
    }
    if (seps * 16 < 2048) {
      const counts = new Map();
      for (const w of buf.toString('latin1').split(/[^a-z]+/)) {
        if (w) counts.set(w, (counts.get(w) || 0) + 1);
      }
      const topWord = [];
      const topCnt = [];
      for (const [w, c] of counts) {
        if (topWord.length === 10 &&
            (c < topCnt[9] || (c === topCnt[9] && w > topWord[9]))) {
          continue;
        }
        let j = topWord.length < 10 ? topWord.length : 9;
        while (j > 0 && (topCnt[j - 1] < c ||
               (topCnt[j - 1] === c && topWord[j - 1] > w))) {
          topWord[j] = topWord[j - 1];
          topCnt[j] = topCnt[j - 1];
          j--;
        }
        topWord[j] = w;
        topCnt[j] = c;
      }
      let out = '';
      for (let j = 0; j < topWord.length; j++) {
        out += topWord[j] + ' ' + topCnt[j] + '\n';
      }
      writeFileSync(outDir + '/' + id + '.out', out);
      return;
    }
  }

  // Size the table from the file: big enough that typical inputs never
  // grow, small enough that zeroing and the final sweep stay cheap. It
  // doubles (rehashing from the stored hashes, no byte rescan) past 75%
  // load, which covers inputs with far more distinct words than the
  // file size suggests.
  let cap = 1024;
  while (cap < 65536 && cap * 16 < n) cap <<= 1;
  let mask = cap - 1;
  let wrap = mask * 4 + 3;
  let growAt = (cap * 3) >> 2;
  let used = 0;
  let tab = new Int32Array(cap * 4);

  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97 || c > 122) { i++; continue; }
    const st = i;
    let h = 0;
    // Multiplier-31 polynomial hash, fused into the word scan so each
    // byte is touched once. (h << 5) - h is h * 31 in 32-bit arithmetic.
    do {
      h = ((h << 5) - h + c) | 0;
      i++;
    } while (i < n && (c = buf[i]) >= 97 && c <= 122);
    const len = i - st;

    let idx = ((h ^ (h >>> 16)) & mask) * 4;
    for (;;) {
      const slotLen = tab[idx + 2];
      if (slotLen === 0) {
        tab[idx] = h;
        tab[idx + 1] = st;
        tab[idx + 2] = len;
        tab[idx + 3] = 1;
        if (++used > growAt) {
          const old = tab;
          cap <<= 1;
          mask = cap - 1;
          wrap = mask * 4 + 3;
          growAt = (cap * 3) >> 2;
          tab = new Int32Array(cap * 4);
          const oldLength = old.length;
          for (let k = 0; k < oldLength; k += 4) {
            if (old[k + 2] === 0) continue;
            const hh = old[k];
            let j = ((hh ^ (hh >>> 16)) & mask) * 4;
            while (tab[j + 2] !== 0) j = (j + 4) & wrap;
            tab[j] = hh;
            tab[j + 1] = old[k + 1];
            tab[j + 2] = old[k + 2];
            tab[j + 3] = old[k + 3];
          }
        }
        break;
      }
      if (slotLen === len && tab[idx] === h) {
        const s0 = tab[idx + 1];
        let eq = 1;
        for (let k = 0; k < len; k++) {
          if (buf[s0 + k] !== buf[st + k]) { eq = 0; break; }
        }
        if (eq) { tab[idx + 3]++; break; }
      }
      idx = (idx + 4) & wrap;
    }
  }

  // Byte-order comparison of two words in the buffer: negative when the
  // first word sorts before the second; a strict prefix sorts first.
  function cmpWord(aStart, aLen, bStart, bLen) {
    const m = aLen < bLen ? aLen : bLen;
    for (let k = 0; k < m; k++) {
      const d = buf[aStart + k] - buf[bStart + k];
      if (d !== 0) return d;
    }
    return aLen - bLen;
  }

  // Best ten, insertion-sorted: count descending, word ascending.
  const topSlot = new Int32Array(10);
  const topCount = new Int32Array(10);
  let topN = 0;
  const tabLength = tab.length;
  for (let o = 0; o < tabLength; o += 4) {
    const count = tab[o + 3];
    if (count === 0) continue;
    if (topN === 10) {
      if (count < topCount[9]) continue;
      if (count === topCount[9] &&
          cmpWord(tab[o + 1], tab[o + 2],
                  tab[topSlot[9] * 4 + 1], tab[topSlot[9] * 4 + 2]) >= 0) {
        continue;
      }
    }
    let j = topN < 10 ? topN++ : 9;
    while (j > 0) {
      const prevCount = topCount[j - 1];
      if (prevCount > count) break;
      if (prevCount === count &&
          cmpWord(tab[topSlot[j - 1] * 4 + 1], tab[topSlot[j - 1] * 4 + 2],
                  tab[o + 1], tab[o + 2]) < 0) {
        break;
      }
      topSlot[j] = topSlot[j - 1];
      topCount[j] = prevCount;
      j--;
    }
    topSlot[j] = o >> 2;
    topCount[j] = count;
  }

  let out = '';
  for (let j = 0; j < topN; j++) {
    const o = topSlot[j] * 4;
    out += buf.toString('latin1', tab[o + 1], tab[o + 1] + tab[o + 2]) +
           ' ' + topCount[j] + '\n';
  }
  writeFileSync(outDir + '/' + id + '.out', out);
}

main();
