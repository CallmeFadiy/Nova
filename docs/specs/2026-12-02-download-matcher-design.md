# Download Matcher Redesign — Design

**Date:** 2026-12-02
**Status:** Approved direction (options 1 + 2), PC first
**Branch:** `feat/download-matcher`

## Intent

Nova currently downloads the wrong recording often enough to be unusable for
playlist imports: remixes, instrumentals (минусы), covers, live versions, or a
different song with a similar title pass the matcher. The goal is to make the
desktop download flow choose the exact recording, and to ask the user when the
evidence is not strong enough.

## Why the current flow fails

1. `download_media` builds `ytsearch1:<query>` whenever a query is present and
   ignores the URL that the UI selected. The first YouTube hit wins.
2. `textScore` / `text_match_score` return `1.0` when one string contains the
   other: `Song` vs `Song (Remix)` and `Artist` vs `Artist feat. X` are treated
   as identical. Version markers are stripped as stop words.
3. `isRelevantCandidate` accepts a title match with a different artist.
4. Duration is a ±0.08 bonus, not a filter.
5. Post-download verification reads tags only. Untagged files pass, and a 55%
   title match passes even with a different artist.
6. There is no official-channel preference, no negative version keywords, and
   no review step for ambiguous imports.

## Goals

- Reject candidates whose version signature differs from the requested track.
- Require a credible artist match; handle `feat.` explicitly.
- Use duration as a hard filter when both sides know it.
- Prefer official/Topic/VEVO channels and penalize karaoke/instrumental/cover
  channels on YouTube.
- Download the exact candidate that was chosen or resolved, never a fresh
  `ytsearch1` when a URL is available.
- Auto-download only high-confidence matches. Put the rest in a review modal
  with previews, source, channel, duration and version badges.
- Keep this change PC-first. Android keeps working; its embedded yt-dlp search
  integration is a follow-up.

## Non-goals

- Audio fingerprinting / AcoustID / chromaprint (option 3). Deferred until the
  metadata-and-review pass proves insufficient.
- Legal catalog downloads or new paid APIs.
- Downloading whole discographies.

## Matching rules

### Version signature

Parse English and Russian markers from the title:

`remix`, `rmx`, `bootleg`, `mashup`, `edit`, `extended`, `radio edit`, `vip`,
`flip`, `instrumental`, `minus`, `минус`, `минусовка`, `backing track`,
`karaoke`, `караоке`, `cover`, `кавер`, `live`, `concert`, `acoustic`,
`sped up`, `speed up`, `slowed`, `reverb`, `nightcore`, `8d`, `bass boosted`,
`demo`, `parody`, `ai cover`.

- `expected` has no markers: reject candidates with any marker.
- `expected` has markers: candidate must contain the same markers (synonyms are
  normalized).
- Markers inside the canonical name are preserved only when they are part of
  the expected title.

### Title

Compare normalized base titles without substring shortcuts. Token coverage is
enough; exact normalized equality is 1.0. Featured artists are removed from the
base title and used for artist matching.

### Artist

- Strip `feat.`, `ft.`, `при уч.`, `&`, `,` for primary artist comparison.
- Accept when any primary artist matches strongly (>= 0.8), or when one
  normalized artist contains the other.
- YouTube channels are reduced first: `Artist - Topic`, `ArtistVEVO`,
  `Artist Official` become `Artist`.
- A title-only match is never enough.

### Duration

- Both known: `<= 4s` is strong, `<= 8s` is acceptable, `> 10s` is a hard
  reject.
- One side unknown: no duration penalty, confidence is capped at medium.

### Channel / source

- Boost `- Topic`, VEVO, verified channels and channels equal to the artist.
- Penalize or reject karaoke, instrumental, cover, lyrics, remix, минус,
  караоке, nightcore channels when the expected version does not ask for them.
- MP3 sites have no channel; their source name is displayed but not trusted as
  official.

## Confidence

- **high:** version compatible, artist ok, title >= 0.85, duration within 4s
  (or duration unknown but title/artist exact), no negative channel.
- **medium:** version compatible, artist ok, title >= 0.70, duration within 8s.
- **low:** relevant but weaker.
- **reject:** version mismatch, artist mismatch, duration > 10s, or title < 0.55.

High-confidence results enqueue automatically. Medium/low results go to review.
Rejected results are not offered.

## UX

### Manual search (Downloads)

- Mixed results from Zaycev/Muzofond/DriveMusic and YouTube (PC).
- Each row shows source or channel, duration, quality, version badges
  (`Remix`, `Instrumental`, `Live`, `Cover`, `Official`), and a preview button
  where available.
- Best match is marked. The user still chooses the row.

### Playlist import

- Each selected track is resolved to ranked candidates.
- High-confidence candidates enqueue immediately.
- Everything else opens `DownloadReviewModal`: one row per track, up to five
  candidates, default selection = top candidate, optional preview, "Пропустить"
  per track, "Скачать выбранные" for the batch.
- Duplicate handling (`keep`/`replace`/`skip`) still applies after review.

## Technical outline

- New `src-tauri/src/matching.rs` owns version parsing, artist normalization,
  duration checks, channel trust, confidence and candidate ranking, with unit
  tests.
- `MediaCandidate` gains `channel`, `version_tags`, `is_official`,
  `match_score`, `duration_delta_ms`, `confidence`.
- New command `search_media_scored` accepts expected artist/title/duration and
  returns ranked candidates. On PC it adds a `yt-dlp ytsearchN` result set when
  the provider results are not high-confidence (or for manual search).
- `DownloadTask` gains `expected_duration_ms`; DB queue and worker pass it
  through.
- `download_media` uses the supplied URL when it is a concrete media/page URL;
  only falls back to search when the URL is missing or a catalog page.
- `verify_download` checks version signature, artist, and duration from tags or
  the file stem/properties, and deletes hard mismatches.

## Verification

- `cargo test --manifest-path src-tauri/Cargo.toml --lib` — 52 passed.
- `npm.cmd run build:web` — passed.
- `npm.cmd run build` — produced `release/Windows/Nova.exe`, `Nova-0.1.0-setup.exe`,
  `Nova-0.1.0.msi` and `Nova-0.1.0-portable.zip`.
- Matching tests cover plain vs remix, remix vs remix, instrumental/минус,
  featured artists, wrong artist, duration mismatch, unknown duration, official
  vs karaoke channels, version suffixes/brackets and scored candidate ordering.
- The desktop UI was not clicked through in this pass because the user asked for
  background-only work. The review modal and badges compile in the production
  web bundle.

## Risks

- yt-dlp search takes seconds; imports can become slower. Mitigation: run it
  only when provider confidence is not high, and show progress/review.
- Provider metadata can be wrong even when the title looks exact. The review UI
  is the safety net.
- Strict version rules can reject valid alternate masters. The user can still
  pick a candidate in review; rejected rows are not deleted before review.
