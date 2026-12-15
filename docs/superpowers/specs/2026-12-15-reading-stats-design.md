# Reading Stats (Day / Week / Month) Design

**Date:** 2026-12-15
**Status:** Draft — awaiting approval

## Intent & Why

Readers want to see how much reading they have done over a **Day**, **Week**, or **Month** (time read, pages read, and books opened) directly inside PdfAnnotator, without losing visibility into reading time already accumulated before this feature existed.

## Current State & Constraint

`App.tsx` already tracks active reading time (`totalReadingMs`), page progress (`lastPage`, `furthestPage`, `totalPages`), and `lastOpenedAt` per book in IndexedDB (`readingState` store in `src/lib/idb.ts`), syncing snapshots to Google Drive (`pdf-annotator-reading-state.json` via `src/features/drive/readingSync.ts`). Because `BookReadingState` currently stores only a **per-book lifetime total** (`totalReadingMs`), historical day-by-day breakdowns do not exist prior to this change. Going forward, daily buckets record each calendar day accurately while existing lifetime totals remain visible under an **All time** view/summary.

## Goals, Non-Goals, and Anti-Goals

- **Goals:**
  - Record active reading time (`readingMs`) and distinct pages read per book per local calendar day (`YYYY-MM-DD`).
  - Sync daily activity across devices inside the existing `pdf-annotator-reading-state.json` Drive snapshot.
  - Display a **Stats** tab in `EditorialNavbar` (and mobile nav/FAB) with **Day / Week / Month / All time** views showing:
    - Summary cards: **Time read**, **Pages read**, **Books opened**.
    - Daily bar chart for **Week** (7 days) and **Month** (30 days / current month), and hourly-free clean summary for **Day** / **All time**.
    - Per-book breakdown list for the selected period (clicking a book opens it).
- **Non-Goals:**
  - Hour-by-hour timestamps or raw session logs.
  - Reading goals, streaks, or push reminders (not requested).
  - External analytics or backend storage.
- **Anti-Goals:**
  - Breaking or resetting existing `BookReadingState` records or requiring a new Drive file/request.

## Approaches Considered

1. **Daily per-book `dailyActivity` buckets on `BookReadingState` + existing Drive sync (Chosen)**
   - Add `dailyActivity?: Record<string, { readingMs: number; pages: number[] }>` keyed by local `YYYY-MM-DD` directly on `BookReadingState` in `src/lib/idb.ts` and `src/features/drive/readingSync.ts`.
   - Tradeoff: Zero new IndexedDB schema migration or extra Drive files; bounded payload; deterministic cross-device merge (`max(readingMs)` + union of `pages` per day). No time-of-day breakdown.
2. **Local-only daily buckets in IndexedDB**
   - Same counters stored locally without Drive sync; stats would not travel across devices.
3. **Raw session event log**
   - Unbounded event array and harder multi-device deduplication.

## Decided Design

### 1. Data Model & Sync (`src/lib/idb.ts`, `src/features/drive/readingSync.ts`)
- Extend `BookReadingState` with optional `dailyActivity?: Record<string, DailyBookActivity>` where `DailyBookActivity = { readingMs: number; pages: number[] }`.
- In `src/features/drive/readingSync.ts`:
  - `sanitizeRemoteBook` validates and normalizes `dailyActivity` (`YYYY-MM-DD` keys, non-negative `readingMs`, sorted unique positive integer `pages`), ignoring malformed entries while staying backward-compatible with existing snapshots without `dailyActivity`.
  - `mergeBookStates` merges `dailyActivity` per date using `Math.max(localMs, remoteMs)` and sorted unique union of `pages`, marking `dirty` when local has newer daily time or extra pages.

### 2. Recording Daily Activity (`src/App.tsx`, `src/lib/readingStats.ts`)
- Add local-date key helper `toLocalDateKey(timestampMs)` (`YYYY-MM-DD` in user's local timezone) and aggregation helpers in `src/lib/readingStats.ts`.
- In `App.tsx`:
  - On each active 1s reading tick (`visibilityState === 'visible'` and activity within 60s), increment both `current.totalReadingMs += delta` and `current.dailyActivity[today].readingMs += delta`, and ensure `current.lastPage` is recorded in `current.dailyActivity[today].pages`.
  - On `handleReaderProgressChange`, record `clampedPage` in `current.dailyActivity[today].pages` when reading a page.
  - Handle midnight rollover naturally by computing `toLocalDateKey(now)` on each tick/page event.

### 3. Stats Aggregation & UI (`src/lib/readingStats.ts`, `src/features/stats/ReadingStatsView.tsx`, `EditorialNavbar.tsx`, `App.tsx`)
- **Pure aggregation (`computeReadingStats(readingStates, booksById, period, nowMs)`):**
  - `day`: today (`YYYY-MM-DD`) totals + per-book list.
  - `week`: rolling last 7 days (or Mon–Sun / 7-day series ending today — 7 labeled daily bars) + totals + per-book list.
  - `month`: last 30 days (30 daily bars) + totals + per-book list.
  - `all`: sums existing `totalReadingMs`, `furthestPage` / pages, and opened books across `readingStates` so previously recorded reading time is immediately visible.
- **Navigation (`EditorialNavbar.tsx`, `EditorialLibraryView.tsx`, `App.tsx`):**
  - Add `'stats'` to `LibraryTab` (`Library | Highlights | Collections | Stats`) in both desktop navbar and mobile drawer so users can open Stats from the main header (with `MobileFabMenu` / reader exit returning cleanly).
  - Match the existing warm editorial paper light/dark palette (`#F6F1E8` / `#FDFBF7` / `#B4532A` / `#2B2118` and dark `#1A1612` / `#241E18` / `#F3ECE2`).

## Left to Implementation & Verification

- Exact bar chart SVG/CSS layout (accessible tooltips/labels, responsive on mobile down to 320px).
- Unit tests via `node --test` covering `toLocalDateKey`, midnight rollover aggregation, Day/Week/Month/All-time totals, empty states, and `readingSync` `dailyActivity` sanitization & merging.

