/* Gurbani Voice Search — phonetic skeleton fold for Latin-script queries.
 * (Design: docs/GLIDE-Y-FIX.md, v2, 2026-11-30; Gemini-reviewed.)
 *
 * Principle: English spellings of the same Punjabi sound are many; the
 * sound is one. A Latin query is therefore NEVER converted into a
 * guessed Gurmukhi spelling (the old transliterator turned "bhaya"
 * into ਭਯ, whose recite fold ਯ→ਜ manufactured ਭਜ — the exact folded
 * form of a different word, ਭਜੁ). Instead both sides meet in a
 * PHONETIC SKELETON: consonants are the spine, vowels are weather.
 * One shared canonicalisation, applied symmetrically:
 *   - aspirates merged (bh=b, kh=k, gh=g, ph=p, th=t, dh=d, ch/jh),
 *     retroflex/dental merged, v/w one class, z→j, f→p;
 *   - vowel length erased (aa=a, ee=i, oo=u); Latin "ai"/"au" are
 *     digraphs only when NOT followed by a vowel, else a hiatus a+i;
 *   - intervocalic glide (Latin y / Gurmukhi ਯ between vowels) dropped
 *     — it is a hiatus marker, NOT a consonant. J is never touched,
 *     so bhaj (BAJ) can never collide with bhaya (BA);
 *   - intervocalic H dropped (added at the ship gate, 2026-11-30):
 *     Punjabi /ɦ/ between vowels is weak, often elided in speech and
 *     routinely unwritten in Latin spelling (mila for ਮਿਲਹਿ,
 *     sawaaryai for ਸਵਾਰਹਿ — the resilience suite's field cases).
 *     Word-initial and post-consonantal H stays (har, hukmi, hoya);
 *   - a run of vowels collapses to its first nucleus;
 *   - doubled consonants KEPT (A/B decision, gate 2026-11-30 — see
 *     docs/GLIDE-Y-FIX.md: generated test n=200 and all named cases
 *     were identical under both settings, and keeping preserves the
 *     real spoken distinction mann (ਮੰਨੁ, MANN) vs maan (ਮਾਨੁ, MAN);
 *     the cost is only that addak spellings like "satt" drop from
 *     exact to 0.75 partial credit against addak-folded ਸਤ, and
 *     standalone addak words are rare in this corpus);
 *   - a trailing U is dropped (the ਿ/ੁ-class ending).
 *
 * The Gurmukhi side is built from the BASE fold (foldWord output) —
 * NEVER from reciteFold: reciteFold's ਯ→ਜ and ਵ→ਬ destroy exactly the
 * distinctions the skeleton keeps (glide vs consonant J, V vs B).
 *
 * Skeleton similarity (simSkel): consonant substitution/insertion/
 * deletion costs 1.0, vowel substitution 0.55, vowel insertion/deletion
 * 0.3. Canon has already erased vowel LENGTH and hiatus spelling, so a
 * remaining vowel substitution is a quality change (E vs A is a real
 * sound difference) and must cost accordingly — at 0.4 the skeleton
 * leaked partial credit between words like MEN (ਮੈ) and MANI (ਮਨਿ),
 * which the ship gate's resilience cases exposed. Vowel indels stay
 * cheap: unstressed vowels come and go in both spellings. One scoped
 * exception: between EQUAL-LENGTH skeletons a vowel substitution
 * costs 0.45 (same word shape, quality only) — see simSkel.
 *
 * SOURCE OF TRUTH / VENDORED COPIES: this file is the single source.
 * The Gurbani Reader ships a vendored copy (search-skeleton.js in
 * KaramOfficial/gurbani-reader). NEVER edit the vendored copy
 * directly — edit here, run the full test suites, then copy this file
 * over it and verify the md5 hashes match. Same rule as matcher.js.
 *
 * Works in browser (window.PanktiSkeleton) and Node (module.exports).
 */
