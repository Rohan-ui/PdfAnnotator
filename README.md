# PdfAnnotator (BYOC Google Drive)

Privacy-first, client-side PDF annotation web app with multi-user collaborator layers synced via each user's own Google Drive ("Bring Your Own Cloud"). No backend server, no database.

## Architecture

- **Text-anchored annotations**: Every annotation stores a canonical `TextAnchor` (`page`, `itemIndex`, `charStart`, `charEnd`, `quote`, `prefix`, `suffix`) plus cached `rects` (`{ x, y, w, h }`) that can be recomputed from `DocumentModel` at any time.
- **Single `DocumentModel`**: Built once per PDF from `pdfjs-dist` `getTextContent()`, sorted into reading order with gap-based x-column detection, normalized once (ligatures, hyphenation joins, whitespace, soft hyphens), and shared between **Page view** and **Reflow view**.
- **Per-user sidecar files**: Each PDF folder stores `annotations/<userId>.json` (keyed by immutable Google user ID) with `schemaVersion` migrations and unknown-field preservation.
- **Reflow view**: Uses the CSS Custom Highlight API (`CSS.highlights` + `Highlight` + `Range` via `reflowMap`) with a `<mark>` fallback, inline figure snapshots via offscreen canvas, and automatic disablement for scanned PDFs.

## Google Cloud Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create/select a project. Note the **Project Number** (this is your `VITE_GOOGLE_APP_ID` for Google Picker).
2. Enable APIs under **APIs & Services > Library**:
   - **Google Drive API**
   - **Google Picker API**
3. Configure **Google Auth Platform**:
   - **Branding / Overview**: set app name and support email.
   - **Audience**: set **External** and add your Google account(s) under **Test users**.
   - **Data Access (Scopes)**: add `https://www.googleapis.com/auth/drive.file` ONLY.
4. Create an **OAuth 2.0 Client ID** under **Google Auth Platform > Clients** (or **APIs & Services > Credentials**):
   - Type: **Web application**
   - **Authorized JavaScript origins**: `http://localhost:5173`
   - Copy the **Client ID** (`VITE_GOOGLE_CLIENT_ID`).
5. Create an **API Key** under **APIs & Services > Credentials > Create Credentials > API key**:
   - Restrict it to **Google Picker API** and HTTP referrer `http://localhost:5173/*` (optional for local dev).
   - Copy the key (`VITE_GOOGLE_API_KEY`).
6. Configure local environment:
   ```bash
   cp .env.local.example .env.local
   ```
   Fill in `.env.local`:
   ```env
   VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   VITE_GOOGLE_API_KEY=your-api-key
   VITE_GOOGLE_APP_ID=123456789012
   ```

## `drive.file` + Google Picker Sharing Flow

- This app requests **only** `https://www.googleapis.com/auth/drive.file`.
- Because `drive.file` restricts access to files created or explicitly opened by the app, files shared with you in Google Drive do **not** appear in `files.list` until you click **Add shared file** and select the PDF in Google Picker.
- **Sharing with a collaborator**:
  1. Upload a PDF with **New PDF** (creates `PdfAnnotator/<PaperName>/<paper>.pdf` and `annotations/<yourUserId>.json`).
  2. Share that `<PaperName>` folder in Google Drive's native sharing UI (give **Editor** access to allow annotations, or **Viewer** for read-only).
  3. The collaborator signs in, clicks **Add shared file**, selects the shared PDF in Picker, and sees your color-coded layer plus their own layer.
  4. If the user only has view access, `permissions.get` detects it and displays `"Read-only — ask the owner for edit access to annotate."`

## Export Modes

Using `pdf-lib`, the reader bar provides three non-destructive downloads (never overwriting the original Drive file):
- **Export all**: flattens all collaborators' highlights and comment callouts into `<name> (annotated).pdf`.
- **My layer**: flattens only your own annotations into `<name> (my annotations).pdf`.
- **Original**: downloads the unannotated PDF.

## Known Limitations

- **No real-time sync or presence**: syncs occur on file open, browser tab focus, manual **Sync layers**, and 1.5s debounced writes to your own sidecar JSON.
- **No OCR**: scanned PDFs without an extractable text layer automatically disable Reflow view.
- **Google Drive only**: no Dropbox, OneDrive, WebDAV, or iCloud support.

## Development

```bash
npm install
npm run dev
```
