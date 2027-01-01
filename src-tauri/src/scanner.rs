use crate::models::{Chapter, ScanProgress, ScanResult};
use crate::text_encoding::repair_mojibake;
use lofty::prelude::*;
use lofty::tag::ItemKey;
use rusqlite::{params, Connection, OptionalExtension};
use sha1::{Digest, Sha1};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter};
use walkdir::WalkDir;

const AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "wav", "ogg", "opus", "m4a", "m4b", "aac", "wma", "aiff", "aif",
    "webm",
];

const COVER_NAMES: &[&str] = &[
    "cover.jpg",
    "cover.jpeg",
    "cover.png",
    "folder.jpg",
    "folder.jpeg",
    "folder.png",
    "front.jpg",
    "front.jpeg",
    "front.png",
];

struct ParsedTrack {
    title: String,
    artist: String,
    album: String,
    album_artist: String,
    duration_ms: i64,
    track_no: Option<i64>,
    year: Option<i64>,
    genre: Option<String>,
    cover_path: Option<String>,
    format: String,
    media_type: String,
    chapters_json: Option<String>,
}

pub fn scan(app: &AppHandle, conn: &Connection, app_dir: &Path) -> Result<ScanResult, String> {
    let folders: Vec<(i64, String)> = {
        let mut stmt = conn
            .prepare("SELECT id, path FROM folders ORDER BY id")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    let mut added = 0usize;
    let mut updated = 0usize;
    let mut missing = 0usize;
    let mut total = 0usize;

    for (folder_id, folder_path) in folders {
        let root = PathBuf::from(&folder_path);
        if !root.is_dir() {
            continue;
        }

        let mut files: Vec<PathBuf> = WalkDir::new(&root)
            .follow_links(false)
            .into_iter()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_type().is_file() && is_audio(entry.path()))
            .map(|entry| entry.into_path())
            .collect();
        files.sort();

        total += files.len();
        conn.execute(
            "UPDATE tracks SET missing = 1 WHERE folder_id = ?1",
            params![folder_id],
        )
        .map_err(|e| e.to_string())?;

        for (index, path) in files.iter().enumerate() {
            let path_string = path.to_string_lossy().to_string();
            let metadata = match fs::metadata(path) {
                Ok(value) => value,
                Err(_) => continue,
            };
            let size = metadata.len() as i64;
            let mtime = metadata
                .modified()
                .ok()
                .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
                .map(|value| value.as_secs() as i64)
                .unwrap_or(0);

            let existing: Option<(i64, i64, i64, String, Option<String>)> = conn
                .query_row(
                    "SELECT id, mtime, size, media_type, chapters_json FROM tracks WHERE path = ?1",
                    params![path_string],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
                )
                .optional()
                .map_err(|e| e.to_string())?;

            if let Some((id, old_mtime, old_size, old_media_type, old_chapters)) = existing {
                let path_type = detect_path_media_type(path);
                let needs_book_upgrade = path_type == "book"
                    && (old_media_type != "book"
                        || (old_chapters.is_none() && is_mp4_container(path)));
                if old_mtime == mtime && old_size == size && !needs_book_upgrade {
                    conn.execute(
                        "UPDATE tracks SET missing = 0, folder_id = ?1 WHERE id = ?2",
                        params![folder_id, id],
                    )
                    .map_err(|e| e.to_string())?;
                } else {
                    let parsed = parse_track(path, app_dir);
                    upsert(
                        conn,
                        &path_string,
                        folder_id,
                        path,
                        &parsed,
                        size,
                        mtime,
                    )?;
                    updated += 1;
                }
            } else {
                let parsed = parse_track(path, app_dir);
                upsert(
                    conn,
                    &path_string,
                    folder_id,
                    path,
                    &parsed,
                    size,
                    mtime,
                )?;
                added += 1;
            }

            if index % 5 == 0 || index + 1 == files.len() {
                let _ = app.emit(
                    "scan-progress",
                    ScanProgress {
                        current: index + 1,
                        total: files.len(),
                        path: path
                            .file_name()
                            .map(|name| name.to_string_lossy().to_string())
                            .unwrap_or_default(),
                    },
                );
            }
        }

        let missing_in_folder: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM tracks WHERE folder_id = ?1 AND missing = 1",
                params![folder_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        missing += missing_in_folder as usize;

        conn.execute(
            "UPDATE folders SET last_scan_at = ?1 WHERE id = ?2",
            params![crate::db::now_secs(), folder_id],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(ScanResult {
        added,
        updated,
        missing,
        total,
    })
}

fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|value| AUDIO_EXTENSIONS.contains(&value.to_lowercase().as_str()))
        .unwrap_or(false)
}

fn parse_track(path: &Path, app_dir: &Path) -> ParsedTrack {
    let file_name = path
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    let stem = path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| file_name.clone());
    let fallback_album = path
        .parent()
        .and_then(|value| value.file_name())
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "Без альбома".to_string());
    let (fallback_artist, fallback_title) = split_file_name(&stem);
    let format = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_uppercase())
        .unwrap_or_default();

    let mut parsed = ParsedTrack {
        title: fallback_title,
        artist: fallback_artist.clone(),
        album: fallback_album,
        album_artist: fallback_artist,
        duration_ms: 0,
        track_no: None,
        year: None,
        genre: None,
        cover_path: None,
        format,
        media_type: "music".to_string(),
        chapters_json: None,
    };

    let Ok(tagged) = lofty::read_from_path(path) else {
        parsed.cover_path = folder_cover(path, app_dir);
        return parsed;
    };

    parsed.duration_ms = tagged.properties().duration().as_millis() as i64;

    if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
        if let Some(value) = tag.title() {
            if !value.trim().is_empty() {
                parsed.title = value.trim().to_string();
            }
        }
        if let Some(value) = tag.artist() {
            if !value.trim().is_empty() {
                parsed.artist = value.trim().to_string();
            }
        }
        if let Some(value) = tag.album() {
            if !value.trim().is_empty() {
                parsed.album = value.trim().to_string();
            }
        }
        if let Some(value) = tag.get_string(ItemKey::AlbumArtist) {
            if !value.trim().is_empty() {
                parsed.album_artist = value.trim().to_string();
            }
        } else {
            parsed.album_artist = parsed.artist.clone();
        }
        parsed.track_no = tag.track().map(|value| value as i64);
        parsed.year = tag
            .get_string(ItemKey::Year)
            .and_then(|value| value.parse::<i64>().ok());
        parsed.genre = tag.genre().map(|value| value.to_string());
        parsed.cover_path = embedded_cover(path, tag, app_dir);
    }

    if parsed.cover_path.is_none() {
        parsed.cover_path = folder_cover(path, app_dir);
    }

    repair_in_place(&mut parsed.title);
    repair_in_place(&mut parsed.artist);
    repair_in_place(&mut parsed.album);
    repair_in_place(&mut parsed.album_artist);

    parsed.media_type = detect_media_type(
        path,
        parsed.genre.as_deref(),
        Some(parsed.album.as_str()),
        Some(parsed.title.as_str()),
    );
    if parsed.media_type == "book" && is_mp4_container(path) {
        parsed.chapters_json = parse_mp4_chapters(path, parsed.duration_ms);
    }

    parsed
}

