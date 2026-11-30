/* Metadata enrichment test (2026-11-30).
 * Asserts the per-line metadata built by build_index.py's enrichment:
 *  - a Japji SGGS line (Ang 1) carries bn containing "japji"
 *  - a Chaupai line carries src "D" and a dp in the Benti Chaupai
 *    Dasam range 1385-1388 (when aligned)
 *  - the Anand∩Rehraas line ਅਨੰਦੁ ਭਇਆ ਮੇਰੀ ਮਾਏ (Ang 917) carries BOTH
 *    anand and rehraas — on the SGGS row and cross-wise on Bani rows
 *  - Asa Di Vaar rows exist, and an Asa SGGS pankti carries "asa"
 *  - Jaap rows are all Dasam with dp in 1-10; Tav dp in 11-13 and the
 *    winning variant is Sraavag
 *  - matcher results carry bn/src/dp through to the app layer
 * Run: node src/test_meta.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { Matcher } = require("./matcher.js");

const matcher = Matcher.loadFromDir(path.join(__dirname, "..", "data"));
const panktis = matcher.panktis;
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "manifest.json"), "utf8"));
let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " :: " + detail : ""}`);
}
const sggs = panktis.filter(p => p && !p.b);
const baniRows = panktis.filter(p => p && p.b);
const byBani = id => baniRows.filter(p => p.b === id);

// ---- Japji SGGS line carries bn: [japji] --------------------------------
const ang1 = sggs.filter(p => p.a === 1 && p.bn && p.bn.includes("japji"));
check("Ang 1 SGGS lines carry bn containing japji", ang1.length >= 20,
  `got ${ang1.length}`);
const mool = sggs.find(p => p.a === 1 && p.l === 0);
check("id 0 (Mool Mantar, Ang 1 l 0) bn == [japji]",
  !!mool && JSON.stringify(mool.bn) === '["japji"]', mool && JSON.stringify(mool.bn));

// ---- Chaupai: Dasam source + page ---------------------------------------
const chaupai = byBani("chaupai");
check("all Chaupai rows carry src D", chaupai.every(p => p.src === "D"),
  `${chaupai.filter(p => p.src === "D").length}/${chaupai.length}`);
const hamri = chaupai.find(p => p.t.includes("ਹਮਰੀ ਕਰੋ"));
check("ਹਮਰੀ ਕਰੋ ਹਾਥ ਦੈ ਰੱਛਾ has dp in 1385-1388",
  !!hamri && hamri.dp >= 1385 && hamri.dp <= 1388, hamri && `dp=${hamri.dp}`);
check("ਹਮਰੀ ਕਰੋ carries bn [rehraas] (it stands inside Rehraas)",
  !!hamri && Array.isArray(hamri.bn) && hamri.bn.includes("rehraas"),
  hamri && JSON.stringify(hamri.bn));
const chaupaiDp = chaupai.filter(p => p.dp != null);
check("Chaupai dp coverage >= 100 and all within 1385-1388",
  chaupaiDp.length >= 100 && chaupaiDp.every(p => p.dp >= 1385 && p.dp <= 1388),
  `got ${chaupaiDp.length}`);

// ---- Anand ∩ Rehraas: ਅਨੰਦੁ ਭਇਆ ਮੇਰੀ ਮਾਏ, Ang 917 -------------------------
const anandLine = sggs.find(p => p.a === 917 && p.t.includes("ਅਨੰਦੁ ਭਇਆ ਮੇਰੀ ਮਾਏ"));
check("Ang 917 ਅਨੰਦੁ ਭਇਆ line exists", !!anandLine, anandLine && anandLine.t);
check("its bn contains BOTH anand and rehraas",
  !!anandLine && anandLine.bn.includes("anand") && anandLine.bn.includes("rehraas"),
  anandLine && JSON.stringify(anandLine.bn));
const anandRow = byBani("anand").find(p => p.t.includes("ਅਨੰਦੁ ਭਇਆ ਮੇਰੀ ਮਾਏ"));
check("Anand Bani row for the same line: a=917 and bn contains rehraas",
  !!anandRow && anandRow.a === 917 && anandRow.bn && anandRow.bn.includes("rehraas"),
  anandRow && `a=${anandRow.a} bn=${JSON.stringify(anandRow.bn)}`);
const rehRow = byBani("rehraas").find(p => p.t.includes("ਅਨੰਦੁ ਭਇਆ ਮੇਰੀ ਮਾਏ"));
check("Rehraas Bani row for the same line: a=917 and bn contains anand",
  !!rehRow && rehRow.a === 917 && rehRow.bn && rehRow.bn.includes("anand"),
  rehRow && `a=${rehRow.a} bn=${JSON.stringify(rehRow.bn)}`);

// ---- Asa Di Vaar ----------------------------------------------------------
const asa = byBani("asa");
check("Asa Di Vaar rows exist (734)", asa.length === 734, `got ${asa.length}`);
check("first Asa row id = 64364 (appended last, no ids moved)",
  asa.length && Math.min(...asa.map(p => p.id)) === 64364,
  asa.length && `min=${Math.min(...asa.map(p => p.id))}`);
const asaSggs = sggs.filter(p => p.bn && p.bn.includes("asa"));
check("SGGS panktis carrying asa >= 700", asaSggs.length >= 700, `got ${asaSggs.length}`);
check("Asa rows all carry an Ang (a)", asa.every(p => p.a != null),
  `${asa.filter(p => p.a != null).length}/${asa.length}`);

// ---- Jaap / Tav Dasam pages ----------------------------------------------
const jaap = byBani("jaap");
check("all Jaap rows src D with dp in 1-10",
  jaap.every(p => p.src === "D" && p.dp >= 1 && p.dp <= 10),
  `dp range ${Math.min(...jaap.map(p => p.dp))}-${Math.max(...jaap.map(p => p.dp))}`);
const tav = byBani("tav");
check("all Tav rows src D with dp in 11-13 (Sraavag variant)",
  tav.every(p => p.src === "D" && p.dp >= 11 && p.dp <= 13),
  `dp range ${Math.min(...tav.map(p => p.dp))}-${Math.max(...tav.map(p => p.dp))}`);
check("manifest meta records Tav winner = sraavag",
  manifest.meta && manifest.meta.tav_variant && manifest.meta.tav_variant.winner === "sraavag",
  manifest.meta && JSON.stringify(manifest.meta.tav_variant));

// ---- Rehraas mixed source --------------------------------------------------
const rehraas = byBani("rehraas");
const rehDasam = rehraas.filter(p => p.src === "D");
check("Rehraas Dasam-block rows (src D) = 207", rehDasam.length === 207,
  `got ${rehDasam.length}`);
check("Rehraas SGGS-part rows have no src D", rehraas.length - rehDasam.length === 229,
  `got ${rehraas.length - rehDasam.length}`);

// ---- manifest meta totals ---------------------------------------------------
check("manifest meta: sggs_rows_with_bn in 3500-3700",
  manifest.meta.sggs_rows_with_bn >= 3500 && manifest.meta.sggs_rows_with_bn <= 3700,
  `got ${manifest.meta.sggs_rows_with_bn}`);
check("manifest meta: rows_src_dasam = 823", manifest.meta.rows_src_dasam === 823,
  `got ${manifest.meta.rows_src_dasam}`);

// ---- matcher results carry the metadata ------------------------------------
const res = matcher.search("ਅਨੰਦੁ ਭਇਆ ਮੇਰੀ ਮਾਏ ਸਤਿਗੁਰੂ ਮੈ ਪਾਇਆ", 10);
const hit = res.find(r => r.text.includes("ਅਨੰਦੁ ਭਇਆ"));
check("search hit for the Anand line carries bn/src/dp fields",
  !!hit && "bn" in hit && "src" in hit && "dp" in hit,
  hit && `bn=${JSON.stringify(hit.bn)} src=${hit.src} dp=${hit.dp}`);
const resD = matcher.search("ਹਮਰੀ ਕਰੋ ਹਾਥ ਦੈ ਰੱਛਾ ਪੂਰਨ ਹੋਇ ਚਿਤ ਕੀ ਇੱਛਾ", 10);
const hitD = resD.find(r => r.bani === "chaupai");
check("search hit for a Chaupai line: src D and dp 1386",
  !!hitD && hitD.src === "D" && hitD.dp === 1386,
  hitD && `src=${hitD.src} dp=${hitD.dp} bn=${JSON.stringify(hitD.bn)}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
