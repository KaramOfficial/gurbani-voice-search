# Pankti Voice Search — Search by Voice across Gurbani

Recite part of a pankti out loud (or type / paste it, in Gurmukhi or romanized
Punjabi) and get fuzzy ranked matches from all 64,364 panktis across the
1,430 Angs of Sri Guru Granth Sahib Ji **plus all 8 Banis** (Japji Sahib,
Jaap Sahib, Tav Prasad Savaiye, Chaupai Sahib, Anand Sahib, Rehraas Sahib,
Kirtan Sohila, Sukhmani Sahib — the Banis joined the corpus 2026-11-30, so
Jaap Sahib and the other non-SGGS Banis are findable) — each result with its
Ang number or Bani name, deep-linking into the
[Gurbani Reader](https://karamofficial.github.io/gurbani-reader/).

- Text: Gursevak / Read Gurbani vishraam text, exactly as in the CTC-aligned
  corpus of [gurbani-checker](https://github.com/KaramOfficial/gurbani-checker);
  Bani text from the same files the Reader plays from.
- Matching: IDF-weighted candidates + character-trigram rescue + phonetic
  local-alignment re-rank (Cracker fold, extended with a recitation fold for
  pa-IN ASR drift). Design + Gemini review: `docs/DESIGN.md`.
- Voice: Web Speech API `pa-IN` (Chrome/Android first; typed + romanized
  input are first-class fallbacks).

Live: https://karamofficial.github.io/gurbani-voice-search/
