# Offline-Capable In-Reader Dictionary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a hybrid offline-first English word dictionary triggered by a `Define` button in the reader selection bar across Page view and Reflow view, including read-only PDFs.

**Architecture:** A build script compiles MIT-licensed `wordnet-db` into a single gzipped JSON asset (`public/dictionary/wordnet-en.json.gz`). In the browser, `dictionaryService` checks IndexedDB (`idb.ts`) cached online entries first, then lazy-loads and caches the compressed WordNet pack with irregular/suffix lemmatization, and falls back to `dictionaryapi.dev` when online. `SelectionActionBar` gains a `Define` trigger and `DictionaryCard` popover, enabled for both editable and read-only PDFs, while `SettingsView` exposes offline pack download and cache status controls.

**Tech Stack:** React 19, TypeScript, Vite 8, `idb`, `wordnet-db` (devDependency), `node:zlib` + `DecompressionStream('gzip')`, `node:test`.

**Spec:** [docs/superpowers/specs/2026-12-12-offline-dictionary-design.md](../specs/2026-12-12-offline-dictionary-design.md)

## Global Constraints

- Pure client-side React/Vite SPA; no backend server or proxy.
- Single compressed offline dictionary asset under `public/dictionary/wordnet-en.json.gz` (no main JS bundle bloat).
- IndexedDB schema in `src/lib/idb.ts` bumped from `DB_VERSION = 4` to `DB_VERSION = 5`.
- Manual `Define` button trigger in `SelectionActionBar` (no auto-popup on selection).
- Dictionary lookup and `Copy` must work on read-only PDFs (`canEdit === false`) while keeping highlight/note creation blocked.
- Online fallback uses `https://api.dictionaryapi.dev/api/v2/entries/en/<word>` only when `navigator.onLine` is true.

## Review Focus

- **Punctuation, smart quotes, or multi-word selections:** `"serendipity,"` and `“running”` must normalize to single words while `"hello world"` or `"1234"` must return `null` and hide `Define` (tested in Task 2).
- **Inflected and irregular words offline:** `"mice"`, `"ran"`, `"studies"`, `"running"`, and `"boxes"` must resolve via `exceptions` / suffix rules to base lemmas in `wordnet-en` without network access (tested in Task 2 & Task 3).
- **Failed offline pack fetch when online:** If fetching `/dictionary/wordnet-en.json.gz` fails while online, `lookupWord` must still fall back to `dictionaryapi.dev` instead of throwing (tested in Task 3).
- **Non-200 / malformed API response or offline miss:** Missing words offline must return `{ status: 'offline_unavailable' }` or `{ status: 'not_found' }` cleanly and never write failed responses to IndexedDB (tested in Task 3).
- **Read-only PDF (`canEdit === false`) guards:** `SelectionActionBar` must render `Define` and `Copy` without highlight swatches or `Add note`, and `openNoteIfSelected()` in `PageView`/`ReflowView` must return `false` when `!canEdit` (tested in Task 5).

---

### Task 1: WordNet Build Script & Static Gzip Pack

**Files:**
- Modify: `package.json`
- Create: `scripts/wordnetParser.mjs`
- Create: `scripts/build-dictionary.mjs`
- Create (generated): `public/dictionary/wordnet-en.json.gz`
- Test: `tests/wordnetParser.test.mjs`

**Interfaces:**
- Produces `scripts/wordnetParser.mjs`:
  - `parseDataLine(line: string, pos: 'noun' | 'verb' | 'adj' | 'adv'): { words: string[]; pos: string; def: string; ex?: string } | null`
  - `parseExceptionLines(text: string): Record<string, string>`
  - `buildWordnetPayload(dirPath: string): { version: 1; entries: Record<string, Array<{ pos: string; def: string; ex?: string }>>; exceptions: Record<string, string> }`

- [ ] **Step 1: Write failing tests for WordNet data & exception line parsing**

