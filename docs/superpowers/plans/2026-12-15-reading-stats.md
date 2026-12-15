# Reading Stats (Day / Week / Month) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record daily per-book reading time and pages read in IndexedDB + Google Drive sync, and display Day / Week / Month / All time reading stats in a new `Stats` tab.

**Architecture:** Extend `BookReadingState` (`src/lib/idb.ts`) with optional `dailyActivity` buckets keyed by local calendar date (`YYYY-MM-DD`). Pure helpers in `src/lib/readingStats.ts` record ticks/pages and aggregate Day, Week (7 days), Month (30 days), and All-time metrics; `src/features/drive/readingMerge.ts` handles backward-compatible sanitization and cross-device merging for `readingSync.ts`; `ReadingStatsView.tsx` renders the UI inside `EditorialLibraryView` via `EditorialNavbar`.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4, `idb`, Google Drive REST JSON snapshot, `node:test`.

**Spec:** [docs/superpowers/specs/2026-12-15-reading-stats-design.md](../specs/2026-12-15-reading-stats-design.md)

## Global Constraints

- Zero new IndexedDB schema migration (`BookReadingState` keeps `dailyActivity` optional inside existing `readingState` store).
- Zero new Google Drive files or API requests (sync inside existing `pdf-annotator-reading-state.json`).
- Use local calendar dates (`YYYY-MM-DD`) so "today", "week", and "month" match the user's clock, not UTC midnight.
- Preserve existing lifetime `totalReadingMs` and `furthestPage` values under the `All time` view and when reopening previously read books.
- Match existing warm editorial paper light/dark palette (`#F6F1E8`, `#FDFBF7`, `#B4532A`, `#2B2118` / `#1A1612`, `#241E18`, `#F3ECE2`).

## Review Focus

- **Midnight rollover during an active reading session:** Ticking across `23:59` -> `00:00` local time must credit post-midnight seconds and pages to the new date key without splitting/corrupting the prior day (tested in Task 1).
- **Reopening a previously read book wipes or loses `dailyActivity`:** `openBookInternal` in `App.tsx` must clone/preserve `savedReading.dailyActivity` onto `initialReading` (tested via `preserveDailyActivityOnOpen` in Task 1 & Task 3).
- **Legacy Drive snapshots without `dailyActivity` or malformed remote `dailyActivity`:** `sanitizeRemoteBook` must keep valid legacy books intact and discard negative/NaN `readingMs`, invalid date keys, or non-positive/duplicate `pages` (tested in Task 2).
- **Empty periods and books missing from `booksById` (e.g., removed shared PDF):** `computeReadingStats` must render `0m / 0 pages / 0 books` cleanly without NaN and still count reading stats or show a fallback title if a book file was deleted/unshared (tested in Task 1).
- **Responsive bar chart & mobile navigation down to 320px:** `Stats` tab must be reachable from both desktop nav and mobile drawer in `EditorialNavbar`, and 30-day Month bars must fit without horizontal page overflow (tested/verified in Task 4).

---

### Task 1: Daily Activity Model, Recording Helpers & Stats Aggregation

**Files:**
- Modify: `src/lib/idb.ts:43-59`
- Modify: `src/lib/readingStats.ts`
- Test: `tests/readingStats.test.ts`

**Interfaces:**
- Produces `src/lib/idb.ts`:
  - `DailyBookActivity = { readingMs: number; pages: number[] }`
  - `BookReadingState` extended with `dailyActivity?: Record<string, DailyBookActivity>`
- Produces `src/lib/readingStats.ts`:
  - `ReadingStatsPeriod = 'day' | 'week' | 'month' | 'all'`
  - `DailyStatsBucket = { date: string; label: string; readingMs: number; pagesCount: number }`
  - `BookStatsSummary = { fileId: string; title: string; readingMs: number; pagesCount: number; lastReadAt: number }`
  - `ReadingStatsSummary = { period: ReadingStatsPeriod; totalReadingMs: number; pagesReadCount: number; booksOpenedCount: number; dailyBuckets: DailyStatsBucket[]; bookBreakdown: BookStatsSummary[] }`
  - `toLocalDateKey(timestampMs: number): string`
  - `cloneDailyActivity(activity?: Record<string, DailyBookActivity>): Record<string, DailyBookActivity> | undefined`
  - `applyReadingTick(state: BookReadingState, deltaMs: number, activePage: number, nowMs: number): void`
  - `applyPageVisit(state: BookReadingState, page: number, nowMs: number): void`
  - `computeReadingStats(readingStates: Map<string, BookReadingState>, booksById: Map<string, { id: string; name: string }>, period: ReadingStatsPeriod, nowMs?: number): ReadingStatsSummary`

