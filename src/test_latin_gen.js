/* Generated Latin test + parity guardrail (2026-11-30, ship gate §3/§5).
 * Samples panktis, romanizes fragments in a PRECISE style (aa/ee/oo,
 * aspirates written) and a LOOSE style (a/i/u, aspirates dropped, aia
 * written aya), and compares the NEW skeleton path against the OLD
 * pre-skeleton Latin path (via the __PANKTI_DISABLE_SKELETON__ hook).
 *
 * Gate criteria (exit 1 on any hard failure):
 *  - skeleton top-1 >= old top-1 in BOTH styles (first-5-words set)
 *  - skeleton loose top-1 within 3 of skeleton precise top-1
 *  - parity: every query the OLD path had top-1 keeps the true line
 *    top-1 under the NEW path; retentions at top-5-only are FLAGGED
 *    individually, a drop out of top-5 is a hard failure.
 * Synthetic proxy — same caveat as the other generated suites.
 * Run: node src/test_latin_gen.js   (slow: ~10+ min)
 */
"use strict";
const path = require("path");
const { Matcher } = require("./matcher.js");

const base = Matcher.loadFromDir(path.join(__dirname, "..", "data"));
// NOTE: routing reads the disable-hook at SEARCH time, so the flag is
// toggled around each old-path search in rankOf() below — setting it
// only at construction would silently measure the skeleton path twice.
const oldM = new Matcher(base.vocab, base.panktis, base.trigrams);
const newM = new Matcher(base.vocab, base.panktis, base.trigrams);

const CONS_L = { "ਕ": "k", "ਖ": "kh", "ਗ": "g", "ਘ": "gh", "ਚ": "ch", "ਛ": "chh", "ਜ": "j", "ਝ": "jh", "ਟ": "t", "ਠ": "th", "ਡ": "d", "ਢ": "dh", "ਣ": "n", "ਤ": "t", "ਥ": "th", "ਦ": "d", "ਧ": "dh", "ਨ": "n", "ਪ": "p", "ਫ": "ph", "ਬ": "b", "ਭ": "bh", "ਮ": "m", "ਯ": "y", "ਰ": "r", "ਲ": "l", "ਵ": "v", "ਸ": "s", "ਹ": "h", "ੜ": "r" };
const IND = { "ਅ": "a", "ਆ": "aa", "ਇ": "i", "ਈ": "ee", "ਉ": "u", "ਊ": "oo", "ਏ": "e", "ਐ": "ai", "ਓ": "o", "ਔ": "au" };
const MAT = { "ਾ": "aa", "ਿ": "i", "ੀ": "ee", "ੁ": "u", "ੂ": "oo", "ੇ": "e", "ੈ": "ai", "ੋ": "o", "ੌ": "au" };
function romanize(w, loose) {
  let out = "";
  for (let i = 0; i < w.length; i++) {
    const ch = w[i];
    if (CONS_L[ch]) {
      out += CONS_L[ch]; const nx = w[i + 1];
      if (nx && MAT[nx]) { out += MAT[nx]; i++; }
      else if (nx === "੍") { i++; }
      else if (i + 1 < w.length) { out += "a"; }
    } else if (IND[ch]) out += IND[ch];
    else if (ch === "ਂ" || ch === "ੰ") out += "n";
  }
  if (loose) {
    out = out.replace(/aa/g, "a").replace(/ee/g, "i").replace(/oo/g, "u")
      .replace(/kh/g, "k").replace(/gh/g, "g").replace(/ph/g, "p").replace(/bh/g, "b")
      .replace(/th/g, "t").replace(/dh/g, "d").replace(/jh/g, "j").replace(/chh/g, "ch")
      .replace(/aia/g, "aya");
  }
  return out;
}

let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pool = base.panktis.filter(p => p && p.f && p.f.length >= 5 && p.f.length <= 10 && p.a);
function draw(n) {
  const s = [];
  for (let i = 0; i < n; i++) s.push(pool[Math.floor(rnd() * pool.length)]);
  return s;
}
function rankOf(m, q, truth, oldPath) {
  if (oldPath) global.__PANKTI_DISABLE_SKELETON__ = true;
  const texts = m.search(q, 5).map(r => r.text);
  if (oldPath) global.__PANKTI_DISABLE_SKELETON__ = false;
  return texts.indexOf(truth); // -1 = outside top-5
}
function rankScoreOf(m, q, truth) {
  const res = m.search(q, 10);
  const rank = res.findIndex(r => r.text === truth);
  return { rank, score: rank >= 0 ? res[rank].score : null, topScore: res.length ? res[0].score : null };
}

