# Phonetic Skeleton for Latin Queries — Design v2 (2026-11-30)

Supersedes the variant-expansion design drafted earlier the same day
(owner: "both sentences typed in English are phonetically the same —
figure out a simpler, more general way"). Gemini pass 1 killed the
single-replacement rule; Gemini pass 2 attacked this design; every
Gemini claim below was re-verified against the corpus/prototype before
being folded in. Gemini chat: https://gemini.google.com/app/1ec983a39c87de01

## Field bug (owner screenshots, 2026-11-30)

- `anand bhaa Meri maae` → correct top-1: ਅਨੰਦੁ ਭਇਆ ਮੇਰੀ ਮਾਏ (Ang 917), 0.629.
- `anand bhaya Meri maaye` → WRONG top-1: ਹਰਿ ਭਜੁ ਮੇਰੇ ਮਨ (Ang 354), 0.619.
Root cause: the transliterator guesses a Gurmukhi SPELLING from Latin;
`bhaya` → ਭਯ → reciteFold ਯ→ਜ → ਭਜ, the exact folded form of ਭਜੁ.
The guess invents a consonant (ਜ) that the speaker never said.

## Principle

English spellings of the same Punjabi sound are many; the sound is one.
So Latin queries never get converted to a guessed spelling. Both sides
meet in a PHONETIC SKELETON: consonants are the spine, vowels are
weather. The skeleton is a fold, like foldWord/reciteFold — one shared
canonicalisation, applied symmetrically, no per-word exceptions, no
variant lists, nothing that whack-a-mole can grow on.

## The skeleton (one function, both sides)

Tokens: consonants (aspirates merged bh=b, kh=k, gh=g, ph=p, th=t, dh=d,
ch/jh merged; retroflex/dental merged; v/w one class; z→j, f→p; nukta
pre-folded) and vowel nuclei (length erased: aa=a, ee=i, oo=u; Latin
"ai" is a digraph only when not followed by a vowel, else a hiatus a+i;
Gurmukhi side built from the BASE fold — never reciteFold, whose ਯ→ਜ
and ਵ→ਬ would destroy exactly the distinctions the skeleton keeps).

Canonicalisation, shared:
1. Intervocalic glide (Latin y / Gurmukhi ਯ between vowels) is dropped —
   it is a hiatus marker, not a consonant. J is never touched.
2. A run of vowels collapses to its first nucleus.
3. A trailing U is dropped (the ਿ/ੁ-class ending).
4. RESOLVED at the gate (A/B, 2026-11-30): doubled consonants are
   KEPT. Generated test n=200 was identical under both settings
   (192/200 top-1, 200/200 top-5, both styles) and every named case
   tied; keeping preserves the real spoken distinction mann (ਮੰਨੁ,
   MANN) ≠ maan (ਮਾਨੁ, MAN) — shrinking the accepted merge list below —
   at the cost of addak spellings like "satt" dropping from exact to
   0.75 partial credit against addak-folded ਸਤ (standalone addak words
   are rare in this corpus: ਸੱਤ survives mainly in Jaap compounds).

Similarity (scoring): consonant sub/ins/del 1.0; vowel sub 0.55 (raised
from the prototype's 0.4 at the gate — canon already erases vowel
length, so a remaining vowel sub is a quality change, and at 0.4 the
skeleton leaked credit between e.g. MEN (ਮੈ) and MANI (ਮਨਿ)); vowel
ins/del 0.3. Partial-credit clamp 0.65, EXCEPT skeletons of length ≤2
require ≥0.75 for partial credit, and their weight is dampened ×(len/3)
— short skeletons (A, MA, KA, BA) support, they never anchor. This is
what keeps BA at zero credit against BAJ (0.67) without starving
legitimate short-word fuzzy matches.

Gate amendments (2026-11-30, each forced by a named field case in the
existing suites — the gate working as designed):
- Intervocalic H is elided in canon (both sides): Punjabi /ɦ/ between
  vowels is weak, often elided in speech and routinely unwritten in
  Latin spelling (mila for ਮਿਲਹਿ, sawaaryai for ਸਵਾਰਹਿ — the resilience
  suite's owner field cases). Initial/post-consonantal H stays.
- Partial credit in skeleton overlap requires an ONSET anchor: first
  tokens must agree (or both be vowels). Without it, vowel-cheap sims
  leaked the bleed word PARIDA (ਫਰੀਦਾ) credit against SARADI/PARAMAL
  in unrelated lines. Exact matches are unaffected.
- The longest-run bonus in skeleton space uses the 0.65 clamp per word
  (not the shipped path's 0.5): at 0.5, MERE~MAN (0.575) falsely extends
  a run across a word-order swap (ਹਰਿ ਭਜੁ ਮਨ ਮੇਰੇ vs ਮੇਰੇ ਮਨ tie).
- Skeleton candidate rescue threshold is 0.75, the shipped path's own
  FUZZY_SIM value (0.8 starved sawaaryai-class spellings at 0.79).
- MAN bucket note: with doubled consonants kept, ਮੰਨੁ no longer merges
  into ਮਾਨੁ (MANN ≠ MAN). Remaining verified merges: ਹਰਿ=ਹਾਰਿ (HARI),
  ਸੁਤੁ=ਸੂਤੁ (SUT), ਆਇਆ=ਆਉ=ਆਇ (A), ਕੋਈ=ਕੋ (KO), ਮਾਨੁ=ਮਨੁ (MAN).
- Spelling tie-break (sort key, not score): skeleton scores saturate
  at the 1.0 cap among phonetic twins (ਲਾਇਓ vs ਲਾਇਆ lines, ਜਨੁ vs ਜਨ
  lines), where the shipped path's +0.01 micro-bonus cannot separate
  them. Skeleton results therefore sort by a transliteration-path
  spelling coverage (typed words' base folds found verbatim in the
  line's base folds, idf-weighted) after score/overlap/align/coverage
  and before Ang. Phonetics decides the ranking; the spelling the
  user actually typed arbitrates exact ties.
- Equal-length vowel substitution costs 0.45 in simSkel (unequal
  lengths keep 0.55): word-final "-ai" for ਆਈ (bhai, sai, lai, pai —
  the commonest typed pattern in Sikh usage) otherwise scored 0.72
  against its own word, below the length≤2 clamp, i.e. zero credit.

## Gate results (final code, 2026-11-30) — ALL GREEN

- Existing suites, zero regressions: test_matcher (0 failures outside
  top-5), test_stress (exit 0), test_gemini 21/21, test_resilience
  named 11/11 + generated n=211 top-1 98.6% / top-5 100% (identical
  to the pre-change baseline), test_banis 31/31, test_meta 23/23.
- New test_skeleton.js: 39/39 — all 8 screenshot spellings → Ang 917
  top-1 at 1.000; sabna jia ka ik data → Ang 2 top-1; diya/kiya/dayal
  cases; controls at full scoring (har bhaj mere man → Ang 354,
  bhayo line Ang 1399, sanjog viyog Ang 6, satgur hoya dayal Ang 145);
  mixed-script queries; real-world spellings top-5; near-homophone
  distractor pairs (MAN, HARI, KO, A + SUT assertion) all pass.
- Generated Latin test (test_latin_gen.js) — old path vs skeleton:
  first-5-words n=500: precise top-1 479 → 488, top-5 497 → 500;
  loose top-1 411 → 485, top-5 459 → 499 (style gap 68 → 3).
  Mid-line n=200: precise 185 → 187, loose 144 → 186.
  Short 3-word n=200: precise 151 → 157, loose 100 → 155.
  Parity: ZERO cases where an old-path top-1 fell out of the top-5;
  3 flagged retentions, all tied at the top score (1.000) among
  phonetic twins — itemised in the suite output.
- Latency (Node, shared VM): skeleton search p50 ~170–200 ms,
  p95 ~160 ms solo / ~390 ms under parallel load.

## Routing (Gemini Q2, adopted)

- Pure Gurmukhi query → the shipped matcher, untouched. Zero risk to
  the ASR path by construction.
- ANY Latin token in the query → the WHOLE query is scored in skeleton
  space (Gurmukhi tokens in it are skeletonised by the Gurmukhi rule),
  so mixed ASR-leak transcripts stay on one IDF/similarity scale.
- Skeleton index is derived in memory at load from the shipped pankti
  base-fold arrays (f[]) — no index file change. Scoring is the shipped
  formula shape (IDF overlap primary + alignment + run/contiguous
  bonuses) computed on skeleton arrays, with skeleton IDF.

## Measured (prototype, live index, 65,098 panktis)

- bhaya/bhaa/bhaia/bhaiya → BA = ਭਇਆ; maaye/maae → MA = ਮਾਏ; paaya,
  maya, kiya, jiya, hoya exact; dayal → DAL for both ਦਇਆਲ and ਦਯਾਲ;
  bhayo → BA for both ਭਯੋ and ਭਇਆ; bhaj → BAJ = ਭਜੁ (trap shut).
- Screenshot line: all 4 spellings → Ang 917 top-1 at 1.000 (current
  matcher fails 2 of 4). `sabna jia ka ik data` → Ang 2 top-1 (current
  misses it). Controls: har bhaj, sanjog viyog, satgur hoya dayal hold.
- Generated test, 80 lines × 5-word fragments, two romanisation styles:
  current matcher precise 75/80 top-1 vs loose 66/80; skeleton 75/80
  top-1 and 79/80 top-5 in BOTH styles — spelling style stops mattering.
- Compression: 30,534 distinct base words → 16,293 skeletons.

## Gemini's attacks — verified, true cost accepted

Gemini pass 2 claimed wholesale merges (ਕਰਿ=ਕੋਰੁ, ਮਨਿ=ਮਾਨੁ=ਮੁਨਿ,
ਹਰਿ=ਹੋੜਿ, ਸਤਿ=ਸੁਤੁ). Recomputed with the actual rules, those are FALSE —
the skeleton keeps the first nucleus and non-final vowels: KARI≠KOR,
MANI≠MAN≠MUNI, HARI≠HORI, SATI≠SUT. The merges that ARE real are
vowel-length/inflection twins: ਹਰਿ=ਹਾਰਿ (HARI), ਮਾਨੁ=ਮਨੁ (MAN),
ਸੁਤੁ=ਸੂਤੁ (SUT), ਆਇਆ=ਆਉ=ਆਇ (A), ਕੋਈ=ਕੋ (KO). These
are accepted because (a) Latin spelling itself often cannot carry the
distinction, (b) the dampener stops short skeletons anchoring, and
(c) ranking never rests on one word — overlap + alignment + run
bonuses over the whole query decide, exactly as in the shipped design.
Skeleton IDF is computed per skeleton: a skeleton living in more
panktis IS less diagnostic — that is honest accounting, not dilution.

## Ship gate

1. All 5 existing suites pass unchanged (Gurmukhi path untouched).
2. New Latin suite: the screenshot line in all spellings top-1;
   jia/kiya/diya/hoya/dayal cases; controls (har bhaj top-1 at full
   shipped scoring incl. bonuses, bhayo, viyog, satgur hoya dayal).
3. Generated Latin test scaled to n=500, both styles, PLUS mid-line
   fragments (words 3–8, and 2–3 word fragments), PLUS mixed-script
   queries (ਅਨੰਦ bhaya ਮੇਰੀ ਮਾਏ; har bhaj ਮੇਰੇ man), PLUS real-world
   spellings (waheguru/vaheguru, ik onkar/ek onkar, satnam/sat naam,
   kirtan/keertan, ardas/ardaas).
4. Near-homophone distractor pairs built ONLY from corpus-verified
   merges (MAN, SUT, HARI, A, KO buckets): the true line must outrank
   the distractor at full shipped scoring.
5. Parity guardrail: every query where the current matcher already
   returns top-1 must stay top-1 (top-5 at worst, flagged); latency
   p95 measured with the in-memory skeleton index.
6. One-source rule: edit gurbani-voice-search source, run suites, copy
   to the Reader's vendored copy, md5-verify, deploy search repo first.
Prototype files (scratch, not shipped): src/proto_skeleton.js,
src/proto_search.js, src/proto_gen_test.js.
