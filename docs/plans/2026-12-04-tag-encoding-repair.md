# Tag Encoding Repair

**Date:** 2026-12-04
**Branch:** `fix/tag-encoding`

## Problem

MP3s downloaded from the supported sites sometimes carry tags that were decoded
with the wrong encoding. The library then shows `РўРѕРЅРё`-style text or
byte-swapped characters instead of Russian/English names.

The observed forms are:

- Windows-1251 bytes read as Latin-1 (`Áðóòàëèòè`);
- UTF-8 bytes read as Latin-1 (`Ð‘Ñ€ÑƒÑ‚Ð°Ð»Ð¸Ñ‚Ð¸`);
- UTF-8 bytes read as Windows-1251 (`Р‘СЂСѓС‚Р°Р»РёС‚Рё`);
- UTF-16LE bytes read as UTF-16BE (`Т` becomes U+2204).

## Fix

`src-tauri/src/text_encoding.rs` now tries the reversible repairs in this order:

1. UTF-16 byte swap when the swapped result is readable Cyrillic/Latin text;
2. Windows-1251 round-trip for UTF-8-read-as-CP1251 text;
3. the existing Latin-1/UTF-8 and Windows-1251 repairs.

The repair is applied to:

- Zaycev, Muzofond and DriveMusic search metadata;
- YouTube search metadata;
- direct-download filenames;
- expected and actual artist/title values used by download verification;
- scanner tags and the tag-encoding repair command (already call the shared
  function).

Valid Cyrillic, English and Chinese strings are covered by tests and are left
untouched.

## Verification

- `cargo test --manifest-path src-tauri/Cargo.toml --lib` — 57 passed.
- `npm.cmd run build:web` — passed.
- Android APK built and installed over the existing `app.nova.player` data.
- The app scanned 500 tracks and opened the “Кодировка тегов” preview with
  **8 remaining fields**. The previews show the repaired values, for example
  `… → Тритмент`, `… → plagueinside`, `… → Фарисейство`.
- Applying the 8 fields needs one tap on the phone: MIUI blocks `adb shell
  input` injections with `INJECT_EVENTS`, so the app is left on that dialog.
- The Windows release copy was not rebuilt because `Nova.exe` was running from
  `release/Windows`; the shared Rust code compiles in the test and Android
  release builds.
