use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chapter {
    pub title: String,
    pub start_ms: i64,
    pub end_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: i64,
    pub path: String,
    pub folder_id: Option<i64>,
    pub filename: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub duration_ms: i64,
    pub track_no: Option<i64>,
    pub year: Option<i64>,
    pub genre: Option<String>,
    pub cover_path: Option<String>,
    pub custom_cover_path: Option<String>,
    pub format: String,
    pub size: i64,
    pub added_at: i64,
    pub favorite: bool,
    pub missing: bool,
    pub group_key_override: Option<String>,
    pub group_name_override: Option<String>,
    pub media_type: String,
    pub chapters: Vec<Chapter>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub id: i64,
    pub name: String,
    pub track_ids: Vec<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: i64,
    pub path: String,
    pub recursive: bool,
    pub added_at: i64,
    pub last_scan_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub tracks: Vec<Track>,
    pub playlists: Vec<Playlist>,
    pub folders: Vec<Folder>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteTracksResult {
    pub deleted: usize,
    pub failed: Vec<String>,
    pub snapshot: Snapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackHash {
    pub track_id: i64,
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagEncodingIssue {
    pub track_id: i64,
    pub path: String,
    pub field: String,
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagEncodingResult {
    pub fixed: usize,
    pub snapshot: Snapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub added: usize,
    pub updated: usize,
    pub missing: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub current: usize,
    pub total: usize,
    pub path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MediaCandidate {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: i64,
    pub artwork_url: Option<String>,
    pub source: String,
    pub webpage_url: String,
    pub preview_url: Option<String>,
    pub download_url: Option<String>,
    pub query: String,
    pub quality: String,
    pub bitrate: i64,
    /// YouTube channel or uploader. MP3-site results leave this empty.
    pub channel: Option<String>,
    /// Canonical version markers such as `remix`, `instrumental`, `live`.
    pub version_tags: Vec<String>,
    /// Verified/official artist channel (YouTube only).
    pub is_official: bool,
    /// `matching::assess` score when expected artist/title were supplied.
    pub match_score: Option<f64>,
    /// Difference between the expected and candidate duration, if both known.
    pub duration_delta_ms: Option<i64>,
    /// `high`, `medium`, `low`, `reject` or `unknown`.
    pub confidence: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportTrack {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: i64,
    pub source_url: String,
    pub preview_url: Option<String>,
    pub download_url: Option<String>,
    pub query: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPlaylist {
    pub title: String,
    pub source: String,
    pub tracks: Vec<ImportTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub id: String,
    pub percent: f64,
    pub line: String,
    pub status: String,
    pub path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadQueueRow {
    pub id: String,
    pub kind: String,
    pub title: Option<String>,
    pub percent: f64,
    pub line: String,
    pub status: String,
    pub path: Option<String>,
    pub error: Option<String>,
    pub order_index: i64,
    pub cancellable: bool,
}

/// A download the user asked for. It is persisted before the worker starts, so
/// a killed app can resume the same entry after restart.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTask {
    pub id: String,
    pub kind: String,
    pub url: String,
    pub query: Option<String>,
    pub output_dir: String,
    pub file_name: Option<String>,
    pub expected_artist: Option<String>,
    pub expected_title: Option<String>,
    #[serde(default)]
    pub expected_duration_ms: Option<i64>,
    pub title: Option<String>,
    /// Desktop yt-dlp executable chosen in Settings. `None` uses the bundled
    /// sidecar. Android ignores it because the embedded library is used.
    pub ytdlp_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadHistoryItem {
    /// Download id (`download_queue.id`), not the autoincrement row id.
    pub id: String,
    pub title: String,
    pub line: String,
    pub status: String,
    pub path: Option<String>,
    pub error: Option<String>,
    pub finished_at: i64,
}

/// Global queue flags read by the UI on startup.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadQueueState {
    pub paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    pub path: String,
    pub title: String,
    pub directory: String,
}

/// Payload of the `download-complete` event. The worker emits it after the
/// finished file has been scanned into the library.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadComplete {
    pub id: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecognitionResult {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub artwork_url: Option<String>,
    pub source_url: Option<String>,
    pub query: String,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResult {
    pub track_id: i64,
    pub title: String,
    pub artist: String,
    pub file_name: String,
    pub path: String,
    pub text: String,
    pub source_url: Option<String>,
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsFile {
    pub file_name: String,
    pub title: String,
    pub path: String,
    pub size: i64,
    pub modified: i64,
}