fn detect_media_type(
    path: &Path,
    genre: Option<&str>,
    album: Option<&str>,
    title: Option<&str>,
) -> String {
    let path_type = detect_path_media_type(path);
    if path_type == "book" {
        return "book".to_string();
    }
    let tag_haystack = format!(
        "{} {} {}",
        genre.unwrap_or(""),
        album.unwrap_or(""),
        title.unwrap_or("")
    )
    .to_lowercase();
    const TAG_MARKERS: &[&str] = &[
        "audiobook",
        "audio book",
        "audio-book",
        "аудиокниг",
        "аудиокнига",
        "аудиокниги",
        "радиоспектак",
        "spoken word",
        "librivox",
    ];
    if TAG_MARKERS.iter().any(|marker| tag_haystack.contains(marker)) {
        "book".to_string()
    } else {
        "music".to_string()
    }
}

fn detect_path_media_type(path: &Path) -> &'static str {
    if path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case("m4b"))
        .unwrap_or(false)
    {
        return "book";
    }
    let lower = path
        .to_string_lossy()
        .to_lowercase()
        .replace('\\', "/");
    // Only directories and the file name matter here: a song named
    // "Book of..." should stay in the music library.
    let dirs = lower
        .rsplit_once('/')
        .map(|(dir, _)| dir)
        .unwrap_or("");
    const PATH_MARKERS: &[&str] = &[
        "audiobook",
        "audio book",
        "audio-book",
        "аудиокниг",
        "аудиокнига",
        "аудиокниги",
        "/books/",
        "/book/",
        "/книги/",
        "/книга/",
        "/литератур",
        "librivox",
        "/радиоспектак",
    ];
    if PATH_MARKERS.iter().any(|marker| dirs.contains(marker)) {
        "book"
    } else {
        "music"
    }
}

