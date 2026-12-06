# Home Hero Transport

**Date:** 2026-12-04
**Variant:** desktop — classic transport row; mobile — «Карусель очереди»
**Superseded (mobile):** 2026-12-06 — the carousel was replaced by the single
cover and five centered controls. See
`docs/plans/2026-12-06-home-actions-share-queue.md`.

## Intent

Add previous/next controls to the main “Continue listening” card on both
desktop and mobile. The shuffle control must change the current track when it is
enabled, and the circular mobile controls must have their icons exactly
centered.

## Implementation

- Desktop keeps the classic row: `previous`, play/pause, `next`, shuffle,
  “Вся библиотека” and “Открыть”.
- Mobile uses the chosen “Карусель очереди” concept: the current cover (120 px)
  sits in the middle, the previous/next covers (58 px) peek from the sides with
  arrows. The strip supports horizontal swipe as well as the side covers and
  the transport buttons. Title, meta, progress and the four 44 px controls sit
  below.
- `previousTrack()` in the player store always switches to the previous track;
  unlike `prev()`, it does not restart the current track after three seconds.
- If the hero card is showing a recently added track that is not current, the
  previous/next buttons start a library context from that track and step to its
  neighbour.
- Enabling the hero shuffle immediately starts a different random visible track.
  Disabling it keeps the current track. The button shows an active gold state.
- On mobile, all four controls are `44×44` CSS px with
  `display: grid; place-items: center; padding: 0` and no SVG margins.

## Verification

- `npm.cmd run build:web` — passed.
- Headless Playwright at `1440×950`, `390×844` and `360×844`:
  - desktop shows the full row including “Вся библиотека” and “Открыть”;
  - mobile shows the carousel with two side covers and exactly four 44 px
    circles below;
  - pause and shuffle icons are visually centered;
  - shuffle changed `Ван Хельсинг` to `Bride of Despair I` and showed the active
    state; disabling it kept the current track;
  - next and previous changed the track (previous did not restart the current
    one); clicking a side cover switched the track too.
- Android APK installed over the existing `0.1.0` data on `21121210G` with the
  carousel build.
