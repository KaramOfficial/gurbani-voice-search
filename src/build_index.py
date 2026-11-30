#!/usr/bin/env python3
"""Build the searchable pankti index for Gurbani Voice Search.

Reads all CTC-aligned Ang JSONs from
  ~/workspace/gurbani-timestamper/app_data/ang*.json
(Gursevak / Read Gurbani vishraam text — used verbatim, never substituted)
PLUS all 9 Banis from the exact files the Gurbani Reader plays from:
  ~/workspace/gurbani-checker-repo/data/<folder>/<file>.json
(the BANIS mapping below is identical to the Reader's BANIS array;
Bani line order = the Reader's flattened normalize() order:
head_lines, then sections[].lines, then paudis[].lines — Anand Sahib
has head_lines + paudis only. See docs/DESIGN.md, Amendment 2026-11-30.)
and emits into ../data/:
  vocab.json          {recite_word: [idf, [pankti_id, ...]], ...}
  shard-0001-0100.json [{"id":..,"a":ang,"l":line_idx,"t":text,
                         "f":[base-folded words],"r":[recite-folded words],
                         "s":start,"e":end}, ...]  (per 100 Angs)
  shard-banis.json    [{"id":..,"a":null,"b":bani_id,"pa":..,"en":..,
                         "l":line_idx,"t":..,"f":..,"r":..,"s":..,"e":..}]
                         (all Bani rows, ids appended after the SGGS ids)

Metadata enrichment (2026-11-30, owner direction: enrich OUR dataset —
our Gursevak text stays the text layer; BaniDB is metadata only,
harvested offline into ../enrich/banidb/, never a runtime API call).
Only non-default fields are emitted (feasibility report §6):
  SGGS rows: "bn":[bani_id,...] when the pankti belongs to >=1 Bani.
    Derivation, in priority order: (1) embedded ang+line_in_ang in the
    Japji/Anand/Sukhmani files (verified 100%); (2) Ang-constrained
    sequence matching for Asa; (3) section-wise sequence matching for
    Sohila and the SGGS part of Rehraas. NEVER a naive global text join
    (repeated headers fabricate memberships — report §7).
  Bani rows: "a":<ang> when the line maps to an SGGS pankti (Bani rows
    are told apart from SGGS rows by the presence of "b", no longer by
    a==null); "bn":[other bani ids] for cross-Bani membership (via the
    shared SGGS pankti, plus Chaupai<->Rehraas matched directly);
    "src":"D" on Dasam rows (Jaap/Tav/Chaupai all; Rehraas sections
    12-29 in 1-based numbering = its Chaupai block, by SECTION);
    "dp":<Dasam page> from sequence-aligning our Dasam lines to the
    frozen BaniDB harvest (../enrich/banidb/) — left off when the
    alignment is not confident, never guessed.
  manifest.json gains a "meta" summary; a human-readable report is
  written to ../enrich/ENRICH-REPORT.md.
  trigrams.json       {char_trigram: [pankti_id, ...], ...}  (df-capped)
  manifest.json       counts, sizes, shard list, banis list, total

Two fold layers, kept in lockstep with src/matcher.js:
  fold_word()   — faithful Python port of foldWord() in
                  ~/workspace/cracker-prototype/aligner-v2.js.
  recite_fold() — Gemini pre-ship fix (DESIGN.md §1.4): on top of the base
                  fold, models how pa-IN ASR actually renders recitation:
                  strip word-final ਿ/ੁ, ਯ→ਜ, ਵ→ਬ, ਟਿੱਪੀ→ਬਿੰਦੀ, pairi haha
                  stripped. Index vocab + trigrams are keyed on recite-folded
                  words; shards keep BOTH "f" (base) and "r" (recite) forms.
"""
import glob
import gzip
import json
import math
import os
import re
import unicodedata

SRC_DIR = os.path.expanduser("~/workspace/gurbani-timestamper/app_data")
BANI_DIR = os.path.expanduser("~/workspace/gurbani-checker-repo/data")
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
SHARD_ANGS = 100
TRIGRAM_DF_CAP = 400  # trigrams in more panktis than this are not discriminative