Create `tests/wordnetParser.test.mjs` using `node:test` and `node:assert/strict` testing:
- `parseDataLine` parses a standard WordNet `data.noun` line (`00001740 03 n 01 entity 0 ... | that which is perceived or known ... ; "sample example"`), replacing `_` with space, splitting gloss definition vs quoted example, and returning `null` for license header lines starting with spaces.
- `parseExceptionLines` parses `"mice mouse\nfeet foot\n"` into `{ mice: 'mouse', feet: 'foot' }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/wordnetParser.test.mjs`
Expected: FAIL (`Cannot find module '../scripts/wordnetParser.mjs'`).

- [ ] **Step 3: Install `wordnet-db` devDependency and implement `scripts/wordnetParser.mjs` + `scripts/build-dictionary.mjs`**

Run `npm install -D wordnet-db`.
Implement `parseDataLine`, `parseExceptionLines`, and `buildWordnetPayload` in `scripts/wordnetParser.mjs`:
- Read `data.{noun,verb,adj,adv}` and `{noun,verb,adj,adv}.exc` from `dirPath`.
- Filter out multi-word entries containing spaces/underscores if >2 tokens or keep clean single/hyphenated headwords normalized to lowercase; cap per-word senses to at most 6 entries across POS and keep `def` + first short `ex` (if present) to keep gzip size around 4–6 MB.
Implement `scripts/build-dictionary.mjs` to locate `wordnet-db` (`import { createRequire } from 'node:module'`), call `buildWordnetPayload`, gzip with `zlib.gzipSync(..., { level: 9 })`, and write `public/dictionary/wordnet-en.json.gz`.
Add `"build:dictionary": "node scripts/build-dictionary.mjs"` and `"test": "node --test tests/*.test.*"` to `package.json`.

- [ ] **Step 4: Run tests and generate `public/dictionary/wordnet-en.json.gz`**

Run: `node --test tests/wordnetParser.test.mjs && npm run build:dictionary && ls -lh public/dictionary/wordnet-en.json.gz`
Expected: Test passes and `public/dictionary/wordnet-en.json.gz` is created (~3–7 MB).

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json scripts/wordnetParser.mjs scripts/build-dictionary.mjs tests/wordnetParser.test.mjs public/dictionary/wordnet-en.json.gz
git commit -m "feat: add build script and compressed WordNet dictionary asset"
```

---

### Task 2: Dictionary Types & Word Normalization / Lemmatizer

**Files:**
- Create: `src/features/dictionary/types.ts`
- Create: `src/features/dictionary/lemmatizer.ts`
- Test: `tests/lemmatizer.test.ts`

**Interfaces:**
- Produces `src/features/dictionary/types.ts`:
  - `DictionarySource = 'offline' | 'cached' | 'online'`
  - `DictionarySense = { pos: string; def: string; ex?: string; synonyms?: string[] }`
  - `DictionaryEntry = { word: string; matchedLemma?: string; phonetic?: string; audioUrl?: string; meanings: DictionarySense[]; source: DictionarySource; cachedAt?: number }`
  - `WordNetCompactSense = { pos: string; def: string; ex?: string }`
  - `WordNetPack = { id: 'wordnet-en'; version: number; entries: Record<string, WordNetCompactSense[]>; exceptions: Record<string, string>; downloadedAt: number }`
  - `DictionaryLookupResult = { status: 'found'; entry: DictionaryEntry } | { status: 'not_found'; word: string } | { status: 'offline_unavailable'; word: string }`
  - `DictionaryPackStatus = { downloaded: boolean; wordCount: number; downloadedAt: number | null }`
- Produces `src/features/dictionary/lemmatizer.ts`:
  - `normalizeLookupWord(raw: string): string | null`
  - `generateLemmaCandidates(word: string, exceptions: Record<string, string>): string[]`

- [ ] **Step 1: Write failing tests for normalization and lemmatization**

Create `tests/lemmatizer.test.ts` asserting:
- `normalizeLookupWord('  “Serendipity,”  ') === 'serendipity'`
- `normalizeLookupWord("don't")` / `normalizeLookupWord('well-known')` handles apostrophe/hyphen single words cleanly
- `normalizeLookupWord('hello world') === null` and `normalizeLookupWord('12345') === null` and `normalizeLookupWord('---') === null`
- `generateLemmaCandidates('mice', { mice: 'mouse' })` includes `'mouse'` before suffix rules
- `generateLemmaCandidates('studies', {})` includes `'study'`
- `generateLemmaCandidates('running', {})` includes `'run'` (doubled consonant after `-ing`) and `'runn'`
- `generateLemmaCandidates('walked', {})` includes `'walk'` and `'walke'`
- `generateLemmaCandidates('boxes', {})` includes `'box'`

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/lemmatizer.test.ts`
Expected: FAIL (`Cannot find module '../src/features/dictionary/lemmatizer.ts'`).

