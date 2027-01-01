use rusqlite::Connection;
#[cfg(debug_assertions)]
use rusqlite::params;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

const SCHEMA: &str = r#"
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL UNIQUE,
    recursive INTEGER NOT NULL DEFAULT 1,
    added_at INTEGER NOT NULL,
    last_scan_at INTEGER
);

CREATE TABLE IF NOT EXISTS tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL UNIQUE,
    folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
    filename TEXT NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT NOT NULL,
    album_artist TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    track_no INTEGER,
    year INTEGER,
    genre TEXT,
    cover_path TEXT,
    custom_cover_path TEXT,
    format TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    mtime INTEGER NOT NULL DEFAULT 0,
    added_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    missing INTEGER NOT NULL DEFAULT 0,
    media_type TEXT NOT NULL DEFAULT 'music',
    chapters_json TEXT
);

CREATE TABLE IF NOT EXISTS favorites (
    track_id INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
    added_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_items (
    playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, track_id)
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS download_queue (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    query TEXT,
    output_dir TEXT NOT NULL DEFAULT '',
    file_name TEXT,
    expected_artist TEXT,
    expected_title TEXT,
    expected_duration_ms INTEGER,
    title TEXT,
    ytdlp_path TEXT,
    status TEXT NOT NULL DEFAULT 'queued',
    percent REAL NOT NULL DEFAULT 0,
    line TEXT NOT NULL DEFAULT '',
    path TEXT,
    error TEXT,
    order_index INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0,
    finished_at INTEGER
);

CREATE TABLE IF NOT EXISTS download_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    download_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    line TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    path TEXT,
    error TEXT,
    finished_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_tracks_folder ON tracks(folder_id);
CREATE INDEX IF NOT EXISTS idx_tracks_added ON tracks(added_at);
CREATE INDEX IF NOT EXISTS idx_playlist_items_playlist ON playlist_items(playlist_id);
CREATE INDEX IF NOT EXISTS idx_download_queue_order ON download_queue(order_index);
CREATE INDEX IF NOT EXISTS idx_download_history_finished ON download_history(finished_at);
"#;

pub fn init(app_dir: &Path) -> Result<Connection, Box<dyn std::error::Error>> {
    std::fs::create_dir_all(app_dir)?;
    std::fs::create_dir_all(app_dir.join("covers"))?;
    std::fs::create_dir_all(app_dir.join("covers").join("custom"))?;
    std::fs::create_dir_all(app_dir.join("backgrounds"))?;

    let conn = Connection::open(app_dir.join("nova.db"))?;
    conn.execute_batch("PRAGMA journal_mode = WAL;")?;
    // The queue worker writes through its own connection; wait for a short
    // writer instead of failing a UI command with SQLITE_BUSY.
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    apply_schema(&conn)?;

    #[cfg(debug_assertions)]
    seed_dev_folder(&conn)?;

    Ok(conn)
}

/// Creates every table and applies forward-only column migrations. Both the
/// app database and the in-memory unit tests go through this function so the
/// test schema cannot drift from the shipped one.
pub(crate) fn apply_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(SCHEMA)?;
    // Hiding tracks was removed: dropping the legacy table makes every
    // previously hidden track visible again without touching its file.
    conn.execute("DROP TABLE IF EXISTS hidden_tracks", [])?;
    ensure_track_columns(conn)?;
    ensure_download_queue_columns(conn)?;
    Ok(())
}

fn ensure_download_queue_columns(conn: &Connection) -> rusqlite::Result<()> {
    let mut stmt = conn.prepare("PRAGMA table_info(download_queue)")?;
    let columns = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;

    if !columns.iter().any(|column| column == "ytdlp_path") {
        conn.execute("ALTER TABLE download_queue ADD COLUMN ytdlp_path TEXT", [])?;
    }
    if !columns.iter().any(|column| column == "expected_duration_ms") {
        conn.execute(
            "ALTER TABLE download_queue ADD COLUMN expected_duration_ms INTEGER",
            [],
        )?;
    }

    Ok(())
}

fn ensure_track_columns(conn: &Connection) -> rusqlite::Result<()> {
    let mut stmt = conn.prepare("PRAGMA table_info(tracks)")?;
    let columns = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;

    if !columns.iter().any(|column| column == "group_key_override") {
        conn.execute("ALTER TABLE tracks ADD COLUMN group_key_override TEXT", [])?;
    }
    if !columns.iter().any(|column| column == "group_name_override") {
        conn.execute(
            "ALTER TABLE tracks ADD COLUMN group_name_override TEXT",
            [],
        )?;
    }
    if !columns.iter().any(|column| column == "media_type") {
        conn.execute(
            "ALTER TABLE tracks ADD COLUMN media_type TEXT NOT NULL DEFAULT 'music'",
            [],
        )?;
    }
    if !columns.iter().any(|column| column == "chapters_json") {
        conn.execute("ALTER TABLE tracks ADD COLUMN chapters_json TEXT", [])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_legacy_hidden_tracks_and_keeps_tracks() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        conn.execute(
            r#"
            INSERT INTO tracks
                (path, filename, title, artist, album, album_artist, added_at, updated_at)
            VALUES
                ('/music/kept.mp3', 'kept.mp3', 'Kept', 'Artist', 'Album', 'Artist', 1, 1)
            "#,
            [],
        )
        .unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE hidden_tracks (
                track_id INTEGER PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
                hidden_at INTEGER NOT NULL,
                reason TEXT
            );
            INSERT INTO hidden_tracks (track_id, hidden_at, reason)
            VALUES (1, 1, 'album');
            "#,
        )
        .unwrap();

        apply_schema(&conn).unwrap();

        let hidden_tables: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'hidden_tracks'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let snapshot = crate::commands::snapshot(&conn).unwrap();
        let foreign_key_errors: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM pragma_foreign_key_check",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(hidden_tables, 0);
        assert_eq!(snapshot.tracks.len(), 1);
        assert_eq!(snapshot.tracks[0].path, "/music/kept.mp3");
        assert_eq!(foreign_key_errors, 0);
    }
}

#[cfg(debug_assertions)]
fn seed_dev_folder(conn: &Connection) -> rusqlite::Result<()> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM folders", [], |row| row.get(0))?;
    if count > 0 {
        return Ok(());
    }

    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    if let Some(root) = manifest.parent() {
        let music = root.join("Music");
        if music.is_dir() {
            let path = dunce::canonicalize(&music).unwrap_or(music);
            conn.execute(
                "INSERT OR IGNORE INTO folders (path, recursive, added_at) VALUES (?1, 1, ?2)",
                params![path.to_string_lossy().to_string(), now_secs()],
            )?;
        }
    }
    Ok(())
}