fn is_mp4_container(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|value| matches!(value.to_lowercase().as_str(), "m4b" | "m4a" | "mp4"))
        .unwrap_or(false)
}

fn parse_mp4_chapters(path: &Path, duration_ms: i64) -> Option<String> {
    let mut file = fs::File::open(path).ok()?;
    let length = file.metadata().ok()?.len();
    let payload = find_chpl_payload(&mut file, 0, length, 0)?;
    let mut offset = if payload.first().copied() == Some(1) { 8 } else { 4 };
    let count = *payload.get(offset)? as usize;
    offset += 1;
    let mut chapters: Vec<Chapter> = Vec::new();
    for _ in 0..count {
        if offset + 9 > payload.len() {
            break;
        }
        let start_raw = u64::from_be_bytes(payload[offset..offset + 8].try_into().ok()?);
        let start_ms = (start_raw / 10_000) as i64;
        offset += 8;
        let title_len = payload[offset] as usize;
        offset += 1;
        if offset + title_len > payload.len() {
            break;
        }
        let title = String::from_utf8_lossy(&payload[offset..offset + title_len])
            .trim()
            .to_string();
        offset += title_len;
        if title.is_empty() {
            continue;
        }
        chapters.push(Chapter {
            title,
            start_ms,
            end_ms: 0,
        });
    }
    if chapters.is_empty() {
        return None;
    }
    chapters.sort_by_key(|chapter| chapter.start_ms);
    for index in 0..chapters.len() {
        let next_start = chapters
            .get(index + 1)
            .map(|chapter| chapter.start_ms)
            .unwrap_or(duration_ms.max(chapters[index].start_ms));
        chapters[index].end_ms = next_start;
    }
    serde_json::to_string(&chapters).ok()
}

fn find_chpl_payload(
    file: &mut fs::File,
    start: u64,
    end: u64,
    depth: usize,
) -> Option<Vec<u8>> {
    if depth > 4 || end <= start {
        return None;
    }
    let mut position = start;
    while position + 8 <= end {
        file.seek(SeekFrom::Start(position)).ok()?;
        let mut header = [0u8; 8];
        file.read_exact(&mut header).ok()?;
        let size32 = u32::from_be_bytes(header[0..4].try_into().ok()?) as u64;
        let kind = &header[4..8];
        let mut header_len = 8u64;
        let atom_size = if size32 == 1 {
            let mut extended = [0u8; 8];
            file.read_exact(&mut extended).ok()?;
            header_len = 16;
            u64::from_be_bytes(extended)
        } else if size32 == 0 {
            end - position
        } else {
            size32
        };
        if atom_size < header_len || position + atom_size > end {
            break;
        }
        let payload_start = position + header_len;
        let payload_len = atom_size - header_len;
        if kind == b"chpl" {
            if payload_len > 1_000_000 {
                return None;
            }
            let mut payload = vec![0u8; payload_len as usize];
            file.seek(SeekFrom::Start(payload_start)).ok()?;
            file.read_exact(&mut payload).ok()?;
            return Some(payload);
        }
        if kind == b"moov" || kind == b"udta" {
            if let Some(found) = find_chpl_payload(
                file,
                payload_start,
                payload_start + payload_len,
                depth + 1,
            ) {
                return Some(found);
            }
        }
        position += atom_size;
    }
    None
}