- [ ] **Step 3: Create `src/features/dictionary/types.ts` and `src/features/dictionary/lemmatizer.ts`**

- Implement `normalizeLookupWord`: trim whitespace, strip leading/trailing non-letter characters (smart quotes, punctuation), collapse internal apostrophe possessives (`'s` / `’s` -> base) if trailing, require `!/\s/.test(cleaned)` and `/[a-z]/i.test(cleaned)` and only `[a-z'-]` characters, return lowercase string or `null`.
- Implement `generateLemmaCandidates`: return ordered deduplicated list starting with `[word]`, `exceptions[word]`, and suffix transformations (`-ies -> -y`, `-es -> ''`, `-s -> ''`, `-ied -> -y`, `-ed -> '' / -e` + doubled consonant drop, `-ing -> '' / -e` + doubled consonant drop, `-er`, `-est`, `-ly`).

- [ ] **Step 4: Run test and typecheck**

Run: `node --test tests/lemmatizer.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/dictionary/types.ts src/features/dictionary/lemmatizer.ts tests/lemmatizer.test.ts
git commit -m "feat: add dictionary types, word normalization, and lemmatizer"
```

---

### Task 3: IndexedDB Schema Upgrade & Hybrid Dictionary Service

**Files:**
- Modify: `src/lib/idb.ts:57-118` (and append dictionary store helpers)
- Create: `src/features/dictionary/dictionaryService.ts`
- Test: `tests/dictionaryService.test.ts`

**Interfaces:**
- Consumes: `src/features/dictionary/types.ts`, `src/features/dictionary/lemmatizer.ts`
- Produces `src/lib/idb.ts`:
  - `getDictionaryPack(): Promise<WordNetPack | undefined>`
  - `putDictionaryPack(pack: WordNetPack): Promise<void>`
  - `clearDictionaryPack(): Promise<void>`
  - `getCachedDictionaryEntry(word: string): Promise<DictionaryEntry | undefined>`
  - `putCachedDictionaryEntry(entry: DictionaryEntry): Promise<void>`
  - `clearCachedDictionaryEntries(): Promise<void>`
- Produces `src/features/dictionary/dictionaryService.ts`:
  - `parseFreeDictionaryResponse(json: unknown, requestedWord: string): DictionaryEntry | null`
  - `lookupWordWithDeps(word: string, deps: DictionaryServiceDeps): Promise<DictionaryLookupResult>`
  - `lookupWord(rawText: string): Promise<DictionaryLookupResult>`
  - `downloadOfflineDictionary(): Promise<DictionaryPackStatus>`
  - `getOfflineDictionaryStatus(): Promise<DictionaryPackStatus>`
  - `clearOfflineDictionaryData(): Promise<void>`

- [ ] **Step 1: Write failing unit tests for hybrid lookup order & API parsing**