- [ ] **Step 1: Write failing tests for date keys, recording, midnight rollover, and aggregation**

Create `tests/readingStats.test.ts` using `node:test` and `node:assert/strict` testing:
- `toLocalDateKey` formats local year/month/day with zero padding (`YYYY-MM-DD`).
- `applyReadingTick` across two local dates (e.g., `2026-12-14 23:59:50` and `2026-12-15 00:00:05`) separates `readingMs` and deduplicated `pages` into distinct date keys; `applyPageVisit` ignores invalid/non-positive pages and avoids duplicates.
- `computeReadingStats` for `'day'` sums only today's `readingMs`, distinct pages per book today, and books with activity today.
- `computeReadingStats` for `'week'` returns 7 `dailyBuckets` ending today and sums only the last 7 days (excluding day -8).
- `computeReadingStats` for `'month'` returns 30 `dailyBuckets` ending today and sums only the last 30 days.
- `computeReadingStats` for `'all'` falls back to `totalReadingMs` and `furthestPage` for legacy books without `dailyActivity`, handles empty maps (`0` totals), and uses `'Untitled PDF'` fallback when `fileId` is absent from `booksById`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/readingStats.test.ts`
Expected: FAIL (`toLocalDateKey` / `computeReadingStats` not exported).

- [ ] **Step 3: Extend `BookReadingState` in `src/lib/idb.ts` and implement helpers in `src/lib/readingStats.ts`**

- Add `DailyBookActivity` and `dailyActivity?: Record<string, DailyBookActivity>` to `BookReadingState` in `src/lib/idb.ts`.
- Implement `toLocalDateKey`, `cloneDailyActivity`, `applyReadingTick`, `applyPageVisit`, and `computeReadingStats` in `src/lib/readingStats.ts` using `Object.create(null)` / `Object.hasOwn` safely when indexing date strings.

- [ ] **Step 4: Run test suite and typecheck**

Run: `node --test tests/readingStats.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/idb.ts src/lib/readingStats.ts tests/readingStats.test.ts
git commit -m "feat: add daily reading activity types and stats aggregation"
```

---

### Task 2: Drive Sync Sanitization and Merging for `dailyActivity`

**Files:**
- Create: `src/features/drive/readingMerge.ts`
- Modify: `src/features/drive/readingSync.ts:1-103`
- Test: `tests/readingSync.test.ts`

**Interfaces:**
- Consumes: `src/lib/idb.ts` (`BookReadingState`, `DailyBookActivity`)
- Produces `src/features/drive/readingMerge.ts`:
  - `sanitizeRemoteBook(fileId: string, raw: unknown): Omit<BookReadingState, 'dirty'> | null`
  - `mergeBookStates(local: BookReadingState | undefined, remote: Omit<BookReadingState, 'dirty'> | undefined): BookReadingState | null`
  - `areDailyActivitiesEqual(a?: Record<string, DailyBookActivity>, b?: Record<string, DailyBookActivity>): boolean`

- [ ] **Step 1: Write failing tests for `dailyActivity` sanitization and cross-device merge**

Create `tests/readingSync.test.ts` testing:
- `sanitizeRemoteBook` preserves legacy remote books lacking `dailyActivity` (`dailyActivity` undefined).
- `sanitizeRemoteBook` accepts valid `YYYY-MM-DD` buckets, deduplicates/sorts positive integer `pages`, and drops malformed date keys (`"not-a-date"`), negative `readingMs`, or `0`/NaN pages.
- `mergeBookStates` merges two devices' `dailyActivity` for the same date via `Math.max(localMs, remoteMs)` and sorted union of `pages`, keeps non-overlapping dates from both devices, and sets `dirty: true` when local has greater daily `readingMs` or extra pages even if `local.updatedAt <= remote.updatedAt`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/readingSync.test.ts`
Expected: FAIL (`Cannot find module '../src/features/drive/readingMerge.ts'`).

- [ ] **Step 3: Create `src/features/drive/readingMerge.ts` and wire into `src/features/drive/readingSync.ts`**

- Move/implement `sanitizeRemoteBook` and `mergeBookStates` with `dailyActivity` support + `areDailyActivitiesEqual` in `src/features/drive/readingMerge.ts` (zero React/DOM/extensionless imports so `node --test` runs directly).
- Import `sanitizeRemoteBook`, `mergeBookStates`, and `areDailyActivitiesEqual` in `src/features/drive/readingSync.ts`, and include `!areDailyActivitiesEqual(merged.dailyActivity, local.dailyActivity)` in the `pullAndMergeReadingStatesFromDrive` persistence check (`line 244-252`) and `!areDailyActivitiesEqual(current.dailyActivity, pushed.dailyActivity)` in `clearDirtyFlagsIfUnchanged`.

