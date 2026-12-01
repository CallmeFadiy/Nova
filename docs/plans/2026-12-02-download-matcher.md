# Download Matcher Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Nova's desktop download flow select the exact recording, auto-download only high-confidence matches, and send ambiguous tracks to a candidate review modal.

**Architecture:** A new Rust `matching` module owns version-aware scoring, artist matching, duration checks and channel trust. A scored search command combines the existing MP3-site search with a PC-only `yt-dlp` YouTube search. Downloads honor the resolved candidate URL, carry the expected duration through the queue, and verify the downloaded file again. The React import flow auto-enqueues high-confidence matches and opens a review modal for the rest.

**Tech Stack:** Rust (Tauri 2, yt-dlp sidecar, lofty), React + TypeScript, Zustand.

**Spec:** `docs/specs/2026-12-02-download-matcher-design.md`

## Global Constraints

- PC first: the YouTube search path is desktop-only in this change; Android keeps using its existing embedded yt-dlp flow.
- Do not change the existing download queue concurrency, pause/cancel semantics, or file layout.
- Every new user-facing string is Russian.
- Keep `/sdcard/Music` and Android behavior untouched.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib` must pass.
- `npm.cmd run build:web` must pass.

## Execution Status (2026-12-02)

- Tasks 1–6 implemented on `feat/download-matcher`.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib`: 52 passed.
- `npm.cmd run build:web`: passed.
- `npm.cmd run build`: produced `release/Windows/Nova.exe`, the NSIS/MSI
  installers and the portable archive.
- Interactive desktop verification was skipped at the user's request to work in
  the background; the dev window was closed.
- YouTube DNS was unavailable in the build environment, so the YouTube search
  path was exercised through its JSON parser tests rather than a live request.
  The fallback keeps valid provider results and reports the YouTube failure.

## Review Focus

- A remix/instrumental/cover with the exact base title must never auto-download as the plain track.
- A different artist with a similar title must not pass on title alone.
- An unknown-duration candidate must not be rejected just for having no duration.
- A resolved YouTube candidate URL must win over any leftover search query.
- A failed YouTube search must not hide otherwise valid MP3-site results.

---

### Task 1: Rust matching module

**Files:**
- Create: `src-tauri/src/matching.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: inline `#[cfg(test)] mod tests` in `matching.rs`

**Interfaces:**
- Produces:
  - `pub enum Confidence { High, Medium, Low, Reject }`
  - `pub struct ExpectedTrack<'a> { artist: Option<&'a str>, title: &'a str, duration_ms: Option<i64> }`
  - `pub struct CandidateTrack<'a> { artist: Option<&'a str>, title: &'a str, channel: Option<&'a str>, duration_ms: Option<i64> }`
  - `pub struct MatchAssessment { score, title_score, artist_score, duration_delta_ms, expected_versions, candidate_versions, version_ok, artist_ok, duration_ok, official_channel, negative_channel, confidence }`
  - `pub fn version_tags(value: &str) -> Vec<String>`
  - `pub fn assess(expected: &ExpectedTrack, candidate: &CandidateTrack) -> MatchAssessment`

- [ ] **Step 1: Write failing tests**

