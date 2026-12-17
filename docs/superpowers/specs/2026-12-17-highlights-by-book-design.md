# Highlights & Notes Grouped by Book Design

**Date:** 2026-12-17
**Status:** Draft — awaiting approval

## Intent & Why

Users want to browse all highlights and margin notes inside the **Highlights** tab organized by book rather than mixed together in a single flat timestamp feed.

## Current State

In `src/features/library/EditorialLibraryView.tsx`, `activeTab === 'highlights'` reads `listAllCachedSidecars()` from IndexedDB (`src/lib/idb.ts`), flattens every annotation across all books into `allHighlights`, and renders a single timestamp-sorted card grid.

## Goals, Non-Goals, and Anti-Goals

- **Goals:**
  - Group highlights and margin notes under per-book sections inside the **Highlights** tab.
  - Provide a top row of book filter chips (`All books (N)` plus one chip per book with its count) for single-click filtering.
  - Sort notes inside each book by page number ascending (`textAnchor.page`), with collapsible book sections and quick `Open book` / `Open p.X` actions.
  - Provide a `Sync from Drive` button in the Highlights tab header to pull sidecar notes from books annotated on other devices that haven't been opened locally yet.
- **Non-Goals:**
  - Changing the in-reader `FocusRightPanel` (already scoped to the open book).
  - Editing or deleting notes directly from the Library Highlights tab.
- **Anti-Goals:**
  - Auto-downloading every Drive JSON file on every library load (sync runs on demand via button so initial library load stays fast).

## Constraints

- Works offline from IndexedDB (`listAllCachedSidecars()`) without requiring Drive access to view already-cached notes.
- Matches the existing warm editorial paper light/dark theme (`#F6F1E8`, `#FDFBF7`, `#B4532A`, `#2B2118` / `#1A1612`, `#241E18`, `#F3ECE2`).

## Decided Design

### 1. Book Grouping & Filtering (`src/features/library/highlightsByBook.ts`)
- Pure helper `groupHighlightsByBook(cachedSidecars, bookById, query, selectedBookId)`:
  - Matches search `query` against book title, `quote`, `comment`, and `authorLabel`.
  - Computes per-book filter options (`{ pdfFileId, bookName, count }`) across all matching books so chip counts stay accurate even when a single book filter is active.
  - Groups notes by `pdfFileId` (sorting notes within each book by `textAnchor.page` ascending, then `createdAt` ascending; sorting book groups by most recently updated annotation descending).
  - Applies `selectedBookId` filter (resetting gracefully to `All books` if the selected book no longer matches `query`).

### 2. Highlights Tab UI (`src/features/library/EditorialLibraryView.tsx`)
- Header displays `Highlights & Margin Notes`, `N notes across M books`, and a `Sync from Drive` button (with loading/status feedback).
- Filter chip row displays `All books (total)` + per-book chips (`Book Name (count)`).
- Each book section renders a header bar (collapse/expand toggle with `aria-expanded`, book title, note count pill, and `Open book →` when `file` exists) above a responsive 1–2 column grid of note cards (`p.X`, color accent bar, quote, margin comment, author, `Open p.X →`).

### 3. On-Demand Drive Sidecar Sync (`src/features/annotations/sidecar.ts`)
- `syncAllBookSidecarsFromDrive({ accessToken, ownedFiles, sharedFiles, currentUser })`:
  - Inspects `ownedFiles` for `.json` sidecar files (excluding `pdf-annotator-reading-state.json`) that are missing from IndexedDB or have a newer `modifiedTime`, downloads and migrates them via `migrateSidecarFile`, and saves entries with a resolvable `pdfFileId` into IndexedDB (`putCachedSidecar`).
  - Also fetches sidecars via `loadAllSidecarsForPdf` for any `sharedFiles` not yet cached locally.

## Left to Implementation & Verification

- Unit tests via `node --test` covering grouping by book, page-order sorting inside books, search + book filter chip interaction, stale `selectedBookId` fallback, and empty states.