fn repair_in_place(value: &mut String) {
    if let Some(repaired) = repair_mojibake(value) {
        *value = repaired;
    }
}

fn split_file_name(stem: &str) -> (String, String) {
    if let Some((artist, title)) = stem.split_once(" - ") {
        let artist = artist.trim();
        let title = title.trim();
        if !artist.is_empty() && !title.is_empty() {
            return (artist.to_string(), title.to_string());
        }
    }
    let title = stem.replace('_', " ").trim().to_string();
    ("Неизвестный исполнитель".to_string(), title)
}

fn cover_hash(path: &Path) -> String {
    format!("{:x}", Sha1::digest(path.to_string_lossy().as_bytes()))
}

fn embedded_cover(path: &Path, tag: &lofty::tag::Tag, app_dir: &Path) -> Option<String> {
    let picture = tag.pictures().first()?;
    if picture.data().is_empty() {
        return None;
    }
    let mime = picture
        .mime_type()
        .map(|value| value.as_str())
        .unwrap_or("image/jpeg");
    let extension = if mime.contains("png") {
        "png"
    } else if mime.contains("webp") {
        "webp"
    } else if mime.contains("gif") {
        "gif"
    } else {
        "jpg"
    };
    let cover_path = app_dir
        .join("covers")
        .join(format!("{}.{}", cover_hash(path), extension));
    if !cover_path.exists() {
        fs::write(&cover_path, picture.data()).ok()?;
    }
    Some(cover_path.to_string_lossy().to_string())
}

fn folder_cover(path: &Path, app_dir: &Path) -> Option<String> {
    let parent = path.parent()?;
    for name in COVER_NAMES {
        let candidate = parent.join(name);
        if candidate.is_file() {
            let extension = candidate
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or("jpg");
            let cover_path = app_dir
                .join("covers")
                .join(format!("{}.{}", cover_hash(path), extension));
            if !cover_path.exists() {
                fs::copy(&candidate, &cover_path).ok()?;
            }
            return Some(cover_path.to_string_lossy().to_string());
        }
    }
    None
}

fn upsert(
    conn: &Connection,
    path_string: &str,
    folder_id: i64,
    path: &Path,
    parsed: &ParsedTrack,
    size: i64,
    mtime: i64,
) -> Result<(), String> {
    let now = crate::db::now_secs();
    let file_name = path
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    conn.execute(
        r#"
        INSERT INTO tracks (
            path, folder_id, filename, title, artist, album, album_artist,
            duration_ms, track_no, year, genre, cover_path, format, size, mtime,
            added_at, updated_at, missing, media_type, chapters_json
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16, 0, ?17, ?18
        )
        ON CONFLICT(path) DO UPDATE SET
            folder_id = excluded.folder_id,
            filename = excluded.filename,
            title = excluded.title,
            artist = excluded.artist,
            album = excluded.album,
            album_artist = excluded.album_artist,
            duration_ms = excluded.duration_ms,
            track_no = excluded.track_no,
            year = excluded.year,
            genre = excluded.genre,
            cover_path = excluded.cover_path,
            format = excluded.format,
            size = excluded.size,
            mtime = excluded.mtime,
            updated_at = excluded.updated_at,
            missing = 0,
            media_type = excluded.media_type,
            chapters_json = excluded.chapters_json
        "#,
        params![
            path_string,
            folder_id,
            file_name,
            parsed.title,
            parsed.artist,
            parsed.album,
            parsed.album_artist,
            parsed.duration_ms,
            parsed.track_no,
            parsed.year,
            parsed.genre,
            parsed.cover_path,
            parsed.format,
            size,
            mtime,
            now,
            parsed.media_type,
            parsed.chapters_json
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