Add tests for plain vs remix, matching remix, instrumental/минус, `feat.` artist handling, wrong artist, duration over 10 s, official vs karaoke channel, and Russian markers.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib matching`
Expected: fail because `matching` does not exist.

- [ ] **Step 3: Implement the module**

Use normalized token sets, no substring shortcut. Version tags are canonicalized from the synonym list in the spec. Channel checks run against the raw channel plus the candidate artist. Confidence follows the spec thresholds.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib matching`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/matching.rs src-tauri/src/lib.rs
git commit -m "feat(download): add version-aware track matching"
```

### Task 2: Scored candidate search and PC YouTube results

**Files:**
- Modify: `src-tauri/src/models.rs` (`MediaCandidate`)
- Modify: `src-tauri/src/media.rs`
- Modify: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: inline tests in `media.rs`

**Interfaces:**
- Produces:
  - `MediaCandidate` fields `channel: Option<String>`, `version_tags: Vec<String>`, `is_official: bool`, `match_score: Option<f64>`, `duration_delta_ms: Option<i64>`, `confidence: String`
  - `pub async fn search_scored(app: &AppHandle, query: &str, limit: usize, expected: Option<SearchExpectation<'_>>, ytdlp_path: Option<String>, include_youtube: bool) -> Result<Vec<MediaCandidate>, String>`
  - `#[tauri::command] pub async fn search_media_scored(app, query, limit, expected_artist, expected_title, expected_duration_ms, ytdlp_path, include_youtube) -> Result<Vec<MediaCandidate>, String>`
  - `fn parse_youtube_search_json(stdout: &str, query: &str) -> Result<Vec<MediaCandidate>, String>`

- [ ] **Step 1: Write failing parsing/ranking tests**

Use a small YouTube search JSON fixture. Assert title, channel, duration, webpage URL, `source == "YouTube"`, and that the remix entry ranks below the official entry for a plain expected title.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib search_`
Expected: parse function missing.

- [ ] **Step 3: Implement**

Add `search_youtube` using `--flat-playlist --dump-single-json --skip-download --no-warnings "ytsearchN:<query>"`, gated to non-Android. Score provider results; when expected metadata is present and the provider top is high confidence, skip YouTube; otherwise add YouTube results. For manual search (no expected metadata), include YouTube. Sort by score descending, then source priority.

- [ ] **Step 4: Register the command and run tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib search_`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/models.rs src-tauri/src/media.rs src-tauri/src/commands.rs src-tauri/src/lib.rs
git commit -m "feat(download): add scored search with PC YouTube candidates"
```

### Task 3: Carry expected duration through the queue

**Files:**
- Modify: `src-tauri/src/models.rs` (`DownloadTask`)
- Modify: `src-tauri/src/db.rs`
- Modify: `src-tauri/src/downloads.rs`
- Modify: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/media.rs`
- Modify: `src/types.ts`
- Modify: `src/lib/tauri.ts`
- Modify: `src/screens/Import.tsx`, `src/screens/Downloads.tsx`
- Test: `src-tauri/src/downloads.rs`

**Interfaces:**
- `DownloadTask.expected_duration_ms: Option<i64>`
- `download_queue.expected_duration_ms INTEGER`
- `download_media` / `download_direct` / `download_direct_impl` gain `expected_duration_ms: Option<i64>` before the cancel token.

- [ ] **Step 1: Extend the DB round-trip test**

Update `ytdlp_path_round_trips_through_the_queue` to set and assert `expected_duration_ms`.

- [ ] **Step 2: Run it to verify it fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib ytdlp_path_round_trips`
Expected: compile error on the missing field.

- [ ] **Step 3: Implement the schema, queries, commands and worker plumbing**

Add the column in `SCHEMA` and in `ensure_download_queue_columns`. Update enqueue/list/next_queued. Add the field to every TS task constructor. Keep `#[serde(default)]` on the Rust field for old queue rows.

- [ ] **Step 4: Run tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib downloads`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src src/types.ts src/lib/tauri.ts src/screens/Import.tsx src/screens/Downloads.tsx
git commit -m "feat(download): carry expected duration through the queue"
```

### Task 4: Exact URL downloads and post-download verification

**Files:**
- Modify: `src-tauri/src/media.rs`
- Test: inline tests in `media.rs`

**Interfaces:**
- `fn is_catalog_url(url: &str) -> bool`
- `async fn resolve_youtube_target(app, query, expected_artist, expected_title, expected_duration_ms, ytdlp_path) -> Result<String, String>`
- `fn verify_download(path, expected_artist, expected_title, expected_duration_ms) -> Result<(), String>`
- `fn identity_from_stem(stem: &str) -> (Option<String>, String)`

- [ ] **Step 1: Write failing tests**

Test `is_catalog_url` for Yandex/Deezer vs YouTube/Zaycev, and `identity_from_stem("Artist - Song (Remix)")`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib catalog_url`
Expected: function missing.

- [ ] **Step 3: Implement**

`download_media` uses the supplied URL unless it is empty or a catalog URL. In that fallback, PC resolves a YouTube target with `search_youtube` + `matching::assess`; Android keeps `ytsearch1` for now. Verification reads tags when present, otherwise parses the file stem, adds duration from `tagged.properties().duration()`, and deletes hard rejects.

- [ ] **Step 4: Run tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib media`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/media.rs
git commit -m "feat(download): honor candidate URLs and verify version, artist and duration"
```

### Task 5: Frontend search metadata, badges and manual search

**Files:**
- Modify: `src/types.ts` (`MediaCandidate`)
- Modify: `src/lib/tauri.ts`
- Modify: `src/lib/match.ts`
- Modify: `src/screens/Downloads.tsx`
- Modify: `src/styles/app.css`
- Test: `npm.cmd run build:web`

- [ ] **Step 1: Add fields and API**

Add the new optional `MediaCandidate` fields and `searchMediaScored(args)` wrapper. Keep the demo implementation populated with plausible values.

- [ ] **Step 2: Add display helpers**

In `match.ts`, add `versionBadge(value)` and `confidenceLabel(value)`; leave the old scoring exports for compatibility but stop using them for imports.

- [ ] **Step 3: Update Downloads**

Call `searchMediaScored` with `includeYoutube: true` on desktop. Show channel/source, version badges, official badge and confidence. Keep the preview and open-source actions.

- [ ] **Step 4: Build**

Run: `npm.cmd run build:web`
Expected: success.

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/lib/tauri.ts src/lib/match.ts src/screens/Downloads.tsx src/styles/app.css
git commit -m "feat(download): show match confidence and version badges"
```

### Task 6: Import review modal

**Files:**
- Create: `src/components/DownloadReviewModal.tsx`
- Modify: `src/screens/Import.tsx`
- Modify: `src/styles/app.css`

**Interfaces:**
- `interface ReviewItem { index: number; track: ImportTrack; candidates: MediaCandidate[]; duplicate?: Track; mode: ConflictMode; }`
- Component props: `open`, `items`, `onCancel`, `onConfirm(choices: Array<{ item: ReviewItem; candidate: MediaCandidate }>)`.

- [ ] **Step 1: Implement the modal**

One row per track, radio-select up to five candidates, badges, source/channel, duration, preview, and a per-track skip. Confirm returns only selected rows.

- [ ] **Step 2: Refactor import resolution**

Use `searchMediaScored` for non-YouTube playlist tracks. Auto-enqueue `high` confidence. Collect the rest into `reviewItems`. YouTube playlist URLs remain exact and bypass review.

- [ ] **Step 3: Enqueue reviewed choices**

Reuse `enqueueImportTask` with the selected candidate converted to a task. Apply the existing duplicate conflict mode.

- [ ] **Step 4: Build**

Run: `npm.cmd run build:web`
Expected: success.

- [ ] **Step 5: Commit**

```bash
git add src/components/DownloadReviewModal.tsx src/screens/Import.tsx src/styles/app.css
git commit -m "feat(download): add candidate review for ambiguous imports"
```

### Task 7: Desktop verification and release notes

**Files:**
- Modify: `docs/specs/2026-12-02-download-matcher-design.md` (verification notes)
- Test: Windows build

- [ ] **Step 1: Run the Rust and web checks**

Run:
- `cargo test --manifest-path src-tauri/Cargo.toml --lib`
- `npm.cmd run build:web`

Expected: all pass.

- [ ] **Step 2: Build the desktop app**

Run: `npm.cmd run build:windows` (or `npm.cmd run build`) with Nova closed.
Expected: `release/Windows/Nova.exe` produced.

- [ ] **Step 3: Manual verification**

Search a track with known remix/instrumental variants; confirm badges, ranking and review. Import a small Yandex playlist; confirm high-confidence tracks auto-enqueue and ambiguous ones open the review modal.

- [ ] **Step 4: Record the verification**

Add the commands, APK/exe path, and the observed cases to the design doc.

- [ ] **Step 5: Commit**

```bash
git add docs/specs/2026-12-02-download-matcher-design.md
git commit -m "docs: record the desktop download matcher verification"
```
