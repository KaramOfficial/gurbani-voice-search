/* Bani corpus test (Amendment 2026-11-30, docs/DESIGN.md A8).
 * For EACH of the 9 Banis: >=2 queries taken from that Bani's own lines
 * (one clean, one garbled/fragment) must return that Bani inside the
 * top-1 GROUP (grouping keyed on exact text collects locations — a
 * Bani line that also stands in SGGS shares its group with the Ang
 * location, so the assertion is on the group's locations, not on which
 * twin scored best). Jaap Sahib gets >=4 extra queries on Dasam-only
 * lines (text absent from SGGS) with Jaap as the top-1 LOCATION.
 * Plus: one Anand/SGGS overlap case must surface BOTH locations after
 * grouping — exercised through the groupResults() code as shipped in
 * BOTH apps (standalone app.js and the Reader's inline copy, extracted
 * from source so the test runs the real code).
 * Run: node src/test_banis.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { Matcher } = require("./matcher.js");

const matcher = Matcher.loadFromDir(path.join(__dirname, "..", "data"));
const panktis = matcher.panktis;
let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " :: " + detail : ""}`);
}

// ---- corpus shape -------------------------------------------------------
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "manifest.json"), "utf8"));
const baniRows = panktis.filter(p => p && p.b);
check("corpus total = 65,098", panktis.length === 65098, `got ${panktis.length}`);
check("bani rows = 4,488", baniRows.length === 4488, `got ${baniRows.length}`);
check("first bani id = 60610 (SGGS ids unmoved)",
  baniRows.length && Math.min(...baniRows.map(r => r.id)) === 60610 &&
  panktis[60609] && panktis[60609].a != null && panktis[0] && panktis[0].a === 1);
check("manifest.total = sum of shard panktis",
  manifest.total === manifest.shards.reduce((s, x) => s + x.panktis, 0),
  `total=${manifest.total}`);
check("manifest lists 9 banis", Array.isArray(manifest.banis) && manifest.banis.length === 9);

// ---- grouping, as shipped in both apps ----------------------------------
function extractGrouper(file, endMarker) {
  const src = fs.readFileSync(file, "utf8");
  const start = src.indexOf("function groupResults");
  const end = src.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error("groupResults not found in " + file);
  return new Function("panktis", src.slice(start, end) + "\nreturn groupResults;")(panktis);
}
const groupStandalone = extractGrouper(path.join(__dirname, "..", "app.js"), "var PAGE");
const groupReader = extractGrouper(
  path.join(__dirname, "..", "..", "gurbani-reader-repo", "index.html"), "function cleanText");

// ---- per-Bani queries ----------------------------------------------------
function garble(word) {
  if (word.length < 3) return word;
  const chars = Array.from(word);
  const i = 1 + Math.floor(chars.length / 2);
  chars[i] = chars[i] === "ਾ" ? "ਿ" : "ਾ";
  return chars.join("");
}
function garbledQuery(p) {
  const f = p.f.slice();
  const g = f.filter((_, i) => i !== Math.floor(f.length / 3));
  g[Math.floor(g.length / 2)] = garble(g[Math.floor(g.length / 2)]);
  return g.join(" ");
}
const BANIS = ["japji", "jaap", "tav", "chaupai", "anand", "rehraas", "sohila", "sukhmani", "asa"];
for (const id of BANIS) {
  const rows = panktis.filter(p => p && p.b === id && p.f.length >= 6);
  const pickClean = rows[Math.floor(rows.length * 0.25)];
  const pickGarb = rows[Math.floor(rows.length * 0.7)];
  for (const [kind, row, q] of [["clean", pickClean, pickClean.t],
                                ["garbled", pickGarb, garbledQuery(pickGarb)]]) {
    const groups = groupStandalone(matcher.search(q, 30));
    const top = groups[0];
    const ok = !!top && top.banis.some(x => x.id === id);
    check(`${id} ${kind} (line ${row.l}) -> top-1 group contains ${id}`, ok,
      top ? `best bani=${top.best.bani} ang=${top.best.ang} banis=${top.banis.map(x => x.id).join(",")}` : "no results");
  }
}

// ---- Jaap Sahib: Dasam-only lines, Jaap as top-1 location ----------------
// SGGS rows are identified by the ABSENCE of a bani id — since the
// 2026-11-30 metadata enrichment, Bani rows may also carry an Ang (a).
const sggsTexts = new Set(panktis.filter(p => p && !p.b).map(p => p.t));
const jaapOnly = panktis.filter(p => p && p.b === "jaap" && p.f.length >= 6 && !sggsTexts.has(p.t));
check("jaap has >=4 Dasam-only eligible lines", jaapOnly.length >= 4, `got ${jaapOnly.length}`);
for (let i = 0; i < 4; i++) {
  const row = jaapOnly[Math.floor(i * jaapOnly.length / 4)];
  const res = matcher.search(row.t, 5);
  check(`jaap Dasam-only query ${i + 1} (line ${row.l}) -> top-1 is jaap`,
    res.length && res[0].bani === "jaap",
    res.length ? `top bani=${res[0].bani} ang=${res[0].ang} score=${res[0].score}` : "no results");
}

// ---- overlap: a line in both Anand Sahib and SGGS -------------------------
const byText = {};
panktis.forEach(r => { if (r) (byText[r.t] = byText[r.t] || []).push(r); });
const ovEntry = Object.entries(byText).find(([, rs]) => {
  const a = rs.filter(r => r.b === "anand"), s = rs.filter(r => r.a != null);
  return a.length === 1 && s.length >= 1 && s.length <= 3 && a[0].f.length >= 6;
});
check("anand/SGGS overlap line exists", !!ovEntry, ovEntry && ovEntry[0]);
if (ovEntry) {
  const raw = matcher.search(ovEntry[0], 30);
  for (const [name, grouper] of [["standalone", groupStandalone], ["reader", groupReader]]) {
    const g = grouper(raw).find(x => (panktis[x.best.id] || {}).t === ovEntry[0]);
    check(`overlap surfaces BOTH locations (${name} grouping)`,
      !!g && g.angs.length >= 1 && g.banis.some(x => x.id === "anand"),
      g ? `angs=${g.angs.join(",")} banis=${g.banis.map(x => x.id).join(",")}` : "group missing");
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