Create `tests/dictionaryService.test.ts` testing `parseFreeDictionaryResponse` and `lookupWordWithDeps` with injected mock deps:
- Cache hit in `getCachedEntry` returns `{ status: 'found', entry: { ..., source: 'cached' } }` without fetching pack or network.
- Offline WordNet pack hit (including inflected `"studies"` -> `"study"`) returns `{ status: 'found', entry: { word: 'studies', matchedLemma: 'study', source: 'offline', ... } }` without calling online API.
- Word missing in offline pack when `isOnline() === true` calls `fetchOnline`, saves result with `putCachedEntry`, and returns `{ status: 'found', entry: { ..., source: 'online' } }`.
- Word missing in offline pack when `isOnline() === false` returns `{ status: 'offline_unavailable', word }` and does NOT call `putCachedEntry`.
- Offline pack fetch failure when `isOnline() === true` still falls through to `fetchOnline` and succeeds cleanly.
- `parseFreeDictionaryResponse` handles valid `dictionaryapi.dev` JSON (protocol-relative `//ssl.gstatic.com/...` audio URL normalized to `https://...`, phonetics, meanings) and returns `null` on empty/error payloads.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/dictionaryService.test.ts`
Expected: FAIL (`Cannot find module '../src/features/dictionary/dictionaryService.ts'`).

- [ ] **Step 3: Upgrade `src/lib/idb.ts` and implement `src/features/dictionary/dictionaryService.ts`**

- In `src/lib/idb.ts`, bump `DB_VERSION` to `5`, add `dictionaryPack` (`keyPath: 'id'`) and `dictionaryEntries` (`keyPath: 'word'`) in `upgrade(db)` guarded by `!db.objectStoreNames.contains(...)`, and export the 6 helpers.
- In `src/features/dictionary/dictionaryService.ts`:
  - Deduplicate concurrent pack downloads with an in-flight promise and keep the unpacked `WordNetPack` in module memory after first load.
  - Fetch `${BASE_URL}dictionary/wordnet-en.json.gz`, decompress via `new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json()` (checking `'DecompressionStream' in globalThis`), persist via `putDictionaryPack`.
  - Normalize `dictionaryapi.dev` audio URLs starting with `//` to `https://`.

- [ ] **Step 4: Run tests and typecheck**

Run: `node --test tests/dictionaryService.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/idb.ts src/features/dictionary/dictionaryService.ts tests/dictionaryService.test.ts
git commit -m "feat: add IndexedDB dictionary stores and hybrid lookup service"
```

---

### Task 4: Dictionary Card & `SelectionActionBar` Integration

**Files:**
- Create: `src/features/dictionary/DictionaryCard.tsx`
- Modify: `src/features/annotations/SelectionActionBar.tsx:11-289`

**Interfaces:**
- Consumes: `src/features/dictionary/types.ts`, `src/features/dictionary/dictionaryService.ts`, `src/features/dictionary/lemmatizer.ts`
- Produces:
  - `DictionaryCard({ word, result, isLoading, error, onClose }: DictionaryCardProps)`
  - Updated `SelectionActionBarProps` adding `canEdit?: boolean` (defaults to `true`).

- [ ] **Step 1: Create `src/features/dictionary/DictionaryCard.tsx`**

Render a compact dark-surface card (`bg-[#1C2129]/95`, `border-[#232831]`, `text-[#E6E9EE]`) matching `SelectionActionBar`:
- Header: queried word, optional `base: <matchedLemma>` label, IPA phonetic + play audio button (`new Audio(audioUrl).play()`, guarded against playback rejection), source badge (`Offline` / `Cached` / `Online`), and close button.
- Body: scrollable (`max-h-56 overflow-y-auto`) list of meanings grouped by `partOfSpeech` (`pos`), numbered definitions, and italicized examples when present; clean empty/error states for loading, `not_found`, and `offline_unavailable`.

- [ ] **Step 2: Update `src/features/annotations/SelectionActionBar.tsx`**

- Accept `canEdit = true` in `SelectionActionBarProps`.
- Guard `openNoteNonce` effect and comment action with `if (canEdit)`.
- Compute `lookupWordTarget = normalizeLookupWord(quote)` from `pendingAnchor.textAnchor.quote`.
- Reset `dictionaryOpen`, `dictionaryLoading`, `dictionaryResult`, and `dictionaryError` whenever `pendingAnchor` changes or `handleClose` runs.
- Render highlight swatches + `Add note` only when `canEdit` is true; render `Define` button (with book/search icon and `onPointerDown={(e) => e.preventDefault()}`) whenever `lookupWordTarget !== null`; keep `Copy` and `Dismiss` always visible.
- Clicking `Define` toggles `DictionaryCard` above the pill and calls `lookupWord(lookupWordTarget)` if not yet loaded for the current `pendingAnchor`.

