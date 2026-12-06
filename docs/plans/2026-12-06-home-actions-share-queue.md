**Date:** 2026-12-06
**Status:** implemented
**Mockup:** `docs/design/2026-12-06-home-card-and-album-menu.html`

## Intent

Finish the mobile home card and the album actions that were approved in the
mockup:

- five centered controls with play in the middle and no side carousel/swipe;
- shuffle builds a completely new order on every press;
- a visible mobile queue bottom sheet;
- a six-item album menu on right-click (desktop) and long-press (phone);
- album editing with group name and cover;
- full album/track deletion with confirmation and no “keep on device” option;
- sharing albums, playlists and the whole library.

## Decisions

- Mobile controls: `shuffle · previous · play 52 px · next · queue`.
- Shuffle A: every shuffle press (home card, player bar, Now Playing, queue)
  generates a new Fisher-Yates order. The current track keeps playing at a
  random position. Shuffle is turned off by the “Перемешано · выкл.” chip in
  the queue and Now Playing.
- Album menu order: Добавить в очередь, Играть, Объединить, Изменить,
  Поделиться, Удалить. Delete is red and last.
- “Изменить” edits `group_name_override` and the group cover; audio tags and
  file names are untouched.
- Delete always removes the database row and the audio file. The existing
  confirmation dialog is the only choice.
- Sharing:
  - album and playlist: audio files through Android’s share sheet, or an
    `.m3u8` file;
  - whole library: `.m3u8` or a ZIP with the size shown before creation;
  - Windows: “Показать файлы” reveals the folder; playlists and archives are
    saved through the system save dialog.

## Implementation

### Home card

- Removed the carousel markup, its swipe handlers and all `.hero-carousel*`
  CSS.
- The mobile hero is a flex column: single 150 px cover, centered metadata,
  seek bar and five controls. `.hero-actions-compact` uses 44/44/52/44/44 px
  and the queue button carries an upcoming-track badge.
- Desktop keeps the existing inline transport row.

### Player and queue

- `reshuffle()` now shuffles the canonical queue, including the current track,
  and retries with a rotation if the random result equals the previous order.
- Added `enableShuffle()` for the “play shuffled” album/playlist actions and
  `disableShuffle()` for the off chips.
- Added `enqueue()`; it appends new tracks without interruption and starts the
  queue paused if nothing was loaded.
- The queue panel pins the current track above the scrollable upcoming list
  and shows the shuffle-off chip when needed.
- On phones the queue is a bottom sheet above the mini-player and mobile nav;
  a backdrop closes it. The fifth home button opens it.

### Album actions

- `AlbumActions.tsx` renders either a compact desktop popover or a mobile
  bottom sheet.
- Desktop: fixed popover at the cursor, clamped to the viewport, with a
  “Поделиться” flyout. Sheet: the same actions plus inline file/`.m3u8`
  options.
- Album cards use right-click on desktop and a 520 ms pointer long-press on
  touch. The album detail header has a “…” button that opens the same menu.
- “Изменить” opens `EditAlbumModal` (name + cover preview/picker).
- “Удалить” opens the danger confirmation and calls `deleteTracks(ids, true)`.

### Sharing backend

- Added Rust commands `android_share_files`, `update_album_group`,
  `export_m3u8` and `export_tracks_zip`.
- The Android plugin now supports `ACTION_SEND_MULTIPLE` with FileProvider
  URIs and a `ClipData` grant; `.m3u8` and `.zip` get correct MIME types.
- M3U8 is written to `app_dir/exports` on Android (or a chosen path on
  Windows); ZIP entries use stored compression and order-prefixed names.
- App-side exports are cleaned after 12 hours so shared files stay readable
  long enough without growing forever.
- `ShareTracksModal` is used by the library header (whole library) and the
  playlists grid/detail. The album menu has its own submenu/inline options.

## Verification

- `npm run build:web` and `cargo check` pass.
- Headless Playwright at 390 px:
  - five controls, play center equals card center, cover 150×150;
  - long-press opens the album menu; a normal tap still opens the album;
  - the mobile queue sheet opens from the fifth button;
  - shuffle keeps the current track and changes the order on each press;
  - the share dialog shows only `.m3u8` + ZIP for the whole library and
    files + `.m3u8` for playlists;
  - edit and delete flows update the demo library.
- Android APK built and installed over the existing `0.1.0` data on
  `21121210G` (`7ac47954`). The real phone shows the single 150 px cover, five
  centered controls, the queue badge and no carousel.
- The APK contains the new `shareFiles` native command and `FilePathsArgs`
  class; logcat shows no crash after installing and launching the release build.
- Windows `tauri build` produced `Nova.exe`, the NSIS setup and the MSI in
  `src-tauri/target/release`; the portable archive is rebuilt from those files.
- On-device tap/long-press automation is blocked by MIUI’s “USB debugging
  (Security settings)” toggle (the device needs a Mi account/SIM to enable it),
  so the touch-specific sheet was exercised in Chromium with touch pointer
  events and the `sheet` variant was opened directly for the visual check.