# Identical to the Reader's BANIS array (id / folder / file / pa / en).
# pa names are source-exact: Tav Prasad Savaiye and Kirtan Sohila carry
# NO "Sahib" — never add it.
BANIS = [
    {"id": "japji",    "folder": "japji-sahib",        "file": "japji_sahib",
     "pa": "ਜਪੁਜੀ ਸਾਹਿਬ",        "en": "Japji Sahib"},
    {"id": "jaap",     "folder": "jaap-sahib",         "file": "jaap_sahib",
     "pa": "ਜਾਪੁ ਸਾਹਿਬ",         "en": "Jaap Sahib"},
    {"id": "tav",      "folder": "tav-prasad-savaiye", "file": "tav_prasad_savaiye",
     "pa": "ਤ੍ਵਪ੍ਰਸਾਦਿ ਸ੍ਵਯੇ",    "en": "Tav Prasad Savaiye"},
    {"id": "chaupai",  "folder": "chaupai-sahib",      "file": "chaupai_sahib",
     "pa": "ਚੌਪਈ ਸਾਹਿਬ",        "en": "Chaupai Sahib"},
    {"id": "anand",    "folder": "anand-sahib",        "file": "anand_sahib",
     "pa": "ਅਨੰਦੁ ਸਾਹਿਬ",        "en": "Anand Sahib"},
    {"id": "rehraas",  "folder": "rehraas-sahib",      "file": "rehraas_sahib",
     "pa": "ਰਹਰਾਸਿ ਸਾਹਿਬ",      "en": "Rehraas Sahib"},
    {"id": "sohila",   "folder": "kirtan-sohila",      "file": "kirtan_sohila",
     "pa": "ਕੀਰਤਨ ਸੋਹਿਲਾ",       "en": "Kirtan Sohila"},
    {"id": "sukhmani", "folder": "sukhmani-sahib",     "file": "sukhmani_sahib",
     "pa": "ਸੁਖਮਨੀ ਸਾਹਿਬ",       "en": "Sukhmani Sahib"},
    # Asa Di Vaar LAST (added 2026-11-30 with the metadata enrichment):
    # appended after every existing Bani so no existing pankti id moves.
    {"id": "asa",      "folder": "asa-di-vaar",        "file": "asa_di_vaar",
     "pa": "ਆਸਾ ਦੀ ਵਾਰ",         "en": "Asa Di Vaar"},
]


def flatten_bani_lines(data):
    """Reader normalize() order: head_lines, sections[].lines, paudis[].lines."""
    lines = []
    lines.extend(data.get("head_lines") or [])
    for sec in data.get("sections") or []:
        lines.extend(sec.get("lines") or [])
    for paudi in data.get("paudis") or []:
        lines.extend(paudi.get("lines") or [])
    return lines

NUKTA_FOLD = {
    "\u0a5a": "\u0a17",  # khha -> ga
    "\u0a5b": "\u0a1c",  # za -> ja
    "\u0a59": "\u0a16",  # kha-nukta -> kha
    "\u0a5e": "\u0a2b",  # fa -> pha
    "\u0a36": "\u0a38",  # sha -> sa
    "\u0a33": "\u0a32",  # lla -> la
}
DROP_RE = re.compile(r"[\s;.,\u0964\u0965\u00ab\u00bb'\"\-:]")
DIGIT_RE = re.compile(r"[0-9\u0a66-\u0a6f]")


def fold_word(w):
    if not w:
        return ""
    t = unicodedata.normalize("NFC", str(w))
    out = []
    for ch in t:
        if ch in NUKTA_FOLD:
            ch = NUKTA_FOLD[ch]
        if ch == "\u0a71":  # addak dropped
            continue
        if DROP_RE.match(ch):
            continue
        if DIGIT_RE.match(ch):
            continue
        if ch == "\u0a1e":  # nya -> na
            ch = "\u0a28"
        if ch == "\u0a19":  # nga -> na
            ch = "\u0a28"
        out.append(ch)
    return "".join(out)


def recite_fold(f):
    """Recitation fold over an already base-folded word (see module docstring).
    MUST stay identical to reciteFold() in src/matcher.js."""
    if not f:
        return ""
    f = f.replace("\u0a4d\u0a39", "")   # pairi haha stripped
    f = f.replace("\u0a2f", "\u0a1c")   # ya -> ja
    f = f.replace("\u0a35", "\u0a2c")   # va -> ba
    f = f.replace("\u0a70", "\u0a02")   # tippi -> bindi (single nasal marker)
    if f and f[-1] in ("\u0a3f", "\u0a41"):  # final sihari / aunkar dropped
        f = f[:-1]
    return f


def trigrams_of(joined):
    if len(joined) < 3:
        return set()
    return {joined[i:i + 3] for i in range(len(joined) - 2)}


# ---------------------------------------------------------------------------
# Metadata enrichment (see module docstring). All functions below are pure
# derivations over the source files + the frozen BaniDB harvest; the build
# applies their results to the rows after every row exists.
# ---------------------------------------------------------------------------
ENRICH_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                          "..", "enrich", "banidb")
EMBEDDED_BANIS = ("japji", "anand", "sukhmani")   # carry ang + line_in_ang
DASAM_BANIS = ("jaap", "tav", "chaupai")          # wholly Dasam Granth
# Rehraas sections (0-based) 11..28 = the report's 1-based sections 12-29:
# the Benti Chaupai block. Rehraas src is assigned by SECTION, never text.
REHRAAS_DASAM_SECTIONS = set(range(11, 29))
CHAUPAI_DP_RANGE = (1385, 1388)   # Benti Chaupai in the Dasam Granth


def folded_words_of(line):
    """(folded, recited) word lists for a source line — the same pipeline
    add_line applies, so enrichment keys match the built rows exactly."""
    words_src = [w["word"] for w in line.get("words", [])]
    if not words_src and line.get("text"):
        words_src = line["text"].split()
    folded, recited = [], []
    for w in words_src:
        f = fold_word(w)
        if not f:
            continue
        r = recite_fold(f)
        if not r:
            continue
        folded.append(f)
        recited.append(r)
    return folded, recited