- [ ] **Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/features/dictionary/DictionaryCard.tsx src/features/annotations/SelectionActionBar.tsx
git commit -m "feat: add Define trigger and DictionaryCard to SelectionActionBar"
```

---

### Task 5: Enable Read-Only Selection & Add Settings Offline Pack Controls

**Files:**
- Modify: `src/features/dictionary/lemmatizer.ts`
- Modify: `src/features/annotations/SelectionActionBar.tsx`
- Modify: `src/features/pdf/pageView/PageView.tsx:540-544,625,698-707,1003-1016`
- Modify: `src/features/pdf/reflowView/ReflowView.tsx:320-324,343,377-387,650-663`
- Modify: `src/features/settings/SettingsView.tsx`
- Test: `tests/readOnlyGuards.test.ts`

**Interfaces:**
- Consumes: `SelectionActionBar` (`canEdit` prop), `getOfflineDictionaryStatus`, `downloadOfflineDictionary`, `clearOfflineDictionaryData`

- [ ] **Step 1: Write failing test for read-only action visibility logic**

Extract a pure helper `getSelectionBarPermissions(canEdit: boolean, rawQuote: string)` in `src/features/dictionary/lemmatizer.ts` (zero JSX/DOM imports so `node --test` runs directly) returning `{ showEditActions: boolean; lookupWord: string | null }` and write `tests/readOnlyGuards.test.ts` verifying:
- `canEdit = false`, single word `"ephemeral"` -> `{ showEditActions: false, lookupWord: 'ephemeral' }`
- `canEdit = false`, multi-word `"hello world"` -> `{ showEditActions: false, lookupWord: null }`
- `canEdit = true`, single word `"ephemeral"` -> `{ showEditActions: true, lookupWord: 'ephemeral' }`

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/readOnlyGuards.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `getSelectionBarPermissions` and update `SelectionActionBar.tsx`, `PageView.tsx`, `ReflowView.tsx`, and `SettingsView.tsx`**

- Add `getSelectionBarPermissions(canEdit, rawQuote)` in `src/features/dictionary/lemmatizer.ts` and call it inside `SelectionActionBar.tsx`.
- In `PageView.tsx` and `ReflowView.tsx`:
  - Remove `!canEdit` early return in `resolveCurrentSelection` so text selection works on read-only PDFs.
  - Add `if (!canEdit) return false;` at the top of `openNoteIfSelected` in `useImperativeHandle` (and include `canEdit` in its deps).
  - Keep `if (!targetAnchor || !canEdit) return;` in `commitAnnotation`.
  - Render `<SelectionActionBar canEdit={canEdit} ... />` unconditionally (no `{canEdit && ...}` wrapper).
- In `SettingsView.tsx`:
  - Add an "Offline Dictionary" card matching the existing warm-paper card styling (`rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] ...`), displaying current pack status from `getOfflineDictionaryStatus()`, a "Download Offline Pack" / "Redownload" button calling `downloadOfflineDictionary()`, and a "Clear Cache" button calling `clearOfflineDictionaryData()`.

- [ ] **Step 4: Run all tests, typecheck, and full production build**

Run: `npm test && npm run typecheck && npm run build`
Expected: All `node --test` suites PASS, `tsc --noEmit` PASS, `vite build` succeeds and emits `dist/dictionary/wordnet-en.json.gz`.

- [ ] **Step 5: Commit**

```bash
git add src/features/dictionary/lemmatizer.ts src/features/annotations/SelectionActionBar.tsx src/features/pdf/pageView/PageView.tsx src/features/pdf/reflowView/ReflowView.tsx src/features/settings/SettingsView.tsx tests/readOnlyGuards.test.ts
git commit -m "feat: enable read-only dictionary lookup and Settings offline controls"
```
