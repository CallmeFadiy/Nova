/// Repairs text that was decoded with the wrong encoding.
///
/// Real-world music tags hit several different failure modes:
/// - Windows-1251 bytes interpreted as Latin-1 (`Áðóòàëèòè`);
/// - UTF-8 bytes interpreted as Latin-1 (`Ð‘Ñ€ÑƒÑ‚Ð°Ð»Ð¸Ñ‚Ð¸`);
/// - UTF-8 bytes interpreted as Windows-1251 (`Р‘СЂСѓС‚Р°Р»РёС‚Рё`);
/// - UTF-16LE bytes interpreted as UTF-16BE (`\u{2204}\u{3e04}...`).
///
/// The first two are recoverable from the visible code points; the last two
/// are byte-order or code-page mistakes that need an explicit round-trip.
pub fn repair_mojibake(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Some(repaired) = repair_utf16_byte_swap(value) {
        return Some(repaired);
    }
    if let Some(repaired) = repair_utf8_read_as_cp1251(value) {
        return Some(repaired);
    }
    repair_latin1_mojibake(value)
}

/// UTF-16LE text read as UTF-16BE (or the reverse) keeps every code unit but
/// swaps its bytes. Cyrillic `Т` (U+0422) becomes U+2204, for example.
fn repair_utf16_byte_swap(value: &str) -> Option<String> {
    if value.chars().any(|character| character as u32 > 0xFFFF) {
        return None;
    }

    let mut candidate = String::with_capacity(value.len());
    let mut changed = false;
    for character in value.chars() {
        let code = character as u32;
        let swapped = ((code & 0xFF) << 8) | (code >> 8);
        let Some(character) = char::from_u32(swapped) else {
            return None;
        };
        if swapped != code {
            changed = true;
        }
        candidate.push(character);
    }
    if !changed {
        return None;
    }

    let candidate = candidate
        .trim_start_matches(|character| matches!(character, '\u{FEFF}' | '\u{FFFE}'))
        .to_string();
    if candidate.is_empty() || candidate.chars().any(is_bad_character) {
        return None;
    }

    let original_cyrillic = count_cyrillic(value);
    let candidate_cyrillic = count_cyrillic(&candidate);
    let original_latin = count_ascii_letters(value);
    let candidate_latin = count_ascii_letters(&candidate);
    let cyrillic_improved = candidate_cyrillic >= 3 && candidate_cyrillic > original_cyrillic;
    let latin_improved = candidate_latin >= 3 && original_latin == 0;

    if (cyrillic_improved || latin_improved) && textual_ratio(&candidate) >= 0.7 {
        Some(candidate)
    } else {
        None
    }
}

/// UTF-8 bytes read as Windows-1251 produce Cyrillic-looking mojibake such as
/// `РўРѕРЅРё`. Encode back to Windows-1251 and decode the bytes as UTF-8.
fn repair_utf8_read_as_cp1251(value: &str) -> Option<String> {
    let marker_count = value
        .chars()
        .filter(|character| matches!(character, 'Р' | 'С' | 'Ð' | 'Ñ'))
        .count();
    if marker_count < 2 {
        return None;
    }

    let (bytes, _, had_errors) = encoding_rs::WINDOWS_1251.encode(value);
    if had_errors {
        return None;
    }
    let candidate = std::str::from_utf8(&bytes).ok()?.to_string();
    if candidate == value || candidate.chars().any(is_bad_character) {
        return None;
    }
    if count_cyrillic(&candidate) < 3 {
        return None;
    }
    let candidate_markers = candidate
        .chars()
        .filter(|character| matches!(character, 'Р' | 'С' | 'Ð' | 'Ñ'))
        .count();
    if candidate_markers >= marker_count {
        return None;
    }
    Some(candidate)
}