(function (global) {
  "use strict";

  // ---------- Gurmukhi (base-folded) -> tokens ----------
  var CONS = {
    "\u0a15": "K", "\u0a16": "K", "\u0a17": "G", "\u0a18": "G", "\u0a19": "N",
    "\u0a1a": "C", "\u0a1b": "C", "\u0a1c": "J", "\u0a1d": "J", "\u0a1e": "N",
    "\u0a1f": "T", "\u0a20": "T", "\u0a21": "D", "\u0a22": "D", "\u0a23": "N",
    "\u0a24": "T", "\u0a25": "T", "\u0a26": "D", "\u0a27": "D", "\u0a28": "N",
    "\u0a2a": "P", "\u0a2b": "P", "\u0a2c": "B", "\u0a2d": "B", "\u0a2e": "M",
    "\u0a2f": "Y", "\u0a30": "R", "\u0a32": "L", "\u0a35": "V", "\u0a38": "S",
    "\u0a39": "H", "\u0a5c": "R"
  };
  var VOW_IND = {
    "\u0a05": "A", "\u0a06": "A", "\u0a07": "I", "\u0a08": "I", "\u0a09": "U",
    "\u0a0a": "U", "\u0a0f": "E", "\u0a10": "E", "\u0a13": "O", "\u0a14": "O"
  };
  var MATRA = {
    "\u0a3e": "A", "\u0a3f": "I", "\u0a40": "I", "\u0a41": "U", "\u0a42": "U",
    "\u0a47": "E", "\u0a48": "E", "\u0a4b": "O", "\u0a4c": "O"
  };
  var HALANT = "\u0a4d";

  function gurToTokens(w) {
    var toks = [], s = String(w || "");
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (CONS[ch]) {
        toks.push(CONS[ch]);
        var nx = s[i + 1];
        if (nx && MATRA[nx]) { toks.push(MATRA[nx]); i++; }
        else if (nx === HALANT) { i++; }        // halant: no inherent vowel
        else if (i + 1 >= s.length) { /* word-final consonant: inherent a silent */ }
        else { toks.push("A"); }                // inherent a before next letter
      } else if (VOW_IND[ch]) {
        toks.push(VOW_IND[ch]);
      } else if (ch === "\u0a02" || ch === "\u0a70") {
        toks.push("N");                          // bindi / tippi nasal
      }
      // addak is already dropped by foldWord; anything else ignored
    }
    return toks;
  }

  // ---------- Latin -> tokens ----------
  var CONS2 = { kh: "K", gh: "G", ch: "C", jh: "J", th: "T", dh: "D", ph: "P", bh: "B", sh: "S" };
  var CONS1 = {
    k: "K", g: "G", j: "J", t: "T", d: "D", n: "N", p: "P", b: "B", m: "M",
    y: "Y", r: "R", l: "L", v: "V", w: "V", s: "S", h: "H", f: "P", z: "J",
    q: "K", c: "C", x: "K"
  };
  var VOW2 = { aa: "A", ee: "I", oo: "U", ai: "E", au: "O" };
  var VOW1 = { a: "A", i: "I", u: "U", e: "E", o: "O" };

  function latToTokens(word) {
    var w = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
    var toks = [], i = 0;
    while (i < w.length) {
      var two = w.substr(i, 2);
      if (w.substr(i, 3) === "chh") { toks.push("C"); i += 3; continue; }
      if (CONS2[two]) { toks.push(CONS2[two]); i += 2; continue; }
      if (VOW2[two] && two !== "ai" && two !== "au") { toks.push(VOW2[two]); i += 2; continue; }
      if (two === "ai" || two === "au") {
        // digraph (ਐ/ਔ) only when NOT followed by a vowel or y+vowel;
        // before a vowel it is a hiatus: A + I / A + U (bhaia, bhaiya)
        var after = w[i + 2], after2 = w[i + 3];
        var hiatus = (after && "aeiou".indexOf(after) >= 0) ||
          (after === "y" && after2 && "aeiou".indexOf(after2) >= 0);
        if (!hiatus) { toks.push(VOW2[two]); i += 2; continue; }
        toks.push("A"); i++; continue; // emit A; the i/u tokenizes next round
      }
      if (CONS1[w[i]]) { toks.push(CONS1[w[i]]); i++; continue; }
      if (VOW1[w[i]]) { toks.push(VOW1[w[i]]); i++; continue; }
      i++;
    }
    return toks;
  }

  // ---------- shared canonicalisation ----------
  // Test hook for the doubled-consonant A/B (docs/GLIDE-Y-FIX.md open
  // item 4): production uses the module default; the A/B gate flips
  // this and rebuilds. Not used by the apps.
  var COLLAPSE_DOUBLES = false; // A/B winner: KEEP (see header)

  function isVowelTok(x) { return x && "AEIOU".indexOf(x) >= 0; }

  function canon(toks) {
    // intervocalic glide absorption: Y between two vowels is a hiatus
    // marker, not a consonant — drop it. Y elsewhere (initial, after a
    // consonant) is a real consonant and stays.
    var t = toks.filter(function (x, idx) {
      if (x !== "Y") return true;
      return !(isVowelTok(toks[idx - 1]) && isVowelTok(toks[idx + 1]));
    });
    // intervocalic H elision (see header): /ɦ/ between vowels is
    // weather, not spine — on BOTH sides identically.
    t = t.filter(function (x, idx) {
      if (x !== "H") return true;
      return !(isVowelTok(t[idx - 1]) && isVowelTok(t[idx + 1]));
    });
    // vowel runs collapse to their FIRST nucleus (aa, aia, aya, ia are
    // all one spoken nucleus; spelling spends letters differently)
    var out = [];
    for (var i = 0; i < t.length; i++) {
      var x = t[i];
      if (isVowelTok(x) && out.length && isVowelTok(out[out.length - 1])) continue;
      out.push(x);
    }
    // doubled consonants: KEPT by default (A/B winner — gemination is
    // a real sound: ਮੰਨੁ MANN vs ਮਾਨੁ MAN). The collapse branch remains
    // only for the A/B test hook.
    var out2 = [];
    for (var j = 0; j < out.length; j++) {
      if (!COLLAPSE_DOUBLES || out2[out2.length - 1] !== out[j]) out2.push(out[j]);
    }
    // trailing U dropped (the ਿ/ੁ-class ending, near-silent in speech)
    if (out2.length >= 3 && out2[out2.length - 1] === "U") out2.pop();
    return out2.join("");
  }

  function skelLatin(word) { return canon(latToTokens(word)); }
  function skelGur(baseFoldedWord) { return canon(gurToTokens(baseFoldedWord)); }

  // ---------- skeleton similarity ----------
  // Consonants are the spine (full cost); vowels approximate (sub 0.55,
  // ins/del 0.3). Y counts as a vowel-class glide for cost purposes.
  // GATE AMENDMENT (2026-11-30): when both skeletons have EQUAL length
  // a vowel substitution costs 0.45 instead — same word shape, only
  // vowel quality differs. Without it, the commonest typed pattern in
  // Sikh usage, word-final "-ai" for ਆਈ (bhai, sai, lai, pai), scored
  // 0.72 against its own word (ਭਾਈ = BA) — below the length<=2
  // partial-credit clamp of 0.75, i.e. zero credit — while matching
  // the ਐ family exactly. 0.45 lifts those pairs to 0.775; unequal-
  // length pairs keep 0.55, so the MEN~MANI separation is untouched.
  var VCLASS = "AEIOUY";
  function isVClass(c) { return VCLASS.indexOf(c) >= 0; }
  function simSkel(a, b) {
    if (a === b) return 1;
    if (!a.length || !b.length) return 0;
    var la = a.length, lb = b.length;
    var vSub = la === lb ? 0.45 : 0.55;
    var prev = new Array(lb + 1), cur = new Array(lb + 1), j;
    for (j = 0; j <= lb; j++) prev[j] = j ? prev[j - 1] + (isVClass(b[j - 1]) ? 0.3 : 1) : 0;
    for (var i = 1; i <= la; i++) {
      cur[0] = prev[0] + (isVClass(a[i - 1]) ? 0.3 : 1);
      for (var k = 1; k <= lb; k++) {
        var sub = a[i - 1] === b[k - 1] ? 0 :
          (isVClass(a[i - 1]) && isVClass(b[k - 1]) ? vSub : 1);
        cur[k] = Math.min(
          prev[k] + (isVClass(a[i - 1]) ? 0.3 : 1),
          cur[k - 1] + (isVClass(b[k - 1]) ? 0.3 : 1),
          prev[k - 1] + sub);
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    return Math.max(0, 1 - prev[lb] / Math.max(la, lb));
  }

  var api = {
    skelLatin: skelLatin, skelGur: skelGur, simSkel: simSkel,
    latToTokens: latToTokens, gurToTokens: gurToTokens, canon: canon,
    _setCollapseDoubles: function (v) { COLLAPSE_DOUBLES = !!v; },
    _collapseDoubles: function () { return COLLAPSE_DOUBLES; }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.PanktiSkeleton = api;
})(typeof window !== "undefined" ? window : globalThis);
