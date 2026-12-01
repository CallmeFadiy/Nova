//! Version-aware matching for downloaded tracks.
//!
//! The old matcher treated `Song` and `Song (Remix)` as a perfect match because
//! one string contained the other. This module compares the base title, the
//! version signature, the artist and (when available) the duration separately,
//! so a remix, instrumental, cover or live version cannot pass as the plain
//! recording.

use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Confidence {
    High,
    Medium,
    Low,
    Reject,
}

impl Confidence {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::High => "high",
            Self::Medium => "medium",
            Self::Low => "low",
            Self::Reject => "reject",
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct ExpectedTrack<'a> {
    pub artist: Option<&'a str>,
    pub title: &'a str,
    pub duration_ms: Option<i64>,
}

#[derive(Debug, Clone, Copy)]
pub struct CandidateTrack<'a> {
    pub artist: Option<&'a str>,
    pub title: &'a str,
    pub channel: Option<&'a str>,
    pub duration_ms: Option<i64>,
    pub verified: bool,
}

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct MatchAssessment {
    pub score: f64,
    pub title_score: f64,
    pub artist_score: f64,
    pub duration_delta_ms: Option<i64>,
    pub candidate_versions: Vec<String>,
    pub version_ok: bool,
    pub artist_ok: bool,
    pub duration_ok: bool,
    pub official_channel: bool,
    pub confidence: Confidence,
}

const STRONG_MARKERS: &[(&str, &str)] = &[
    ("bass boosted", "bass boosted"),
    ("instrumental", "instrumental"),
    ("instrumentals", "instrumental"),
    ("instrumental version", "instrumental"),
    ("backing track", "instrumental"),
    ("minusovka", "instrumental"),
    ("minus", "instrumental"),
    ("минусовка", "instrumental"),
    ("минус", "instrumental"),
    ("karaoke", "karaoke"),
    ("караоке", "karaoke"),
    ("mashup", "mashup"),
    ("bootleg", "bootleg"),
    ("nightcore", "nightcore"),
    ("sped up", "sped up"),
    ("speed up", "sped up"),
    ("slowed", "slowed"),
    ("reverb", "reverb"),
    ("8d", "8d"),
    ("acapella", "acapella"),
    ("акапелла", "acapella"),
    ("ai cover", "ai cover"),
    ("remix", "remix"),
    ("remixed", "remix"),
    ("rmx", "remix"),
];

const WEAK_MARKERS: &[(&str, &str)] = &[
    ("radio edit", "radio edit"),
    ("extended", "extended"),
    ("acoustic", "acoustic"),
    ("акустика", "acoustic"),
    ("акустическая", "acoustic"),
    ("live", "live"),
    ("concert", "live"),
    ("концерт", "live"),
    ("cover", "cover"),
    ("кавер", "cover"),
    ("edit", "edit"),
    ("demo", "demo"),
    ("parody", "parody"),
    ("пародия", "parody"),
    ("remaster", "remaster"),
    ("remastered", "remaster"),
    ("vip", "vip"),
    ("flip", "flip"),
];

const NOISE_WORDS: &[&str] = &[
    "the",
    "a",
    "an",
    "and",
    "amp",
    "feat",
    "ft",
    "prod",
    "by",
    "official",
    "video",
    "audio",
    "lyrics",
    "lyric",
    "topic",
    "music",
    "me",
    "of",
    "to",
    "in",
    "on",
    "for",
    "with",
    "visualizer",
    "hd",
    "hq",
    "4k",
    "explicit",
    "clean",
    "version",
    "версия",
];

const FEATURE_MARKERS: &[&str] = &["feat", "ft", "при уч", "with"];