fn repair_latin1_mojibake(value: &str) -> Option<String> {
    let suspicious = value
        .chars()
        .filter(|character| (0x80..=0xFF).contains(&(*character as u32)))
        .count();
    let original_cyrillic = count_cyrillic(value);
    if suspicious < 2 || original_cyrillic > 0 {
        return None;
    }

    let mut bytes = Vec::with_capacity(value.len());
    for character in value.chars() {
        let code = character as u32;
        if code > 0xFF {
            return None;
        }
        bytes.push(code as u8);
    }

    // UTF-8 bytes read as Latin-1 are often valid UTF-8 once reconstructed.
    // Prefer that interpretation when it produces Cyrillic text.
    if let Ok(candidate) = std::str::from_utf8(&bytes) {
        let cyrillic = count_cyrillic(candidate);
        if cyrillic >= 3 && candidate != value && !candidate.chars().any(is_bad_character) {
            return Some(candidate.to_string());
        }
    }

    let (candidate, _, had_errors) = encoding_rs::WINDOWS_1251.decode(&bytes);
    if had_errors {
        return None;
    }
    let candidate = candidate.into_owned();
    if candidate == value || candidate.chars().any(is_bad_character) {
        return None;
    }
    if count_cyrillic(&candidate) < 3 {
        return None;
    }
    Some(candidate)
}

fn count_cyrillic(value: &str) -> usize {
    value
        .chars()
        .filter(|character| is_cyrillic(*character))
        .count()
}

fn count_ascii_letters(value: &str) -> usize {
    value
        .chars()
        .filter(|character| character.is_ascii_alphabetic())
        .count()
}

fn textual_ratio(value: &str) -> f64 {
    let mut total = 0usize;
    let mut textual = 0usize;
    for character in value.chars() {
        if character.is_whitespace() {
            continue;
        }
        total += 1;
        if character.is_ascii_alphanumeric()
            || is_cyrillic(character)
            || ".,!?;:'\"()-–—&/+[]{}#@%".contains(character)
        {
            textual += 1;
        }
    }
    if total == 0 {
        0.0
    } else {
        textual as f64 / total as f64
    }
}

fn is_cyrillic(character: char) -> bool {
    ('\u{0400}'..='\u{04FF}').contains(&character)
}

fn is_bad_character(character: char) -> bool {
    character.is_control()
        || matches!(character, '\u{FFFD}' | '\u{FFFE}' | '\u{FFFF}')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn latin1_string(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| *byte as char).collect()
    }

    fn utf16_swap(value: &str) -> String {
        value
            .chars()
            .map(|character| {
                let code = character as u32;
                char::from_u32(((code & 0xFF) << 8) | (code >> 8)).unwrap()
            })
            .collect()
    }

    #[test]
    fn repairs_windows_1251_read_as_latin1() {
        let original = latin1_string(&[
            0xC1, 0xF0, 0xF3, 0xF2, 0xE0, 0xEB, 0xE8, 0xF2, 0xE8,
        ]);
        assert_eq!(repair_mojibake(&original), Some("Бруталити".to_string()));
    }

    #[test]
    fn repairs_utf8_read_as_latin1() {
        let expected = "Суббота";
        let original = latin1_string(expected.as_bytes());
        assert_eq!(repair_mojibake(&original), Some(expected.to_string()));
    }

    #[test]
    fn repairs_utf8_read_as_cp1251() {
        let (bytes, _, _) = encoding_rs::UTF_8.encode("Тони Раут");
        let (original, _, _) = encoding_rs::WINDOWS_1251.decode(&bytes);
        assert_eq!(
            repair_mojibake(&original),
            Some("Тони Раут".to_string())
        );
    }

    #[test]
    fn repairs_utf16le_read_as_utf16be() {
        let original = utf16_swap("Тони Раут");
        assert_eq!(
            repair_mojibake(&original),
            Some("Тони Раут".to_string())
        );
    }

    #[test]
    fn repairs_byte_swapped_ascii() {
        let original = utf16_swap("SUPER Song");
        assert_eq!(
            repair_mojibake(&original),
            Some("SUPER Song".to_string())
        );
    }

    #[test]
    fn leaves_valid_latin_text_alone() {
        assert_eq!(repair_mojibake("Mötley Crüe"), None);
        assert_eq!(repair_mojibake("Café"), None);
        assert_eq!(repair_mojibake("Norma Tale"), None);
    }

    #[test]
    fn leaves_valid_cyrillic_text_alone() {
        assert_eq!(repair_mojibake("Тони Раут"), None);
        assert_eq!(repair_mojibake("Норма Тейл"), None);
    }

    #[test]
    fn leaves_valid_chinese_text_alone() {
        assert_eq!(repair_mojibake("音乐"), None);
    }
}
