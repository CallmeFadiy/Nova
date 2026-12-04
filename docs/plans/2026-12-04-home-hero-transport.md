# Home Hero Transport

**Date:** 2026-12-04
**Variant:** 1 — classic transport row

## Intent

Add previous/next controls to the main “Continue listening” card on both
desktop and mobile. The shuffle control must change the current track when it is
enabled, and the circular mobile controls must have their icons exactly
centered.

## Implementation

- `Home.tsx` now renders `previous`, play/pause, `next`, shuffle and the library
  shortcut in one row on desktop and one compact row on mobile.
- `previousTrack()` in the player store always switches to the previous track;
  unlike `prev()`, it does not restart the current track after three seconds.
- If the hero card is showing a recently added track that is not current, the
  previous/next buttons start a library context from that track and step to its
  neighbour.
- Enabling the hero shuffle immediately starts a different random visible track.
  Disabling it keeps the current track. The button shows an active gold state.
- Mobile: all four round controls are `44×44` CSS px with
  `display: grid; place-items: center; padding: 0` and no SVG margins. The
  compact card’s text column is too narrow for four circles, so the controls
  move to a full-width row under the art/text. This keeps every control visible
  and prevents the shuffle button from wrapping under the clipped card edge.
- Desktop: the play button stays 50 px, previous/next are 38 px and shuffle is
  42 px.

## Verification

- `npm.cmd run build:web` — passed.
- Headless Playwright at `1440×950`, `390×844` and `360×844`:
  - desktop shows the full row including “Вся библиотека” and “Открыть”;
  - mobile shows exactly four 44 px circles in a full-width row;
  - pause and shuffle icons are visually centered;
  - shuffle changed `Ван Хельсинг` to `Bride of Despair I` and showed the active
    state; disabling it kept the current track;
  - next and previous changed the track (previous did not restart the current
    one).
- Android APK installed over the existing `0.1.0` data on `21121210G`; the
  actual phone shows all four 44 px controls in one full-width row.