fn normalized(value: &str) -> String {
    value
        .to_lowercase()
        .replace('ё', "е")
        .chars()
        .map(|character| {
            if character.is_alphanumeric() {
                character
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn contains_phrase(haystack: &str, needle: &str) -> bool {
    let haystack = format!(" {haystack} ");
    let needle = format!(" {needle} ");
    haystack.contains(&needle)
}

fn bracket_segments(value: &str) -> Vec<String> {
    let mut segments = Vec::new();
    let mut current = String::new();
    let mut closing: Option<char> = None;
    for character in value.chars() {
        match closing {
            Some(expected) => {
                if character == expected {
                    segments.push(current.trim().to_string());
                    current.clear();
                    closing = None;
                } else {
                    current.push(character);
                }
            }
            None => match character {
                '(' => {
                    closing = Some(')');
                    current.clear();
                }
                '[' => {
                    closing = Some(']');
                    current.clear();
                }
                '{' => {
                    closing = Some('}');
                    current.clear();
                }
                _ => {}
            },
        }
    }
    segments
}

fn suffix_segment(value: &str) -> Option<&str> {
    value.rsplit_once(" - ").map(|(_, suffix)| suffix.trim())
}

fn marker_in(markers: &[(&str, &str)], normalized_text: &str) -> Option<String> {
    let mut best: Option<(usize, String)> = None;
    for (needle, canonical) in markers {
        if contains_phrase(normalized_text, needle) {
            let position = normalized_text.find(needle).unwrap_or(usize::MAX);
            if best
                .as_ref()
                .map_or(true, |(best_position, _)| position < *best_position)
            {
                best = Some((position, (*canonical).to_string()));
            }
        }
    }
    best.map(|(_, canonical)| canonical)
}

/// Returns canonical version markers. Strong markers are detected anywhere;
/// weak markers (live, cover, edit, acoustic) only inside brackets or after a
/// ` - ` suffix, so a song actually called "Cover Me" is not misclassified.
pub fn version_tags(value: &str) -> Vec<String> {
    let lower = value.to_lowercase().replace('ё', "е");
    let segments = bracket_segments(&lower);
    let suffixes = suffix_segment(&lower).map(str::to_string);
    let mut tags = HashSet::new();

    let lowered_normalized = normalized(&lower);
    for (needle, canonical) in STRONG_MARKERS {
        if contains_phrase(&lowered_normalized, needle) {
            tags.insert((*canonical).to_string());
        }
    }

    for segment in segments
        .iter()
        .map(String::as_str)
        .chain(suffixes.as_deref().into_iter())
    {
        let segment_normalized = normalized(segment);
        if let Some(canonical) = marker_in(WEAK_MARKERS, &segment_normalized) {
            tags.insert(canonical);
        }
        for (needle, canonical) in STRONG_MARKERS {
            if contains_phrase(&segment_normalized, needle) {
                tags.insert((*canonical).to_string());
            }
        }
    }

    let mut tags = tags.into_iter().collect::<Vec<_>>();
    tags.sort();
    tags
}

fn segment_has_marker(value: &str) -> bool {
    let normalized_segment = normalized(value);
    STRONG_MARKERS
        .iter()
        .chain(WEAK_MARKERS.iter())
        .any(|(needle, _)| contains_phrase(&normalized_segment, needle))
}

/// A suffix such as `Live` or `Radio Edit` can be dropped from the base title.
/// A suffix that still carries song words (for example `Song (Live)`) is kept;
/// the bracket pass will remove only the version note.
fn is_pure_marker(value: &str) -> bool {
    if !segment_has_marker(value) {
        return false;
    }
    let mut rest = normalized(value);
    for (needle, _) in STRONG_MARKERS.iter().chain(WEAK_MARKERS.iter()) {
        rest = rest.replace(needle, " ");
    }
    rest.split_whitespace()
        .filter(|token| !NOISE_WORDS.contains(token))
        .count()
        == 0
}

fn is_removable_segment(segment: &str) -> bool {
    let normalized_segment = normalized(segment);
    if FEATURE_MARKERS
        .iter()
        .any(|marker| contains_phrase(&normalized_segment, marker))
    {
        return true;
    }
    if segment_has_marker(segment) {
        return true;
    }
    // Bracketed production notes that carry no title information.
    [
        "official video",
        "official audio",
        "official music video",
        "lyrics video",
        "lyric video",
        "visualizer",
        "audio",
        "video",
        "hd",
        "hq",
        "4k",
        "explicit",
        "clean",
    ]
    .iter()
    .any(|noise| normalized_segment == *noise)
}

/// Strips version/feature/noise brackets and a trailing version suffix, then
/// leaves the actual title words for token comparison.
pub fn base_title(value: &str) -> String {
    let mut text = value.to_string();

    if let Some((prefix, suffix)) = text.rsplit_once(" - ") {
        if is_pure_marker(suffix) {
            text = prefix.to_string();
        }
    }

    let mut result = String::new();
    let mut current = String::new();
    let mut closing: Option<char> = None;
    let mut pending = Vec::new();
    let mut index = 0;
    let chars = text.chars().collect::<Vec<_>>();
    while index < chars.len() {
        let character = chars[index];
        match closing {
            Some(expected) => {
                if character == expected {
                    if !is_removable_segment(&current) {
                        pending.push(current.clone());
                    }
                    current.clear();
                    closing = None;
                } else {
                    current.push(character);
                }
            }
            None => match character {
                '(' => {
                    closing = Some(')');
                    current.clear();
                    result.push(' ');
                }
                '[' => {
                    closing = Some(']');
                    current.clear();
                    result.push(' ');
                }
                '{' => {
                    closing = Some('}');
                    current.clear();
                    result.push(' ');
                }
                _ => result.push(character),
            },
        }
        index += 1;
    }
    if !current.is_empty() && !is_removable_segment(&current) {
        pending.push(current);
    }
    for segment in pending {
        result.push(' ');
        result.push_str(&segment);
    }

    // Drop a trailing `feat. ...` / `ft. ...` phrase that is not bracketed.
    let normalized_result = normalized(&result);
    for marker in [" feat ", " ft ", " при уч "] {
        if let Some(position) = format!(" {normalized_result} ").find(marker) {
            let keep = normalized_result[..position].trim();
            if !keep.is_empty() {
                return keep.to_string();
            }
        }
    }

    normalized(&result)
}

fn tokens(value: &str) -> HashSet<String> {
    normalized(value)
        .split(' ')
        .filter(|token| token.len() > 1 && !NOISE_WORDS.contains(token))
        .map(str::to_string)
        .collect()
}

fn token_f1(expected: &str, actual: &str) -> f64 {
    let expected_tokens = tokens(&base_title(expected));
    let actual_tokens = tokens(&base_title(actual));
    if expected_tokens.is_empty() || actual_tokens.is_empty() {
        return 0.0;
    }
    let common = expected_tokens.intersection(&actual_tokens).count();
    if common == 0 {
        return 0.0;
    }
    let precision = common as f64 / actual_tokens.len() as f64;
    let recall = common as f64 / expected_tokens.len() as f64;
    if precision + recall == 0.0 {
        0.0
    } else {
        2.0 * precision * recall / (precision + recall)
    }
}

fn clean_channel(value: &str) -> String {
    let mut channel = normalized(value);
    for suffix in [
        " topic",
        " vevo",
        " official",
        " official audio",
        " official video",
        " music",
        " records",
        " channel",
    ] {
        while channel.ends_with(suffix) {
            channel.truncate(channel.len() - suffix.len());
        }
    }
    channel.trim().to_string()
}

fn primary_artists(value: &str) -> Vec<String> {
    let mut text = value.to_lowercase().replace('ё', "е");
    for marker in [" feat. ", " feat ", " ft. ", " ft ", " при уч. ", " при уч "] {
        if let Some((left, _)) = text.split_once(marker) {
            text = left.to_string();
        }
    }
    text.split(['&', ',', ';', '/'])
        .flat_map(|part| part.split(" x "))
        .map(normalized)
        .filter(|part| !part.is_empty())
        .collect()
}

fn score_artist(expected: &str, candidate: &str) -> f64 {
    if candidate.is_empty() {
        return 0.0;
    }
    let expected_normalized = normalized(expected);
    if expected_normalized == candidate
        || contains_phrase(candidate, &expected_normalized)
        || contains_phrase(&expected_normalized, candidate)
    {
        return 1.0;
    }

    let primary = primary_artists(expected);
    if primary
        .iter()
        .any(|artist| artist == candidate || contains_phrase(candidate, artist))
    {
        return 1.0;
    }

    token_f1(&expected_normalized, candidate)
}

fn artist_match(expected: &str, candidate_artist: Option<&str>, channel: Option<&str>) -> f64 {
    let mut best: f64 = 0.0;
    if let Some(channel) = channel {
        let channel = clean_channel(channel);
        if !channel.is_empty() {
            best = best.max(score_artist(expected, &channel));
        }
    }
    if let Some(artist) = candidate_artist {
        let artist = clean_channel(artist);
        if !artist.is_empty() {
            best = best.max(score_artist(expected, &artist));
        }
    }
    best
}

fn is_negative_channel(channel: &str, expected_versions: &[String]) -> bool {
    let normalized_channel = normalized(channel);
    let negatives = [
        ("karaoke", "karaoke"),
        ("караоке", "karaoke"),
        ("instrumental", "instrumental"),
        ("минус", "instrumental"),
        ("cover", "cover"),
        ("кавер", "cover"),
        ("lyrics", "lyrics"),
        ("lyric", "lyrics"),
        ("nightcore", "nightcore"),
        ("8d", "8d"),
        ("bass boosted", "bass boosted"),
        ("sped up", "sped up"),
        ("slowed", "slowed"),
        ("remix", "remix"),
        ("parody", "parody"),
    ];
    negatives.iter().any(|(needle, canonical)| {
        contains_phrase(&normalized_channel, needle)
            && !expected_versions.iter().any(|tag| tag == canonical)
    })
}

fn is_official_channel(channel: &str, artist: Option<&str>, verified: bool) -> bool {
    if verified {
        return true;
    }
    let normalized_channel = normalized(channel);
    if normalized_channel.ends_with("topic") || normalized_channel.contains("vevo") {
        return true;
    }
    if contains_phrase(&normalized_channel, "official") {
        return true;
    }
    let Some(artist) = artist else {
        return false;
    };
    let normalized_artist = normalized(artist);
    !normalized_artist.is_empty()
        && (normalized_channel == normalized_artist
            || contains_phrase(&normalized_channel, &normalized_artist))
}

pub fn assess(expected: &ExpectedTrack<'_>, candidate: &CandidateTrack<'_>) -> MatchAssessment {
    let expected_versions = version_tags(expected.title);
    let candidate_versions = version_tags(candidate.title);
    let version_ok = expected_versions == candidate_versions;

    let title_score = token_f1(expected.title, candidate.title);
    let candidate_identity = candidate
        .channel
        .filter(|value| !value.trim().is_empty())
        .or(candidate.artist)
        .filter(|value| !value.trim().is_empty());
    let artist_score = expected
        .artist
        .filter(|value| !value.trim().is_empty())
        .map(|artist| artist_match(artist, candidate.artist, candidate.channel))
        .unwrap_or(1.0);
    let artist_known = candidate_identity.is_some();
    let artist_ok = expected.artist.is_none() || (artist_known && artist_score >= 0.8);
    let artist_mismatch = expected.artist.is_some() && artist_known && artist_score < 0.5;

    let duration_delta_ms = match (expected.duration_ms, candidate.duration_ms) {
        (Some(expected), Some(actual)) if expected > 0 && actual > 0 => {
            Some((expected - actual).abs())
        }
        _ => None,
    };
    let duration_ok = duration_delta_ms.map_or(true, |delta| delta <= 8_000);
    let duration_reject = duration_delta_ms.is_some_and(|delta| delta > 10_000);

    let channel = candidate_identity.unwrap_or_default();
    let official_channel = (candidate.channel.is_some() || candidate.verified)
        && is_official_channel(
            candidate.channel.unwrap_or(channel),
            expected.artist,
            candidate.verified,
        );
    let negative_channel = is_negative_channel(&channel, &expected_versions);

    let mut score = title_score * 0.62 + if artist_known { artist_score } else { 0.0 } * 0.30;
    if official_channel {
        score += 0.08;
    }
    if negative_channel {
        score -= 0.25;
    }
    if let Some(delta) = duration_delta_ms {
        if delta <= 4_000 {
            score += 0.05;
        } else if delta <= 8_000 {
            score += 0.02;
        }
    }
    let score = score.clamp(0.0, 1.0);

    let confidence = if !version_ok
        || artist_mismatch
        || duration_reject
        || title_score < 0.55
        || negative_channel
    {
        Confidence::Reject
    } else if artist_ok && title_score >= 0.85 && duration_ok && !negative_channel {
        let duration_is_close = duration_delta_ms.is_some_and(|delta| delta <= 4_000);
        let official_without_duration = duration_delta_ms.is_none() && official_channel;
        if duration_is_close || official_without_duration {
            Confidence::High
        } else {
            Confidence::Medium
        }
    } else if artist_ok && title_score >= 0.70 && duration_ok {
        Confidence::Medium
    } else {
        Confidence::Low
    };

    MatchAssessment {
        score,
        title_score,
        artist_score,
        duration_delta_ms,
        candidate_versions,
        version_ok,
        artist_ok,
        duration_ok,
        official_channel,
        confidence,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn expected<'a>(artist: &'a str, title: &'a str) -> ExpectedTrack<'a> {
        ExpectedTrack {
            artist: Some(artist),
            title,
            duration_ms: Some(180_000),
        }
    }

    fn candidate<'a>(artist: &'a str, title: &'a str) -> CandidateTrack<'a> {
        CandidateTrack {
            artist: Some(artist),
            title,
            channel: Some(artist),
            duration_ms: Some(180_000),
            verified: false,
        }
    }

    #[test]
    fn plain_title_rejects_remix_candidate() {
        let assessment = assess(&expected("Artist", "Song"), &candidate("Artist", "Song (Remix)"));
        assert!(!assessment.version_ok);
        assert_eq!(assessment.confidence, Confidence::Reject);
    }

    #[test]
    fn matching_remix_is_accepted_when_requested() {
        let assessment = assess(
            &expected("Artist", "Song (Remix)"),
            &candidate("Artist", "Song (Remix)"),
        );
        assert!(assessment.version_ok);
        assert_eq!(assessment.confidence, Confidence::High);
    }

    #[test]
    fn remix_does_not_satisfy_plain_request() {
        let assessment = assess(
            &expected("Artist", "Song"),
            &candidate("Artist", "Song (Instrumental)"),
        );
        assert!(!assessment.version_ok);
        assert_eq!(assessment.confidence, Confidence::Reject);
    }

    #[test]
    fn russian_minus_is_rejected() {
        let assessment = assess(&expected("Тони Раут", "Цирк"), &candidate("Тони Раут", "Цирк (минус)"));
        assert!(!assessment.version_ok);
        assert_eq!(assessment.confidence, Confidence::Reject);
    }

    #[test]
    fn featured_artist_does_not_break_artist_match() {
        let assessment = assess(
            &expected("Artist", "Song"),
            &candidate("Artist feat. Guest", "Song"),
        );
        assert!(assessment.artist_ok);
        assert!(assessment.artist_score >= 0.8);
    }

    #[test]
    fn wrong_artist_is_rejected_even_with_same_title() {
        let assessment = assess(&expected("NLO", "Stream"), &candidate("EBEN", "Stream"));
        assert!(assessment.artist_score < 0.5);
        assert_eq!(assessment.confidence, Confidence::Reject);
    }

    #[test]
    fn duration_over_ten_seconds_is_rejected() {
        let mut other = candidate("Artist", "Song");
        other.duration_ms = Some(195_000);
        let assessment = assess(&expected("Artist", "Song"), &other);
        assert_eq!(assessment.duration_delta_ms, Some(15_000));
        assert_eq!(assessment.confidence, Confidence::Reject);
    }

    #[test]
    fn unknown_duration_is_not_rejected() {
        let mut other = candidate("Artist", "Song");
        other.duration_ms = None;
        let assessment = assess(&expected("Artist", "Song"), &other);
        assert!(assessment.duration_ok);
        assert_ne!(assessment.confidence, Confidence::Reject);
    }

    #[test]
    fn strips_version_suffix_and_brackets() {
        assert_eq!(base_title("Song - Live"), "song");
        assert_eq!(base_title("Song (Live)"), "song");
        assert_eq!(base_title("Song [Radio Edit]"), "song");
        assert_eq!(version_tags("Song - Live"), vec!["live".to_string()]);
        assert_eq!(version_tags("Song (Live)"), vec!["live".to_string()]);
        assert!(version_tags("Live and Let Die").is_empty());
    }

    #[test]
    fn official_channel_beats_karaoke() {
        let mut official = candidate("Artist", "Song");
        official.channel = Some("Artist - Topic");
        official.verified = true;
        let mut karaoke = candidate("Artist", "Song");
        karaoke.channel = Some("Karaoke Hits");
        let good = assess(&expected("Artist", "Song"), &official);
        let bad = assess(&expected("Artist", "Song"), &karaoke);
        assert_eq!(good.confidence, Confidence::High);
        assert_eq!(bad.confidence, Confidence::Reject);
    }
}
