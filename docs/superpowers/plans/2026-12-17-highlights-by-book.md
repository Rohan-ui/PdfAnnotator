# Highlights & Notes Grouped by Book Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Organize all highlights and margin notes in the Library **Highlights** tab by book with book filter chips, page-ordered per-book sections, and on-demand Drive sync.

**Architecture:** Extract pure grouping, deduplication, search, and page-sorting logic into `src/features/library/highlightsByBook.ts`. Add an on-demand `syncAllBookSidecarsFromDrive` helper in `src/features/annotations/sidecar.ts` that fetches only missing or updated JSON sidecars from Drive into IndexedDB. Update `EditorialLibraryView.tsx` to render book filter pills, collapsible per-book sections, and a `Sync from Drive` action.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4, IndexedDB (`idb`), Google Drive REST API, `node:test`.

**Spec:** [docs/superpowers/specs/2026-12-17-highlights-by-book-design.md](../specs/2026-12-17-highlights-by-book-design.md)

## Global Constraints

- Works offline from local IndexedDB cache (`listAllCachedSidecars()`); Drive sync runs only when the user clicks `Sync from Drive`.
- Keep all UI inside the existing **Highlights** tab (`activeTab === 'highlights'`) of `EditorialLibraryView.tsx`.
- Match warm editorial paper light/dark palette (`#F6F1E8`, `#FDFBF7`, `#B4532A`, `#2B2118` / `#1A1612`, `#241E18`, `#F3ECE2`).

## Review Focus

- **Stale `selectedBookId` after typing a search query:** If the user selects Book A's filter chip and then searches for text that only exists in Book B, `groupHighlightsByBook` must fall back `activeBookId` to `null` and display Book B's matching results instead of a false empty screen (tested in Task 1).
- **Books with empty sidecars (`annotations: []`) or missing from `bookById`:** Empty sidecar records must not appear as 0-note book groups or filter chips, while cached annotations for an unmapped `pdfFileId` must still display with fallback title and hide broken `Open` buttons (tested in Task 1).
- **Duplicate `(pdfFileId, annotation.id)` entries across cached sidecars:** Deduplication must avoid React duplicate-key warnings and inflated book counts (tested in Task 1).
- **`Sync from Drive` skipping `pdf-annotator-reading-state.json` and unchanged cached files:** Must never parse the reading-state file as a sidecar or re-download files with unchanged `modifiedTime` (tested in Task 2).
- **Page-order sorting inside books & responsive mobile layout:** Notes inside each book must sort by `textAnchor.page` ascending (then `createdAt`), and filter chips + section headers must wrap cleanly down to `320px` width (verified in Task 1 & Task 3).

---

### Task 1: Pure Book-Grouping & Filtering Helper

**Files:**
- Create: `src/features/library/highlightsByBook.ts`
- Test: `tests/highlightsByBook.test.ts`

**Interfaces:**
- Consumes: `src/lib/idb.ts` (`CachedSidecarRecord`), `src/features/drive/types.ts` (`DriveFile`), `src/types/annotation.ts` (`Annotation`)
- Produces `src/features/library/highlightsByBook.ts`:
  - `CachedHighlightItem`
  - `BookHighlightFilter = { pdfFileId: string; bookName: string; count: number }`
  - `BookHighlightGroup = { pdfFileId: string; bookName: string; file?: DriveFile; latestUpdatedAt: string; items: CachedHighlightItem[] }`
  - `GroupedHighlightsResult = { totalCount: number; bookFilters: BookHighlightFilter[]; groups: BookHighlightGroup[]; activeBookId: string | null }`
  - `groupHighlightsByBook(cachedSidecars: CachedSidecarRecord[], bookById: Map<string, DriveFile>, query: string, selectedBookId: string | null): GroupedHighlightsResult`

- [ ] **Step 1: Write failing tests for grouping, page sorting, deduplication, and search + chip fallback**