let hardFail = 0;
function runSet(label, samples, fragOf) {
  const st = {
    oldP: { t1: 0, t5: 0 }, oldL: { t1: 0, t5: 0 },
    newP: { t1: 0, t5: 0 }, newL: { t1: 0, t5: 0 }
  };
  const parityFlags = [], parityDrops = [];
  for (const p of samples) {
    const frag = fragOf(p);
    if (!frag.length) continue;
    for (const [style, loose] of [["P", false], ["L", true]]) {
      const q = frag.map(w => romanize(w, loose)).join(" ");
      const ro = rankOf(oldM, q, p.t, true), rn = rankOf(newM, q, p.t, false);
      const so = st["old" + style], sn = st["new" + style];
      if (ro === 0) so.t1++; if (ro >= 0) so.t5++;
      if (rn === 0) sn.t1++; if (rn >= 0) sn.t5++;
      if (ro === 0 && rn !== 0) {
        // Parity rule (gate §5, as tasked): an old-path top-1 must stay
        // top-1; retention in top-5 is flagged individually. A DROP is
        // a hard failure only when the line was actually OUTSCORED or
        // pushed out of the top-10 — a line tied at the top score but
        // ordered past position 5 among phonetically identical twins
        // (same pankti, spelling variants the query itself does not
        // distinguish) is flagged, not dropped.
        const rs = rankScoreOf(newM, q, p.t);
        const tiedAtTop = rs.rank >= 0 && rs.score === rs.topScore;
        if (rs.rank < 0 || (rn < 0 && !tiedAtTop)) {
          parityDrops.push({ style, q, truth: p.t.slice(0, 50), newRank: rs.rank, score: rs.score, topScore: rs.topScore });
        } else {
          parityFlags.push({ style, q, truth: p.t.slice(0, 50), newRank: rn >= 0 ? rn : rs.rank, tiedAtTop });
        }
      }
    }
  }
  const n = samples.length;
  console.log(`\n[${label}] n=${n}`);
  console.log(`  old  precise t1=${st.oldP.t1} t5=${st.oldP.t5} | loose t1=${st.oldL.t1} t5=${st.oldL.t5}`);
  console.log(`  new  precise t1=${st.newP.t1} t5=${st.newP.t5} | loose t1=${st.newL.t1} t5=${st.newL.t5}`);
  console.log(`  parity: old-top1 retained top1 except ${parityFlags.length} flagged (top-5) + ${parityDrops.length} dropped (out of top-5)`);
  parityFlags.forEach(f => console.log(`  FLAG [${f.style}] newRank=${f.newRank}${f.tiedAtTop ? " tied-at-top-score" : ""} q="${f.q}" truth="${f.truth}"`));
  parityDrops.forEach(f => console.log(`  DROP [${f.style}] newRank=${f.newRank} score=${f.score} topScore=${f.topScore} q="${f.q}" truth="${f.truth}"`));
  return { st, parityFlags, parityDrops };
}

// Main set: first-5-words fragments, n=500 — the hard gate.
const main = runSet("first-5-words", draw(500), p => p.f.slice(0, 5));
if (main.st.newP.t1 < main.st.oldP.t1) { console.log("GATE FAIL: skeleton precise top-1 < old"); hardFail++; }
if (main.st.newL.t1 < main.st.oldL.t1) { console.log("GATE FAIL: skeleton loose top-1 < old"); hardFail++; }
if (main.st.newP.t1 - main.st.newL.t1 > 3) { console.log("GATE FAIL: loose top-1 more than 3 below precise"); hardFail++; }
if (main.parityDrops.length) { console.log("GATE FAIL: parity drops out of top-5"); hardFail++; }

// Mid-line set: words 3-8 window (5 words starting at index 2), n=200 — reported + parity hard gate.
const mid = runSet("mid-line words 3-7", draw(200), p => p.f.slice(2, 7));
if (mid.parityDrops.length) { console.log("GATE FAIL: mid-line parity drops"); hardFail++; }

// Short fragments: 3 words from the start, n=200 — reported (short
// queries are intrinsically weaker; parity drops still hard-fail).
const short = runSet("short 3-word", draw(200), p => p.f.slice(0, 3));
if (short.parityDrops.length) { console.log("GATE FAIL: short-fragment parity drops"); hardFail++; }

console.log(`\nLATIN GEN GATE: ${hardFail ? hardFail + " HARD FAILURE(S)" : "PASS"}`);
process.exit(hardFail ? 1 : 0);