- [ ] **Step 4: Run tests and typecheck**

Run: `node --test tests/readingSync.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/drive/readingMerge.ts src/features/drive/readingSync.ts tests/readingSync.test.ts
git commit -m "feat: sync daily reading activity across devices via Drive"
```

---

### Task 3: Record Daily Activity in `App.tsx`

**Files:**
- Modify: `src/App.tsx:22-30,334-362,568-585,705-734`

**Interfaces:**
- Consumes: `src/lib/readingStats.ts` (`applyReadingTick`, `applyPageVisit`, `cloneDailyActivity`)

- [ ] **Step 1: Update `src/App.tsx` timer tick, progress change, and book open**

- Import `applyPageVisit`, `applyReadingTick`, and `cloneDailyActivity` from `./lib/readingStats`.
- In `openBookInternal` (`lines 570-583`), set `dailyActivity: cloneDailyActivity(savedReading?.dailyActivity)` on `initialReading` (and record `applyPageVisit`? Wait for active tick or page change — `applyReadingTick` records `lastPage` on the first 1s active tick so quick accidental opens don't inflate pages read, while `handleReaderProgressChange` records explicit page turns).
- In the 1s active reading timer (`lines 349-355`), call `applyReadingTick(current, delta, current.lastPage, now)` instead of only `current.totalReadingMs += delta`.
- In `handleReaderProgressChange` (`lines 716-720`), call `applyPageVisit(current, clampedPage, Date.now())`.

- [ ] **Step 2: Run full test suite and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/App.tsx
git commit -m "feat: record daily reading time and visited pages in reader"
```

---

### Task 4: Build `ReadingStatsView` and Add `Stats` Tab

**Files:**
- Create: `src/features/stats/ReadingStatsView.tsx`
- Modify: `src/features/library/EditorialNavbar.tsx:8,48-53`
- Modify: `src/features/library/EditorialLibraryView.tsx`

**Interfaces:**
- Consumes: `src/lib/readingStats.ts` (`computeReadingStats`, `formatReadingDuration`, `formatRelativeTime`, `ReadingStatsPeriod`), `src/lib/idb.ts` (`BookReadingState`), `src/features/drive/types.ts` (`DriveFile`)
- Produces: `ReadingStatsView({ readingStates, allBooks, onOpenBook }: ReadingStatsViewProps)`, `LibraryTab = 'library' | 'highlights' | 'collections' | 'stats'`

- [ ] **Step 1: Update `EditorialNavbar.tsx` to include `Stats` tab**

Extend `LibraryTab` with `'stats'` and add `{ id: 'stats', label: 'Stats' }` to `navItems` (automatically surfaces in both desktop primary nav and mobile menu drawer).

- [ ] **Step 2: Create `src/features/stats/ReadingStatsView.tsx`**

Implement responsive editorial-styled stats view:
- Header with title `"Reading Stats"` and `Day | Week | Month | All time` segmented switcher (`role="tablist"` / `aria-pressed` buttons).
- Three summary cards: **Time read** (`formatReadingDuration(totalReadingMs)`), **Pages read**, **Books opened**.
- Daily activity bar chart for `week` (7 labeled bars, e.g. `Mon`–`Sun` / short date) and `month` (30 compact bars with accessible `title` + `aria-label` showing date, duration, and pages, fitting cleanly down to `320px` width without horizontal page overflow).
- Book breakdown list for the selected period showing book title, reading duration, pages read, and an `Open` action when the book exists in `allBooks`.
- Helpful empty state (`"No reading recorded for this period yet — open a book to start tracking."`) plus a subtle note on `Day / Week / Month` views if `totalAllTimeMs > 0 && summary.totalReadingMs === 0` pointing to `All time`.

- [ ] **Step 3: Wire `ReadingStatsView` into `src/features/library/EditorialLibraryView.tsx`**

Render `<ReadingStatsView readingStates={readingStates} allBooks={allBooks} onOpenBook={(file) => onOpenBook(file)} />` when `activeTab === 'stats'` (check `activeTab === 'library'` / `activeTab === 'highlights'` / `activeTab === 'collections'` sections so folder/hero/search chrome stays scoped cleanly).

- [ ] **Step 4: Run full test suite, typecheck, and production build**

Run: `npm test && npm run typecheck && npm run build`
Expected: All `node --test` suites PASS, `tsc --noEmit` PASS, `vite build` succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/features/stats/ReadingStatsView.tsx src/features/library/EditorialNavbar.tsx src/features/library/EditorialLibraryView.tsx
git commit -m "feat: add Stats tab with Day, Week, Month, and All time reading views"
```

