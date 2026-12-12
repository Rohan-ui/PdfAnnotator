# Offline-Capable In-Reader Dictionary Design

**Date:** 2026-12-12
**Status:** Draft — awaiting approval

## Intent & Why

Readers want Google Play Books-style word definitions directly inside PdfAnnotator without leaving the page or relying on an active internet connection. Because PdfAnnotator is a pure client-side React/Vite application with no backend server, dictionary lookup must run entirely in the browser and work offline on `localhost` as well as in production (`notes.sdedev.io`).

## Goals, Non-Goals, and Anti-Goals

- **Goals:**
  - Look up English word definitions from selected text in both Page view and Reflow view, including on read-only PDFs (`canEdit === false`).
  - Work completely offline once the self-hosted offline dictionary pack is downloaded into IndexedDB.
  - Fall back to `https://api.dictionaryapi.dev/api/v2/entries/en/<word>` when online for words missing from the offline pack, and cache online results in IndexedDB.
- **Non-Goals:**
  - Multi-language dictionaries or translation.
  - Full-phrase or sentence definitions (lookup targets single words).
  - Running a backend dictionary proxy or scraper (such as Python `wordhoard`).
- **Anti-Goals:**
  - Bloating initial page load by bundling tens of megabytes of dictionary data into the main Vite JS chunk.
  - Requiring external API calls for common English words when offline.

## Constraints

- Pure client-side React 19 + Vite 8 + TypeScript SPA; no backend server.
- Existing IndexedDB wrapper in `src/lib/idb.ts` (currently `DB_VERSION = 4`).
- Existing `SelectionActionBar` is shared across `PageView` and `ReflowView`, currently gated behind `canEdit`.

## Approaches Considered

1. **Single compressed WordNet pack (`public/dictionary/wordnet-en.json.gz`) -> IndexedDB + online fallback (Chosen)**
   - A build script converts MIT-licensed `wordnet-db` (~147k words + irregular inflection tables) into a single stripped, gzipped JSON file under `public/dictionary/`.
   - First `Define` click (or manual download in Settings) fetches it once, decompresses via `DecompressionStream('gzip')`, and stores it in IndexedDB.
   - Tradeoff: One ~4–6 MB download gives full offline coverage after a single fetch while keeping initial app load untouched. WordNet lacks IPA phonetics and audio, which are available when entries come from the online `dictionaryapi.dev` fallback.
2. **26 alphabetical JSON chunks (`a.json`–`z.json`) -> IndexedDB**
   - Faster initial lookup (~100–400 KB per letter), but unseen letters fail offline unless Settings pre-fetches all 26 files.
3. **Online-only with IndexedDB lookup cache**
   - Zero static assets, but fails on every unseen word offline.

## Decided Design

### 1. Offline Dictionary Data Build
- Add `wordnet-db` (MIT) as a devDependency and a Node build script (`scripts/build-dictionary.mjs`) that parses WordNet noun/verb/adj/adv data + `.exc` exception lists into a minimal JSON payload:
  - `entries`: map of lowercase headword -> compact array of `{ pos, def, ex? }` (trimmed to keep size small while preserving clear definitions and example sentences).
  - `exceptions`: map of irregular inflected form -> base lemma (e.g. `mice` -> `mouse`, `ran` -> `run`).
- Compress with `node:zlib` gzip to `public/dictionary/wordnet-en.json.gz` (committed or generated before build via `prebuild` / npm script).

### 2. IndexedDB Storage (`src/lib/idb.ts`)
- Bump `DB_VERSION` from `4` to `5` and add two object stores:
  - `dictionaryPack`: stores `{ id: 'wordnet-en', version, entries, exceptions, downloadedAt }`.
  - `dictionaryEntries`: stores cached normalized online results keyed by lowercase word.

### 3. Lookup & Lemmatization (`src/features/dictionary/dictionaryService.ts`)
- Normalize selected text: strip leading/trailing punctuation and smart quotes, check that selection is a single word (`!/\s/.test(cleaned)` and alphabetic/hyphenated).
- Lookup order:
  1. In-memory / IndexedDB `dictionaryEntries` cache (if previously fetched online).
  2. Offline `dictionaryPack` (lazy-load from IndexedDB, or fetch `/dictionary/wordnet-en.json.gz` and unpack with `DecompressionStream('gzip')` on first use).
  3. Local lemma fallback against `dictionaryPack`: check `exceptions`, then common regular suffixes (`-s`, `-es`, `-ies -> -y`, `-ed`, `-ied -> -y`, `-ing`, `-er`, `-est`, `-ly`) so inflected words resolve offline.
  4. Online fallback (`https://api.dictionaryapi.dev/api/v2/entries/en/<word>`) when `navigator.onLine` is true; on hit, save normalized entry (including IPA phonetic, audio URL, meanings, examples) to `dictionaryEntries`.

### 4. Reader & Settings UI
- **Read-only selection support (`PageView.tsx`, `ReflowView.tsx`):** Allow text selection capture even when `canEdit === false`. Pass `canEdit` into `SelectionActionBar` so read-only users see `Define`, `Copy`, and `Dismiss`, while highlight swatches and `Add note` stay hidden unless `canEdit === true`.
- **Manual `Define` trigger (`SelectionActionBar.tsx` + `DictionaryCard.tsx`):**
  - Show a `Define` button in `SelectionActionBar` when the normalized selection is a single word.
  - Clicking `Define` opens a compact definition card above the bar showing the word, matched base form (if lemmatized), IPA + audio play button (when available), source badge (`Offline` / `Cached` / `Online`), parts of speech, definitions, and examples, plus close/dismiss controls.
- **Settings (`SettingsView.tsx`):** Add an "Offline Dictionary" section showing pack status (`Not downloaded` / `Ready`), a button to download/refresh the offline pack proactively, and a button to clear cached dictionary data.

## Left to Implementation & Verification

- Exact WordNet payload trimming thresholds to keep `wordnet-en.json.gz` compact while retaining useful definitions.
- Clean handling of browsers/environments without `DecompressionStream` (if any) and network/offline error states in the card.
- Visual polish matching `SelectionActionBar` (dark surface) and `SettingsView` (warm paper light/dark palette), plus unit tests for word normalization, lemmatization, and lookup fallback order.