def flatten_bani_tagged(data):
    """flatten_bani_lines order, keeping the 0-based section index per
    line (None for head_lines / paudis). Rehraas src is section-based."""
    tagged = []
    for line in data.get("head_lines") or []:
        tagged.append((line, None))
    for si, sec in enumerate(data.get("sections") or []):
        for line in sec.get("lines") or []:
            tagged.append((line, si))
    for paudi in data.get("paudis") or []:
        for line in paudi.get("lines") or []:
            tagged.append((line, None))
    return tagged


def seq_walk_gapfill(segments, candidates_of):
    """Order-constrained matching (feasibility report §7 recipe).
    segments: list of item lists [(idx, fkey), ...] in Bani order.
    candidates_of(fkey, ptr) -> sorted pids > ptr (may be empty).
    Walk each segment keeping the last chosen pid; then positionally
    fill a run of unassigned items when the pid gap between its matched
    neighbours exactly equals the run length. Returns {idx: pid}."""
    out = {}
    for items in segments:
        ptr = -1
        seg = {}
        for idx, fk in items:
            if not fk:
                continue
            cands = candidates_of(fk, ptr)
            if cands:
                seg[idx] = cands[0]
                ptr = cands[0]
        idxs = [idx for idx, _ in items]
        # gap fill over consecutive unassigned runs inside this segment
        run = []
        prev = None  # (idx, pid) of last assigned item
        order = [(idx, seg.get(idx)) for idx in idxs]

        def flush(run, prev, nxt):
            if run and prev is not None and nxt is not None:
                gap = nxt[1] - prev[1] - 1
                if gap == len(run) and gap > 0:
                    for k, ridx in enumerate(run):
                        seg[ridx] = prev[1] + 1 + k

        for idx, pid in order:
            if pid is None:
                run.append(idx)
            else:
                flush(run, prev, (idx, pid))
                run = []
                prev = (idx, pid)
        out.update(seg)
    return out


def load_harvest(name):
    """Frozen BaniDB bani file -> [{text, page, sgpc, key}] with page
    Nones filled from neighbouring verses (headers carry no page)."""
    path = os.path.join(ENRICH_DIR, name + ".json")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    out = []
    for v in data.get("verses", []):
        vv = v.get("verse") or {}
        text = (vv.get("verse") or {}).get("unicode", "")
        key = ""
        for w in text.split():
            f = fold_word(w)
            if f:
                r = recite_fold(f)
                if r:
                    key += r
        out.append({"text": text, "page": vv.get("pageNo"),
                    "sgpc": v.get("existsSGPC"), "key": key})
    last = None
    for t in out:
        if t["page"] is None:
            t["page"] = last
        else:
            last = t["page"]
    nxt = None
    for t in reversed(out):
        if t["page"] is None:
            t["page"] = nxt
        else:
            nxt = t["page"]
    return out


def _sim(a, b):
    import difflib
    if not a or not b:
        return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def dp_align(our_keys, their_keys, band=70):
    """Monotone sequence alignment allowing 1:k and 2:1 merges.
    Returns {our_idx: (their_start_idx, sim)} for every matched group."""
    n, m = len(our_keys), len(their_keys)
    if not n or not m:
        return {}

    def center(i):
        return int(round(i * m / max(1, n)))

    score = {(0, 0): 0.0}
    back = {}
    for i in range(n + 1):
        lo = max(0, center(i) - band)
        hi = min(m, center(i) + band)
        for j in range(lo, hi + 1):
            cur = score.get((i, j))
            if cur is None:
                continue
            if i < n:
                ns = cur - 0.7                      # skip ours
                if ns > score.get((i + 1, j), float("-inf")):
                    score[(i + 1, j)] = ns
                    back[(i + 1, j)] = ((i, j), None)
                for k in (1, 2, 3):                 # 1 our : k theirs
                    if j + k <= m:
                        s = _sim(our_keys[i], "".join(their_keys[j:j + k]))
                        if s >= 0.55:
                            ns = cur + 2 * s - 0.4
                            if ns > score.get((i + 1, j + k), float("-inf")):
                                score[(i + 1, j + k)] = ns
                                back[(i + 1, j + k)] = ((i, j), s)
                if i + 1 < n and j + 1 <= m:        # 2 ours : 1 theirs
                    s = _sim(our_keys[i] + our_keys[i + 1], their_keys[j])
                    if s >= 0.55:
                        ns = cur + 2 * s - 0.4
                        if ns > score.get((i + 2, j + 1), float("-inf")):
                            score[(i + 2, j + 1)] = ns
                            back[(i + 2, j + 1)] = ((i, j), s)
            if j < m:                               # skip theirs
                ns = cur - 0.4
                if ns > score.get((i, j + 1), float("-inf")):
                    score[(i, j + 1)] = ns
                    back[(i, j + 1)] = ((i, j), None)
    best = None
    for (i, j), s in score.items():
        if i == n:
            v = s - abs(m - j) * 0.4
            if best is None or v > best[0]:
                best = (v, (i, j))
    if best is None:
        return {}
    res = {}
    state = best[1]
    while state != (0, 0):
        prev, s = back[state]
        if s is not None:
            for oi in range(prev[0], state[0]):
                res[oi] = (prev[1], s)
        state = prev
    return res


