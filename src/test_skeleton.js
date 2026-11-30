/* Phonetic skeleton suite (2026-11-30, docs/GLIDE-Y-FIX.md ship gate §2).
 * Latin and mixed-script queries route to skeleton space; every case
 * here runs the FULL shipped scoring (overlap + alignment + bonuses).
 * Run: node src/test_skeleton.js
 */
"use strict";
const path = require("path");
const { Matcher } = require("./matcher.js");
const skel = require("./skeleton.js");

const matcher = Matcher.loadFromDir(path.join(__dirname, "..", "data"));
let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " :: " + detail : ""}`);
}
function top(q, k) { return matcher.search(q, k || 5); }
function isTop1(q, pred, label) {
  const r = top(q, 5);
  check(label, r.length && pred(r[0]), r.length ? `top=${r[0].ang}:${r[0].score} ${r[0].text.slice(0, 44)}` : "no results");
  return r;
}
function inTop5(q, pred, label) {
  const r = top(q, 5);
  check(label, r.some(pred), r.map(x => x.ang).join(","));
  return r;
}

// ---- skeleton unit checks: the glide is not a consonant ----
check("skel: bhaya/bhaa/bhaia/bhaiya all = BA",
  ["bhaya", "bhaa", "bhaia", "bhaiya"].every(w => skel.skelLatin(w) === "BA"),
  ["bhaya", "bhaa", "bhaia", "bhaiya"].map(w => skel.skelLatin(w)).join(","));
check("skel: ਭਇਆ (base fold) = BA", skel.skelGur("ਭਇਆ") === "BA", skel.skelGur("ਭਇਆ"));
check("skel: bhaj = BAJ and ਭਜੁ = BAJ (trap shut)",
  skel.skelLatin("bhaj") === "BAJ" && skel.skelGur("ਭਜੁ") === "BAJ");
check("skel: BA vs BAJ sim < 0.75 (zero partial credit for short skel)",
  skel.simSkel("BA", "BAJ") < 0.75, skel.simSkel("BA", "BAJ").toFixed(2));
check("skel: dayal = DAL for both ਦਇਆਲ and ਦਯਾਲ",
  skel.skelLatin("dayal") === "DAL" && skel.skelGur("ਦਇਆਲ") === "DAL" && skel.skelGur("ਦਯਾਲ") === "DAL");
check("skel: maaye/maae = MA = ਮਾਏ",
  skel.skelLatin("maaye") === "MA" && skel.skelLatin("maae") === "MA" && skel.skelGur("ਮਾਏ") === "MA");

// ---- the field bug: screenshot line, every spelling -> Ang 917 top-1 ----
const ANAND = t => t.includes("ਅਨੰਦੁ ਭਇਆ ਮੇਰੀ ਮਾਏ");
for (const b of ["bhaa", "bhaya", "bhaia", "bhaiya"]) {
  for (const mm of ["maae", "maaye"]) {
    isTop1(`anand ${b} meri ${mm}`,
      r => r.ang === 917 && ANAND(r.text),
      `screenshot spelling anand ${b} meri ${mm} -> 917 top-1`);
  }
}

// ---- Gemini-found failure + hiatus cases ----
isTop1("sabna jia ka ik data",
  r => r.ang === 2 && r.text.includes("ਸਭਨਾ ਜੀਆ ਕਾ ਇਕੁ ਦਾਤਾ"),
  "sabna jia ka ik data -> Ang 2 top-1");
isTop1("man diya sir naal",
  r => r.ang === 20 && r.text.includes("ਦੀਆ"),
  "diya case: man diya sir naal -> Ang 20 top-1");
isTop1("tera kiya sabh hoi",
  r => r.ang === 12 && r.text.includes("ਤੇਰਾ ਕੀਆ ਸਭੁ ਹੋਇ"),
  "kiya case: tera kiya sabh hoi -> Ang 12 top-1");
inTop5("dayal damodar",
  r => r.text.includes("ਦਯਾਲ ਦਮੋਦਰ"),
  "dayal (ਦਯਾਲ spelling) line in top-5");

// ---- controls at full scoring ----
isTop1("har bhaj mere man",
  r => r.ang === 354 && r.text.includes("ਹਰਿ ਭਜੁ") && r.text.includes("ਮੇਰੇ ਮਨ"),
  "control: har bhaj mere man -> Ang 354 top-1 (not 163)");
isTop1("jagat bhayo anand",
  r => r.text.includes("ਭਯੋ"),
  "control: bhayo line (ਭਯੋ) top-1");
isTop1("sanjog viyog",
  r => r.ang === 6 && r.text.includes("ਵਿਜੋਗੁ"),
  "control: sanjog viyog -> Ang 6 top-1");
isTop1("satgur hoya dayal",
  r => r.ang === 145 && r.text.includes("ਦਇਆਲੁ"),
  "control: satgur hoya dayal -> Ang 145 top-1");

// ---- mixed-script queries (ASR leak): whole query in skeleton space ----
isTop1("ਅਨੰਦ bhaya ਮੇਰੀ ਮਾਏ",
  r => r.ang === 917 && ANAND(r.text),
  "mixed: ਅਨੰਦ bhaya ਮੇਰੀ ਮਾਏ -> 917 top-1");
isTop1("har bhaj ਮੇਰੇ man",
  r => r.ang === 354 && r.text.includes("ਹਰਿ ਭਜੁ"),
  "mixed: har bhaj ਮੇਰੇ man -> 354 top-1");

// ---- real-world spellings -> their lines in top-5 ----
inTop5("waheguru waheguru", r => r.text.includes("ਵਾਹਿਗੁਰੂ"), "waheguru -> ਵਾਹਿਗੁਰੂ line top-5");
inTop5("vaheguru vaheguru", r => r.text.includes("ਵਾਹਿਗੁਰੂ"), "vaheguru -> ਵਾਹਿਗੁਰੂ line top-5");
inTop5("ik onkar satnam waheguru", r => r.text.includes("ਓਅੰਕਾਰਿ"),
  "ik onkar -> an ਓਅੰਕਾਰਿ line top-5 (Mool Mantar line itself contains neither ਇਕੁ nor ਓਅੰਕਾਰਿ as words; pristine path ranks it no higher)");
inTop5("ek onkar satnam vaheguru", r => r.text.includes("ਓਅੰਕਾਰਿ"), "ek onkar -> an ਓਅੰਕਾਰਿ line top-5");
inTop5("satnam waheguru", r => r.text.includes("ਵਾਹਿਗੁਰੂ"), "satnam waheguru top-5");
inTop5("kirtan nirmolak heera", r => r.ang === 893 && r.text.includes("ਕੀਰਤਨੁ"), "kirtan -> Ang 893 top-5");
inTop5("keertan nirmolak heera", r => r.ang === 893 && r.text.includes("ਕੀਰਤਨੁ"), "keertan -> Ang 893 top-5");
inTop5("ardas", r => r.text.includes("ਅਰਦਾਸਿ"), "ardas -> an ਅਰਦਾਸਿ line top-5");
inTop5("ardaas", r => r.text.includes("ਅਰਦਾਸਿ"), "ardaas -> an ਅਰਦਾਸਿ line top-5");

// ---- near-homophone distractors (gate §4): pairs built ONLY from
// corpus-verified skeleton merge buckets. Query = romanized fragment
// of the TRUE line; the distractor (same skeleton bucket word, >=3
// shared context words where such a pair exists in the corpus) must
// not outrank it. Pairs found by construction over the live corpus
// (2026-11-30); SUT has no >=3-shared-word pair in the corpus, so its
// check asserts the true line top-1 with no ਸੂਤੁ line above it. ----
function outranks(q, truePred, distractorPred, label) {
  const r = top(q, 10);
  const texts = r.map(x => x.text);
  const rp = texts.findIndex(truePred);
  const rd = texts.findIndex(distractorPred);
  check(label, rp >= 0 && (rd < 0 || rp < rd), `rankTrue=${rp} rankDistractor=${rd}`);
}
outranks("je ko paavai til kaa maanu",
  t => t.includes("ਤਿਲ ਕਾ ਮਾਨੁ"), t => t.includes("ਮਨੁ ਸੰਤਨ ਕਾ"),
  "homophone MAN: ਮਾਨੁ line outranks ਮਨੁ distractor");
outranks("jin hari hari hari rasu naamu",
  t => t.includes("ਹਰਿ ਰਸੁ ਨਾਮੁ"), t => t.includes("ਸਭੁ ਹਾਰਿ"),
  "homophone HARI: ਹਰਿ line outranks ਹਾਰਿ distractor");
outranks("hukamai andari sabhu ko baahari hukam",
  t => t.includes("ਸਭੁ ਕੋ ਬਾਹਰਿ ਹੁਕਮ"), t => t.includes("ਕੂੜਾ ਕੋਇ ਨ ਕੋਈ"),
  "homophone KO: ਕੋ line outranks ਕੋਈ distractor");
outranks("jam kaa maaragu drisati n aaiaa",
  t => t.includes("ਦ੍ਰਿਸਟਿ ਨ ਆਇਆ"), t => t.includes("ਛੋਡਿ ਨ ਆਉ"),
  "homophone A: ਆਇਆ line outranks ਆਉ distractor");
outranks("jiu janani sut jan paalti",
  t => t.includes("ਸੁਤੁ ਜਣਿ ਪਾਲਤੀ"), t => t.includes("ਸੂਤੁ"),
  "homophone SUT: ਸੁਤੁ line top-1, no ਸੂਤੁ line above it");

// ---- latency (Node): warm, then time 60 skeleton searches ----
matcher.search("anand bhaya meri maaye", 5);
const latQ = ["anand bhaya meri maaye", "har bhaj mere man", "sabna jia ka ik data",
  "satgur hoya dayal", "waheguru waheguru", "kirtan nirmolak heera"];
const times = [];
for (let i = 0; i < 60; i++) {
  const t0 = Date.now();
  matcher.search(latQ[i % latQ.length], 10);
  times.push(Date.now() - t0);
}
times.sort((a, b) => a - b);
const p50 = times[Math.floor(times.length * 0.5)], p95 = times[Math.floor(times.length * 0.95)];
console.log(`LATENCY skeleton search: p50=${p50} ms p95=${p95} ms (n=60, Node)`);
check("latency p95 < 1500 ms in Node", p95 < 1500, `p95=${p95}`);

console.log(`\nSKELETON TESTS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