Create `tests/highlightsByBook.test.ts` using `node:test` and `node:assert/strict` verifying:
- Notes from two books group into separate `BookHighlightGroup`s, with `.pdf` stripped from `bookName`, sorted inside each book by `textAnchor.page` ascending (`p.2`, `p.10`) and `createdAt` tie-break, and groups ordered by `latestUpdatedAt` descending.
- Empty `annotations: []` sidecars are omitted, and duplicate `(pdfFileId, annotation.id)` items are deduplicated.
- Missing `pdfFileId` in `bookById` falls back to `pdfFileId` as `bookName` with `file: undefined`.
- Search `query` filters by book title, quote, comment, and authorLabel, updating `bookFilters` counts accurately.
- When `selectedBookId` points to a book with matches, `groups` contains only that book while `bookFilters` retains all matching books; when `selectedBookId` has no matches under `query`, `activeBookId` resets to `null` and `groups` shows all matching books.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/highlightsByBook.test.ts`
Expected: FAIL (`Cannot find module '../src/features/library/highlightsByBook.ts'`).

- [ ] **Step 3: Implement `src/features/library/highlightsByBook.ts`**

Implement `groupHighlightsByBook` with pure TS (`import type` only for types so `node --test` runs directly).

- [ ] **Step 4: Run test and typecheck**

Run: `node --test tests/highlightsByBook.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/library/highlightsByBook.ts tests/highlightsByBook.test.ts
git commit -m "feat: add book-based highlights grouping and filter helper"
```

---

### Task 2: On-Demand Drive Sidecar Sync Helper

**Files:**
- Create: `src/features/annotations/sidecarSyncFilter.ts`
- Modify: `src/features/annotations/sidecar.ts`
- Test: `tests/sidecarSyncFilter.test.ts`

**Interfaces:**
- Consumes: `src/lib/idb.ts` (`CachedSidecarRecord`, `listAllCachedSidecars`, `putCachedSidecar`), `src/features/drive/types.ts` (`DriveFile`), `src/features/annotations/migrations.ts` (`migrateSidecarFile`), `src/features/drive/readingSync.ts` (`READING_STATE_FILE_NAME`)
- Produces `src/features/annotations/sidecarSyncFilter.ts`:
  - `selectSidecarsToDownload(jsonFiles: DriveFile[], cachedSidecars: CachedSidecarRecord[], readingStateFileName: string): DriveFile[]`
- Produces `src/features/annotations/sidecar.ts`:
  - `syncAllBookSidecarsFromDrive(params: { accessToken: string; allBooks: DriveFile[]; sharedFiles: DriveFile[]; currentUser: UserProfile | null }): Promise<number>`

- [ ] **Step 1: Write failing tests for `selectSidecarsToDownload`**

Create `tests/sidecarSyncFilter.test.ts` verifying:
- `pdf-annotator-reading-state.json` is skipped.
- Files already cached in `cachedSidecars` with matching `sidecarFileId` and identical `modifiedTime` are skipped.
- Uncached `.json` files and cached files with a newer/different `modifiedTime` are returned for download.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/sidecarSyncFilter.test.ts`
Expected: FAIL (`Cannot find module '../src/features/annotations/sidecarSyncFilter.ts'`).

- [ ] **Step 3: Implement `sidecarSyncFilter.ts` and `syncAllBookSidecarsFromDrive` in `sidecar.ts`**

- Implement `selectSidecarsToDownload` in `src/features/annotations/sidecarSyncFilter.ts`.
- Add `syncAllBookSidecarsFromDrive` in `src/features/annotations/sidecar.ts`:
  - List JSON files (`q: "mimeType = 'application/json' and trashed = false"`, `pageSize: 100`), filter with `selectSidecarsToDownload`, download + `migrateSidecarFile`, resolve `pdfFileId` (or match `<book>.annotations.json` in `allBooks`), and persist via `putCachedSidecar`.
  - For any `sharedFiles` without cached sidecars after that pass, call `loadAllSidecarsForPdf`.
  - Return the count of sidecars updated/loaded.

- [ ] **Step 4: Run tests and typecheck**

Run: `node --test tests/sidecarSyncFilter.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/annotations/sidecarSyncFilter.ts src/features/annotations/sidecar.ts tests/sidecarSyncFilter.test.ts
git commit -m "feat: add on-demand Drive sidecar sync for library highlights"
```

---

### Task 3: Render Book-Grouped Highlights, Filter Chips & Sync in `EditorialLibraryView`

**Files:**
- Modify: `src/features/library/EditorialLibraryView.tsx:1-256,397-475`

**Interfaces:**
- Consumes: `groupHighlightsByBook` (`src/features/library/highlightsByBook.ts`), `syncAllBookSidecarsFromDrive` (`src/features/annotations/sidecar.ts`), `useAuth` (`src/features/auth/useAuth.ts`)

- [ ] **Step 1: Update `EditorialLibraryView.tsx` state and grouping**

- Replace `allHighlights` / `matchingHighlights` with `groupHighlightsByBook(cachedSidecars, bookById, normalizedQuery, selectedHighlightBookId)`.
- Track `selectedHighlightBookId: string | null`, `collapsedBookIds: Set<string>`, and `isSyncingHighlights: boolean`.
- Add `handleSyncHighlights` calling `syncAllBookSidecarsFromDrive({ accessToken, allBooks, sharedFiles, currentUser: user })`, then reloading `listAllCachedSidecars()`.

- [ ] **Step 2: Render book filter chips, collapsible book sections, and `Sync from Drive` button**

- Header: show `${groupedHighlights.totalCount} ${...} across ${groupedHighlights.bookFilters.length} ${...}` and `Sync from Drive` button.
- Filter chip row (`role="group"` `aria-label="Filter notes by book"`): `All books (${groupedHighlights.totalCount})` + per-book chips (`${f.bookName} (${f.count})`) using `aria-pressed`.
- Book sections: header with collapse/expand button (`aria-expanded={!isCollapsed}`), book title, note count badge, and `Open book →` button (`onOpenBook(group.file)`), followed by the responsive 2-column grid of page-sorted note cards (`p.${item.annotation.textAnchor.page}`, quote, comment, author, `Open p.${...} →`).
- Also update the `"Matching Notes"` search section at the bottom of the Library tab (`lines 866-908`) to derive from `groupedHighlights` or keep consistent cleanly without breaking `Library` search! (Check `matchingHighlights` usage on lines 866-872 so TypeScript has zero broken references.)

- [ ] **Step 3: Run full test suite, typecheck, and production build**

Run: `npm test && npm run typecheck && npm run build`
Expected: All tests PASS, `tsc --noEmit` PASS, `vite build` succeeds.

- [ ] **Step 4: Commit**

```bash
git add src/features/library/EditorialLibraryView.tsx
git commit -m "feat: group Highlights tab notes by book with filter chips and Drive sync"
```