def compute_enrichment(sggs_pid_by_key, sggs_fkey_by_key, fk2pids,
                       sggs_by_ang_fk, bani_tagged, bani_fkeys, bani_akeys):
    """Derive all per-line metadata. See the module docstring for the
    derivation priorities; returns maps keyed by pankti id (SGGS side)
    and by (bani_id, flattened source-line index) (Bani side)."""
    order = [b["id"] for b in BANIS]
    membership = {}                     # sggs pid -> {bani ids}
    bani_sggs = {}                      # (bid, idx) -> sggs pid
    bani_ang_only = {}                  # (bid, idx) -> ang (span-inherited)
    bani_cross = {}                     # (bid, idx) -> {other bani ids}
    bani_dp = {}                        # (bid, idx) -> Dasam page
    stats = {}

    def claim(bid, idx, pid):
        bani_sggs[(bid, idx)] = pid
        membership.setdefault(pid, set()).add(bid)

    # (1) Embedded coordinates — Japji / Anand / Sukhmani (verified exact)
    for bid in EMBEDDED_BANIS:
        ok = bad = 0
        for idx, (line, _sec) in enumerate(bani_tagged[bid]):
            ang, lia = line.get("ang"), line.get("line_in_ang")
            if ang is None or lia is None:
                continue
            pid = sggs_pid_by_key.get((ang, lia - 1))
            if pid is not None and \
                    sggs_fkey_by_key.get((ang, lia - 1)) == bani_fkeys[bid][idx]:
                claim(bid, idx, pid)
                ok += 1
            else:
                bad += 1
        stats.setdefault(bid, {})["embedded_verified"] = ok
        stats[bid]["embedded_mismatch"] = bad

    # (2) Asa Di Vaar — embedded ang + walk monotonic WITHIN each Ang
    #     across the whole file (its line_in_ang is NOT usable, report
    #     §4). The file interleaves Chhant visits (Ang 449-451) between
    #     Vaar paudis, so the pointer persists per Ang rather than per
    #     consecutive run: 733/734 lines land on 733 distinct panktis.
    asa_by_ang = {}
    for idx, (line, _sec) in enumerate(bani_tagged["asa"]):
        asa_by_ang.setdefault(line.get("ang"), []).append(
            (idx, bani_fkeys["asa"][idx]))
    for ang, items in asa_by_ang.items():
        by_fk = sggs_by_ang_fk.get(ang, {})
        got = seq_walk_gapfill(
            [items], lambda fk, ptr, _d=by_fk: [p for p in _d.get(fk, [])
                                                if p > ptr])
        for idx, pid in got.items():
            claim("asa", idx, pid)

    # (3) Sohila + Rehraas (SGGS sections only) — section-wise sequence
    #     walk + gap fill; leftover variant lines inherit the section's
    #     Ang for display (no membership claim without a pid).
    for bid in ("sohila", "rehraas"):
        segments = {}
        seg_order = []
        for idx, (_line, sec) in enumerate(bani_tagged[bid]):
            if bid == "rehraas" and sec in REHRAAS_DASAM_SECTIONS:
                continue
            if sec not in segments:
                segments[sec] = []
                seg_order.append(sec)
            segments[sec].append((idx, bani_fkeys[bid][idx]))
        seg_lists = [segments[s] for s in seg_order]
        got = seq_walk_gapfill(
            seg_lists, lambda fk, ptr: [p for p in fk2pids.get(fk, [])
                                        if p > ptr])
        # Generic lines (bare headers like ਸਲੋਕੁ ॥, 100+ SGGS occurrences)
        # claimed by the walk are kept ONLY when a proven neighbour in
        # the same section sits within 60 panktis — a header at its
        # shabad's span is real membership; an isolated earliest-hit
        # (e.g. ਸਲੋਕੁ ॥ landing in Japji's Ang 8 from a Sohila section
        # whose span is Ang 12-13) is the report §7 fabrication.
        for items in seg_lists:
            claimed = [(idx, got[idx]) for idx, _ in items if idx in got]
            for k, (idx, pid) in enumerate(claimed):
                if len(fk2pids.get(bani_fkeys[bid][idx], [])) <= 20:
                    continue
                near = (k > 0 and pid - claimed[k - 1][1] <= 60) or \
                       (k < len(claimed) - 1
                        and claimed[k + 1][1] - pid <= 60)
                if not near:
                    del got[idx]
        for idx, pid in got.items():
            claim(bid, idx, pid)
        pid_ang = {}
        for (a, _l), p in sggs_pid_by_key.items():
            pid_ang[p] = a
        for items in seg_lists:
            angs = {pid_ang[got[idx]] for idx, _ in items if idx in got}
            if len(angs) == 1:
                for idx, _ in items:
                    if idx not in got:
                        bani_ang_only[(bid, idx)] = next(iter(angs))

    # Cross-Bani: Chaupai <-> Rehraas Dasam block, matched directly by
    # DP sequence alignment. (A greedy walk is NOT used here: a bare
    # header match — ਚੌਪਈ ॥ — jumps the pointer past the Kabiyo Baach
    # header and strands the whole block; report §7's header trap.)
    dasam_reh = [idx for idx, (_l, sec) in enumerate(bani_tagged["rehraas"])
                 if sec in REHRAAS_DASAM_SECTIONS]
    res = dp_align([bani_akeys["rehraas"][i] for i in dasam_reh],
                   bani_akeys["chaupai"])
    pairs = 0
    for k, (tj, s) in res.items():
        if s < 0.7:
            continue
        pairs += 1
        bani_cross.setdefault(("rehraas", dasam_reh[k]), set()).add("chaupai")
        bani_cross.setdefault(("chaupai", tj), set()).add("rehraas")
    stats["cross_chaupai_rehraas_pairs"] = pairs

    # Dasam pages from the frozen BaniDB harvest (sequence alignment).
    def dp_from_align(bid, our_keys, theirs, guard=None):
        if not theirs:
            return 0
        res = dp_align(our_keys, [t["key"] for t in theirs])
        n = 0
        for idx, (tj, s) in res.items():
            if s < 0.7:
                continue
            page = theirs[tj]["page"]
            if page is None:
                continue
            if guard and not (guard[0] <= page <= guard[1]):
                continue
            if (bid, idx) not in bani_dp:
                bani_dp[(bid, idx)] = page
                n += 1
        return n

    dp_from_align("jaap", bani_akeys["jaap"], load_harvest("bani-4-jaap"))
    # Tav: Sraavag (bani 6) vs Deenan (bani 7) — whichever aligns wins.
    tav_counts = {}
    for name, label in (("bani-6-tav-sraavag", "sraavag"),
                        ("bani-7-tav-deenan", "deenan")):
        theirs = load_harvest(name)
        res = dp_align(bani_akeys["tav"], [t["key"] for t in theirs]) \
            if theirs else {}
        tav_counts[label] = sum(1 for _tj, s in res.values() if s >= 0.7)
    tav_winner = "sraavag" if tav_counts["sraavag"] >= tav_counts["deenan"] \
        else "deenan"
    stats["tav_variant"] = {**tav_counts, "winner": tav_winner}
    dp_from_align("tav", bani_akeys["tav"],
                  load_harvest("bani-6-tav-sraavag" if tav_winner == "sraavag"
                               else "bani-7-tav-deenan"))
    # Chaupai: their id-9 list is a superset — slice from just before the
    # Kabiyo Baach Benti header (the mangal verses ੴ… / ਪਾਤਿਸ਼ਾਹੀ ੧੦).
    ch = load_harvest("bani-9-chaupai")
    kab = next((i for i, t in enumerate(ch)
                if "ਕਬਿਯੋ" in t["text"] or "ਕਬ੍ਯੋ" in t["text"]), None)
    ch_slice = ch[max(0, kab - 2):] if kab is not None else ch
    dp_from_align("chaupai", bani_akeys["chaupai"], ch_slice,
                  guard=CHAUPAI_DP_RANGE)
    # Rehraas Dasam block: align the whole Bani to its own BaniDB list
    # (SGPC verses), then fall back to the Chaupai list for the block.
    r21 = [t for t in load_harvest("bani-21-rehraas") if t["sgpc"] == 1]
    if r21:
        res = dp_align(bani_akeys["rehraas"], [t["key"] for t in r21])
        for idx, (tj, s) in res.items():
            if s < 0.7:
                continue
            sec = bani_tagged["rehraas"][idx][1]
            if sec not in REHRAAS_DASAM_SECTIONS:
                continue
            page = r21[tj]["page"]
            if page is not None and CHAUPAI_DP_RANGE[0] <= page <= \
                    CHAUPAI_DP_RANGE[1] and ("rehraas", idx) not in bani_dp:
                bani_dp[("rehraas", idx)] = page
    dasam_idx = [idx for idx, (_l, sec) in enumerate(bani_tagged["rehraas"])
                 if sec in REHRAAS_DASAM_SECTIONS]
    if ch:
        res = dp_align([bani_akeys["rehraas"][i] for i in dasam_idx],
                       [t["key"] for t in ch])
        for k, (tj, s) in res.items():
            if s < 0.7:
                continue
            page = ch[tj]["page"]
            if page is not None and CHAUPAI_DP_RANGE[0] <= page <= \
                    CHAUPAI_DP_RANGE[1]:
                bani_dp.setdefault(("rehraas", dasam_idx[k]), page)

    # Per-Bani stats + SGGS-side bn in canonical BANIS order
    sggs_bn = {pid: [b for b in order if b in bids]
               for pid, bids in membership.items()}
    for bid in order:
        rows_idx = range(len(bani_tagged[bid]))
        mapped = [i for i in rows_idx if (bid, i) in bani_sggs]
        dps = [bani_dp[(bid, i)] for i in rows_idx if (bid, i) in bani_dp]
        stats[bid] = {**stats.get(bid, {}),
                      "lines": len(bani_tagged[bid]),
                      "mapped_sggs": len(mapped),
                      "ang_only": sum(1 for i in rows_idx
                                      if (bid, i) in bani_ang_only),
                      "dp": len(dps),
                      "dp_range": [min(dps), max(dps)] if dps else None,
                      "unmapped_idx": [i for i in rows_idx
                                       if (bid, i) not in bani_sggs
                                       and (bid, i) not in bani_ang_only]}
    return {"sggs_bn": sggs_bn, "bani_sggs": bani_sggs,
            "bani_ang_only": bani_ang_only, "bani_cross": bani_cross,
            "bani_dp": bani_dp, "stats": stats}


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    files = {}
    for path in glob.glob(os.path.join(SRC_DIR, "ang*.json")):
        m = re.search(r"ang(\d+)\.json$", path)
        if m:
            files[int(m.group(1))] = path
    angs = sorted(files)
    print(f"source angs: {len(angs)} ({angs[0]}..{angs[-1]})")

    panktis = []          # global: SGGS in ang/line order, then Banis
    df = {}               # recite word -> number of panktis containing it
    postings = {}         # recite word -> [pankti ids]
    tri_postings = {}     # trigram -> [pankti ids]
    total_words = 0

    def add_line(line, li, extra):
        """Fold one source line and append its row; returns the row or None."""
        nonlocal total_words
        words_src = [w["word"] for w in line.get("words", [])]
        if not words_src and line.get("text"):
            words_src = line["text"].split()
        folded, recited = [], []
        for w in words_src:
            f = fold_word(w)
            if not f:
                continue
            r = recite_fold(f)
            if not r:
                continue
            folded.append(f)
            recited.append(r)
        if not recited:
            return None
        pid = len(panktis)
        row = {"id": pid}
        row.update(extra)
        row.update({
            "l": li,
            "t": line.get("text", ""),
            "f": folded,
            "r": recited,
            "s": line.get("start"),
            "e": line.get("end"),
        })
        panktis.append(row)
        total_words += len(recited)
        for fw in set(recited):
            df[fw] = df.get(fw, 0) + 1
            postings.setdefault(fw, []).append(pid)
        for tg in trigrams_of("".join(recited)):
            tri_postings.setdefault(tg, []).append(pid)
        return row

    for ang in angs:
        with open(files[ang], encoding="utf-8") as fh:
            data = json.load(fh)
        for li, line in enumerate(data.get("lines", [])):
            add_line(line, li, {"a": ang})
    sggs_n = len(panktis)

    # --- metadata enrichment: SGGS-side lookup maps -------------------
    sggs_pid_by_key = {}
    sggs_fkey_by_key = {}
    fk2pids = {}
    sggs_by_ang_fk = {}
    for row in panktis:
        key = (row["a"], row["l"])
        sggs_pid_by_key[key] = row["id"]
        fk = " ".join(row["f"])
        sggs_fkey_by_key[key] = fk
        fk2pids.setdefault(fk, []).append(row["id"])
        sggs_by_ang_fk.setdefault(row["a"], {}).setdefault(fk, []) \
            .append(row["id"])

    # Preload every Bani file once (tagged with section indices) and
    # precompute enrichment keys per flattened source line.
    bani_tagged, bani_fkeys, bani_akeys = {}, {}, {}
    for b in BANIS:
        path = os.path.join(BANI_DIR, b["folder"], b["file"] + ".json")
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        tagged = flatten_bani_tagged(data)
        bani_tagged[b["id"]] = tagged
        bani_fkeys[b["id"]] = []
        bani_akeys[b["id"]] = []
        for line, _sec in tagged:
            folded, recited = folded_words_of(line)
            bani_fkeys[b["id"]].append(" ".join(folded))
            bani_akeys[b["id"]].append("".join(recited))

    enrich = compute_enrichment(sggs_pid_by_key, sggs_fkey_by_key, fk2pids,
                                sggs_by_ang_fk, bani_tagged, bani_fkeys,
                                bani_akeys)
    estats = enrich["stats"]
    for bid in [b["id"] for b in BANIS]:
        st = estats[bid]
        print(f"enrich {bid}: mapped_sggs={st['mapped_sggs']}/{st['lines']}"
              f" dp={st['dp']} dp_range={st['dp_range']}")
    print(f"enrich: sggs rows with bn={len(enrich['sggs_bn'])} "
          f"cross pairs={estats.get('cross_chaupai_rehraas_pairs')} "
          f"tav={estats.get('tav_variant')}")

    # Banis appended AFTER the SGGS ids, in BANIS order (Amendment A3):
    # no existing SGGS id moves.
    bani_counts = {}
    bani_rows_by_idx = {}
    for b in BANIS:
        lines = [line for line, _sec in bani_tagged[b["id"]]]
        before = len(panktis)
        for li, line in enumerate(lines):
            row = add_line(line, li, {"a": None, "b": b["id"],
                                      "pa": b["pa"], "en": b["en"]})
            if row is not None:
                bani_rows_by_idx[(b["id"], li)] = row
        bani_counts[b["id"]] = len(panktis) - before
        print(f"bani {b['id']}: {len(lines)} source lines -> "
              f"{bani_counts[b['id']]} panktis")
    bani_n = len(panktis) - sggs_n
    print(f"sggs panktis: {sggs_n}  bani panktis: {bani_n}")

    # --- apply the enrichment to the rows ------------------------------
    pid_ang = {p: a for (a, _l), p in sggs_pid_by_key.items()}
    for pid, bids in enrich["sggs_bn"].items():
        panktis[pid]["bn"] = bids
    for (bid, idx), row in bani_rows_by_idx.items():
        _line, sec = bani_tagged[bid][idx]
        pid = enrich["bani_sggs"].get((bid, idx))
        others = set(enrich["bani_cross"].get((bid, idx), ()))
        if pid is not None:
            row["a"] = pid_ang[pid]
            others |= {x for x in enrich["sggs_bn"].get(pid, []) if x != bid}
        elif (bid, idx) in enrich["bani_ang_only"]:
            row["a"] = enrich["bani_ang_only"][(bid, idx)]
        elif bid == "asa":
            row["a"] = _line.get("ang")
        if others:
            row["bn"] = [x for x in (b["id"] for b in BANIS)
                         if x in others]
        if bid in DASAM_BANIS or (bid == "rehraas"
                                  and sec in REHRAAS_DASAM_SECTIONS):
            row["src"] = "D"
        if (bid, idx) in enrich["bani_dp"]:
            row["dp"] = enrich["bani_dp"][(bid, idx)]

    n = len(panktis)
    tri_total = len(tri_postings)
    tri_postings = {t: ids for t, ids in tri_postings.items()
                    if len(ids) <= TRIGRAM_DF_CAP}
    print(f"panktis: {n}  words: {total_words}  recite vocab: {len(df)}")
    print(f"trigrams: {tri_total} distinct, {len(tri_postings)} kept "
          f"(df <= {TRIGRAM_DF_CAP}), "
          f"{sum(len(v) for v in tri_postings.values())} postings")

    def dump(obj, name):
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        with open(os.path.join(OUT_DIR, name), "wb") as fh:
            fh.write(raw)
        gz = len(gzip.compress(raw, 9))
        print(f"{name}: {len(raw)/1e6:.2f} MB raw, {gz/1e6:.2f} MB gz")
        return {"file": name, "raw": len(raw), "gz": gz}

    stats = []
    vocab = {w: [round(math.log(1 + n / df[w]), 4), postings[w]] for w in sorted(df)}
    stats.append(dump(vocab, "vocab.json"))
    stats.append(dump({t: tri_postings[t] for t in sorted(tri_postings)},
                      "trigrams.json"))

    shards = []
    for lo in range(1, angs[-1] + 1, SHARD_ANGS):
        hi = min(lo + SHARD_ANGS - 1, angs[-1])
        # SGGS rows are the rows WITHOUT a bani id — Bani rows may now
        # carry "a" (their SGGS Ang) as metadata and must stay out.
        rows = [p for p in panktis if p.get("b") is None and lo <= p["a"] <= hi]
        if not rows:
            continue
        name = f"shard-{lo:04d}-{hi:04d}.json"
        info = dump(rows, name)
        shards.append({**info, "ang_from": lo, "ang_to": hi, "panktis": len(rows)})
        stats.append(info)

    # ONE banis shard, last in the manifest: its cumulative id range
    # (derived by both apps from manifest order) covers the Bani ids.
    bani_rows = [p for p in panktis if p.get("b") is not None]
    binfo = dump(bani_rows, "shard-banis.json")
    shards.append({**binfo, "kind": "banis", "panktis": len(bani_rows)})
    stats.append(binfo)

    total_raw = sum(s["raw"] for s in stats)
    total_gz = sum(s["gz"] for s in stats)
    shard_total = sum(s["panktis"] for s in shards)
    assert shard_total == n, f"shard total {shard_total} != panktis {n}"
    # --- enrichment summary for the manifest + the human report --------
    meta = {
        "sggs_rows_with_bn": len(enrich["sggs_bn"]),
        "sggs_rows_with_2_banis": sum(1 for v in enrich["sggs_bn"].values()
                                      if len(v) >= 2),
        "bani_rows_with_ang": sum(1 for r in bani_rows
                                  if r.get("a") is not None),
        "rows_src_dasam": sum(1 for r in panktis if r.get("src") == "D"),
        "rows_with_dp": sum(1 for r in panktis if "dp" in r),
        "cross_chaupai_rehraas_pairs":
            estats.get("cross_chaupai_rehraas_pairs"),
        "tav_variant": estats.get("tav_variant"),
        "per_bani": {bid: {k: estats[bid][k] for k in
                           ("lines", "mapped_sggs", "ang_only", "dp",
                            "dp_range")}
                     for bid in (b["id"] for b in BANIS)},
    }
    report_path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                               "..", "enrich", "ENRICH-REPORT.md")
    with open(report_path, "w", encoding="utf-8") as fh:
        fh.write("# Enrichment report — per-line metadata (auto-generated "
                 "by src/build_index.py)\n\n")
        fh.write("Our Gursevak text is the text layer; BaniDB (frozen in "
                 "enrich/banidb/) supplied Dasam page numbers only, via "
                 "offline sequence alignment. SGGS Bani membership is "
                 "derived locally (embedded coordinates, then Ang/section "
                 "sequence matching — never a global text join).\n\n")
        fh.write(f"- SGGS panktis with `bn`: {meta['sggs_rows_with_bn']} "
                 f"({meta['sggs_rows_with_2_banis']} in 2 Banis)\n")
        fh.write(f"- Bani rows with SGGS `a`: {meta['bani_rows_with_ang']}\n")
        fh.write(f"- Rows with `src:\"D\"`: {meta['rows_src_dasam']}\n")
        fh.write(f"- Rows with `dp`: {meta['rows_with_dp']}\n")
        fh.write(f"- Chaupai<->Rehraas matched pairs: "
                 f"{meta['cross_chaupai_rehraas_pairs']}\n")
        tv = meta["tav_variant"] or {}
        fh.write(f"- Tav Prasad Savaiye variant: Sraavag aligned "
                 f"{tv.get('sraavag')} lines vs Deenan {tv.get('deenan')} "
                 f"-> winner: {tv.get('winner')}\n\n")
        fh.write("## Notes vs the feasibility report's counts\n\n")
        fh.write("- Feasibility expected ~3,613 SGGS panktis with `bn` and "
                 "46 in 2 Banis; this build lands within a dozen. The "
                 "differences were investigated, not shipped silently: "
                 "(a) bare-header claims (ਸਲੋਕੁ ॥, ੴ ਸਤਿਗੁਰ ਪ੍ਰਸਾਦਿ ॥, "
                 "ਆਸਾ ਮਹਲਾ … ॥) whose sequence-walk occurrence has no "
                 "proven neighbour within 60 panktis are DROPPED — every "
                 "dropped case inspected was a wrong-occurrence earliest "
                 "hit (report §7's fabrication pattern); (b) Asa's "
                 "per-Ang monotonic walk finds 733 distinct panktis "
                 "(report: 731) — the interleaved Chhant visits require "
                 "the pointer to persist per Ang; one glyph-variant line "
                 "(Ang 466, private-use \\uf03d) stays unmapped but "
                 "keeps its embedded Ang; (c) Asa∩Rehraas is 11, not 12 "
                 "— one Chhant line's Rehraas occurrence is a dropped "
                 "unprovable header.\n")
        fh.write("- Chaupai dp is 122/130: the 8 closing Savaiya/Dohra "
                 "verses align to BaniDB verses whose canonical Dasam "
                 "page is 290 (their Ram Avtar occurrence), outside the "
                 "Benti Chaupai range 1385-1388, so dp is left off "
                 "rather than guessed.\n")
        fh.write("- Rehraas dp is 133/207 Dasam-block lines (the rest "
                 "are extra Dasam dohras/savaiye with no confident "
                 "BaniDB alignment); they still carry src:\"D\".\n\n")
        for b in BANIS:
            bid = b["id"]
            st = estats[bid]
            pct = (100.0 * st["mapped_sggs"] / st["lines"]
                   if st["lines"] else 0.0)
            fh.write(f"## {b['en']} ({bid})\n\n")
            fh.write(f"- lines: {st['lines']}\n")
            fh.write(f"- mapped to SGGS: {st['mapped_sggs']} ({pct:.1f}%)"
                     + (f" [+{st['ang_only']} Ang-only by section span]"
                        if st["ang_only"] else "") + "\n")
            fh.write(f"- Dasam pages (dp): {st['dp']}"
                     + (f", range {st['dp_range'][0]}-{st['dp_range'][1]}"
                        if st["dp_range"] else "") + "\n")
            un = st["unmapped_idx"]
            if bid in DASAM_BANIS:
                fh.write("- unmapped lines: n/a — Dasam Bani, no SGGS "
                         "mapping expected\n")
            else:
                fh.write(f"- unmapped lines: {len(un)}\n")
                for i in un[:20]:
                    fh.write(f"  - idx {i}: "
                             f"{bani_tagged[bid][i][0].get('text', '')[:60]}\n")
            fh.write("\n")
    print(f"enrich report written: {report_path}")

    manifest = {
        "source": "gurbani-timestamper/app_data/ang*.json (Gursevak vishraam text, CTC-aligned) + gurbani-checker-repo/data/<bani> (the Reader's Bani files)",
        "meta": meta,
        "angs": len(angs),
        "panktis": n,
        "total": n,
        "sggs_panktis": sggs_n,
        "bani_panktis": bani_n,
        "banis": [{**{k: b[k] for k in ("id", "pa", "en")},
                   "panktis": bani_counts[b["id"]],
                   "file": "shard-banis.json"} for b in BANIS],
        "words": total_words,
        "vocab_words": len(df),
        "trigrams": len(tri_postings),
        "trigram_df_cap": TRIGRAM_DF_CAP,
        "total_raw_bytes": total_raw,
        "total_gz_bytes": total_gz,
        "files": stats,
        "shards": shards,
    }
    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    print(f"TOTAL: {total_raw/1e6:.2f} MB raw, {total_gz/1e6:.2f} MB gz")
    print("manifest.json written")


if __name__ == "__main__":
    main()
