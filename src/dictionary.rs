use std::{
    collections::{HashMap, HashSet},
    fs::File,
    io::{self, BufRead, BufReader},
    path::Path,
};

use serde::Serialize;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

use crate::model::{Example, characters};

#[derive(Clone, Debug, Serialize)]
pub struct Reading {
    pub pinyin: String,
    pub meanings: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct Candidate {
    pub hanzi: String,
    pub traditional: String,
    #[serde(flatten)]
    pub reading: Reading,
}

#[derive(Debug)]
struct Entry {
    hanzi: String,
    traditional: String,
    reading: Reading,
    search_pinyin: String,
    search_meanings: String,
}

#[derive(Debug, Serialize)]
pub struct CharacterSuggestion {
    pub hanzi: String,
    pub pinyin: String,
    pub meaning: String,
    pub readings: Vec<Reading>,
}

#[derive(Debug, Serialize)]
pub struct Suggestions {
    pub breakdown: Vec<CharacterSuggestion>,
    pub examples: Vec<Example>,
}

#[derive(Debug)]
pub struct Dictionary {
    entries: Vec<Entry>,
    by_word: HashMap<String, Vec<usize>>,
    examples: Vec<Example>,
}

impl Dictionary {
    pub fn load(directory: &Path) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let entries = load_entries(&directory.join("cfdict.u8"))?;
        let mut by_word: HashMap<String, Vec<usize>> = HashMap::new();
        for (index, entry) in entries.iter().enumerate() {
            by_word.entry(entry.hanzi.clone()).or_default().push(index);
        }

        let mut examples: Vec<Example> = Vec::new();
        for line in read_lines(&directory.join("examples.jsonl"))? {
            let line = line?;
            if !line.trim().is_empty() {
                examples.push(serde_json::from_str(&line)?);
            }
        }
        tracing::info!(
            words = entries.len(),
            examples = examples.len(),
            "Dictionnaires chargés"
        );

        Ok(Self {
            entries,
            by_word,
            examples,
        })
    }

    pub fn search(&self, query: &str) -> Vec<Candidate> {
        let is_chinese = characters(query).next().is_some();
        let folded = fold(query);
        if folded.trim().is_empty() {
            return Vec::new();
        }
        let pinyin = search_pinyin(query);
        let mut matches: Vec<_> = self
            .entries
            .iter()
            .filter_map(|entry| {
                let rank = if is_chinese {
                    chinese_rank(entry, query)
                } else {
                    latin_rank(entry, &folded, &pinyin)
                }?;
                Some((rank, entry))
            })
            .collect();
        matches.sort_by_cached_key(|(rank, entry)| (*rank, entry.hanzi.chars().count()));
        matches
            .into_iter()
            .take(30)
            .map(|(_, entry)| Candidate {
                hanzi: entry.hanzi.clone(),
                traditional: entry.traditional.clone(),
                reading: entry.reading.clone(),
            })
            .collect()
    }

    pub fn suggestions(&self, word: &str, pinyin: &str) -> Suggestions {
        let word_characters: Vec<_> = characters(word).collect();
        let mut syllables: Vec<_> = pinyin.split_whitespace().collect();
        let only_han = word.chars().count() == word_characters.len();
        if only_han
            && syllables.len() != word_characters.len()
            && let Some(reading) = self.spaced_reading(word, pinyin, word_characters.len())
        {
            syllables = reading.split_whitespace().collect();
        }
        // Word-level pinyin is contextual. Only associate syllables with characters
        // when there is exactly one syllable per character.
        let aligned = word_characters.len() == syllables.len() && only_han;
        let breakdown = word_characters
            .iter()
            .enumerate()
            .map(|(index, character)| {
                let contextual = aligned.then(|| syllables.get(index).copied()).flatten();
                self.character_suggestion(*character, contextual)
            })
            .collect();

        let mut seen = HashSet::new();
        let examples = self
            .examples
            .iter()
            .filter(|example| example.hanzi.contains(word) && seen.insert(example.hanzi.as_str()))
            .take(8)
            .cloned()
            .collect();
        Suggestions {
            breakdown,
            examples,
        }
    }

    fn spaced_reading(&self, word: &str, pinyin: &str, length: usize) -> Option<&str> {
        // Imported pinyin may join syllables. Recover the spacing only when a
        // word-level dictionary reading matches its spelling and tones exactly.
        let joined = unspaced_pinyin(pinyin);
        if joined.is_empty() {
            return None;
        }
        let mut matches = self
            .by_word
            .get(word)?
            .iter()
            .filter_map(|index| self.entries.get(*index))
            .map(|entry| entry.reading.pinyin.as_str())
            .filter(|reading| {
                reading.split_whitespace().count() == length && unspaced_pinyin(reading) == joined
            });
        let first = matches.next()?;
        matches.all(|reading| reading == first).then_some(first)
    }

    pub fn matches_reading(&self, word: &str, pinyin: &str) -> bool {
        let joined = unspaced_pinyin(pinyin);
        !joined.is_empty()
            && self.by_word.get(word).is_some_and(|indices| {
                indices
                    .iter()
                    .filter_map(|index| self.entries.get(*index))
                    .any(|entry| unspaced_pinyin(&entry.reading.pinyin) == joined)
            })
    }

    fn character_suggestion(
        &self,
        character: char,
        contextual: Option<&str>,
    ) -> CharacterSuggestion {
        let hanzi = character.to_string();
        let mut readings: Vec<Reading> = Vec::new();
        if let Some(indices) = self.by_word.get(&hanzi) {
            for entry in indices.iter().filter_map(|index| self.entries.get(*index)) {
                if let Some(reading) = readings
                    .iter_mut()
                    .find(|r| r.pinyin == entry.reading.pinyin)
                {
                    for meaning in &entry.reading.meanings {
                        if !reading.meanings.contains(meaning) {
                            reading.meanings.push(meaning.clone());
                        }
                    }
                } else {
                    readings.push(entry.reading.clone());
                }
            }
        }

        let contextual = contextual.map(display_pinyin);
        let selected = match contextual.as_deref() {
            Some(pinyin) => readings
                .iter()
                .find(|reading| reading.pinyin.eq_ignore_ascii_case(pinyin))
                .or_else(|| {
                    // A neutral tone in a word can differ from an isolated character.
                    let mut matching = readings
                        .iter()
                        .filter(|r| search_pinyin(&r.pinyin) == search_pinyin(pinyin));
                    let first = matching.next()?;
                    matching.next().is_none().then_some(first)
                }),
            None if readings.len() == 1 => readings.first(),
            None => None,
        };

        let pinyin =
            contextual.unwrap_or_else(|| selected.map_or_else(String::new, |r| r.pinyin.clone()));
        let meaning = selected.map_or_else(String::new, |r| practical_gloss(&r.meanings));
        CharacterSuggestion {
            hanzi,
            pinyin,
            meaning,
            readings,
        }
    }
}

fn unspaced_pinyin(value: &str) -> String {
    value
        .nfc()
        .filter(|character| !character.is_whitespace() && !matches!(character, '\'' | '’'))
        .flat_map(char::to_lowercase)
        .collect()
}

fn practical_gloss(meanings: &[String]) -> String {
    // Keep a manageable initial gloss. The editor offers all dictionary senses.
    meanings
        .iter()
        .take(3)
        .cloned()
        .collect::<Vec<_>>()
        .join(" / ")
}

fn read_lines(path: &Path) -> io::Result<impl Iterator<Item = io::Result<String>>> {
    Ok(BufReader::new(File::open(path)?).lines())
}

fn load_entries(path: &Path) -> io::Result<Vec<Entry>> {
    let mut entries = Vec::new();
    let mut pending = String::new();
    for line in read_lines(path)? {
        let line = line?;
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if !pending.is_empty() {
            pending.push(' ');
        }
        pending.push_str(line);
        // The published file contains a few entries spanning multiple lines.
        if pending.ends_with('/') {
            if let Some(entry) = parse_entry(&pending) {
                entries.push(entry);
            }
            pending.clear();
        }
    }
    if entries.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Le dictionnaire CFDICT est vide ou invalide",
        ));
    }
    Ok(entries)
}

fn parse_entry(line: &str) -> Option<Entry> {
    let (forms, rest) = line.split_once('[')?;
    let mut forms = forms.split_ascii_whitespace();
    let traditional = forms.next()?.to_owned();
    let hanzi = forms.next()?.to_owned();
    let (reading, definition) = rest.split_once(']')?;
    let pinyin = display_pinyin(reading);
    let meanings: Vec<_> = definition
        .trim()
        .split('/')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(str::to_owned)
        .collect();
    if pinyin.is_empty() || meanings.is_empty() || characters(&hanzi).next().is_none() {
        return None;
    }
    let search_pinyin = search_pinyin(&pinyin);
    let search_meanings = meanings
        .iter()
        .map(|meaning| fold(meaning))
        .collect::<Vec<_>>()
        .join("\n");
    Some(Entry {
        hanzi,
        traditional,
        reading: Reading { pinyin, meanings },
        search_pinyin,
        search_meanings,
    })
}

fn chinese_rank(entry: &Entry, query: &str) -> Option<u8> {
    if entry.hanzi == query || entry.traditional == query {
        Some(0)
    } else if entry.hanzi.starts_with(query) || entry.traditional.starts_with(query) {
        Some(1)
    } else if entry.hanzi.contains(query) || entry.traditional.contains(query) {
        Some(2)
    } else {
        None
    }
}

fn latin_rank(entry: &Entry, folded: &str, pinyin: &str) -> Option<u8> {
    let pinyin_exact = !pinyin.is_empty() && entry.search_pinyin == pinyin;
    let meaning_exact = entry
        .search_meanings
        .lines()
        .any(|meaning| meaning == folded);
    if pinyin_exact || meaning_exact {
        Some(0)
    } else if (!pinyin.is_empty() && entry.search_pinyin.starts_with(pinyin))
        || entry
            .search_meanings
            .lines()
            .any(|meaning| meaning.starts_with(folded))
    {
        Some(1)
    } else if entry.search_meanings.contains(folded) {
        Some(2)
    } else {
        None
    }
}

fn fold(value: &str) -> String {
    value
        .nfd()
        .filter(|character| !is_combining_mark(*character))
        .flat_map(char::to_lowercase)
        .collect()
}

fn search_pinyin(value: &str) -> String {
    fold(&display_pinyin(value))
        .chars()
        .filter_map(|character| match character {
            'v' => Some('u'),
            letter if letter.is_alphabetic() => Some(letter),
            _ => None,
        })
        .collect()
}

pub fn display_pinyin(value: &str) -> String {
    value
        .split_whitespace()
        .map(mark_tone)
        .collect::<Vec<_>>()
        .join(" ")
}

fn mark_tone(syllable: &str) -> String {
    let normalized = syllable.replace("u:", "ü").replace("U:", "Ü");
    let Some(tone) = normalized.chars().last() else {
        return normalized;
    };
    let mark = match tone {
        '1' => '\u{0304}',
        '2' => '\u{0301}',
        '3' => '\u{030c}',
        '4' => '\u{0300}',
        '0' | '5' => '\0',
        _ => return normalized,
    };
    let mut letters: Vec<_> = normalized.chars().collect();
    letters.pop();
    // Preserve unusual source transcriptions instead of guessing at their syllables.
    if letters.is_empty()
        || !letters
            .iter()
            .all(|c| c.is_ascii_alphabetic() || matches!(c, 'ü' | 'Ü' | 'ê' | 'Ê'))
    {
        return normalized;
    }
    for letter in &mut letters {
        if *letter == 'v' {
            *letter = 'ü';
        } else if *letter == 'V' {
            *letter = 'Ü';
        }
    }
    if mark == '\0' {
        return letters.into_iter().collect();
    }

    let lower: String = letters
        .iter()
        .flat_map(|letter| letter.to_lowercase())
        .collect();
    let position = lower
        .chars()
        .position(|c| c == 'a')
        .or_else(|| lower.chars().position(|c| matches!(c, 'e' | 'ê')))
        .or_else(|| {
            lower
                .contains("ou")
                .then(|| lower.chars().position(|c| c == 'o'))
                .flatten()
        })
        .or_else(|| {
            lower
                .chars()
                .enumerate()
                .filter(|(_, c)| matches!(c, 'i' | 'o' | 'u' | 'ü'))
                .map(|(index, _)| index)
                .last()
        })
        .or_else(|| lower.chars().position(|c| matches!(c, 'm' | 'n')));
    let Some(position) = position else {
        return normalized;
    };
    let mut result = String::new();
    for (index, letter) in letters.into_iter().enumerate() {
        result.push(letter);
        if index == position {
            result.push(mark);
        }
    }
    result.nfc().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numeric_tones_become_pinyin_marks() {
        assert_eq!(display_pinyin("huo3 che1"), "huǒ chē");
        assert_eq!(display_pinyin("nu:3 lve4 shui3 liu2"), "nǚ lüè shuǐ liú");
        assert_eq!(
            display_pinyin("Zhong1 guo2 xie4 xie5 ou3"),
            "Zhōng guó xiè xie ǒu"
        );
        assert_eq!(display_pinyin("chu1sheng1"), "chu1sheng1");
        assert_eq!(search_pinyin("huǒ chē"), "huoche");
        assert_eq!(search_pinyin("huo3 che1"), "huoche");
        assert_eq!(search_pinyin("huo3che1"), "huoche");
        assert_eq!(search_pinyin("lü"), search_pinyin("lv"));
    }

    #[test]
    fn dictionary_entry_keeps_alternative_meanings() {
        let entry = parse_entry("車 车 [che1] /véhicule/voiture/").expect("valid entry");
        assert_eq!(entry.reading.pinyin, "chē");
        assert_eq!(entry.reading.meanings, ["véhicule", "voiture"]);
        assert_eq!(chinese_rank(&entry, "車"), Some(0));
        assert_eq!(latin_rank(&entry, "vehicule", "vehicule"), Some(0));
    }

    #[test]
    fn bundled_dictionary_provides_contextual_character_readings() {
        let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("linguistic-data");
        let dictionary = Dictionary::load(&directory).expect("bundled resources are readable");
        let matches = dictionary.search("火車");
        let train = matches
            .iter()
            .find(|candidate| candidate.hanzi == "火车")
            .expect("train entry");
        assert_eq!(train.reading.pinyin, "huǒ chē");
        assert!(
            train
                .reading
                .meanings
                .iter()
                .any(|meaning| meaning == "train")
        );
        let details = dictionary.suggestions(&train.hanzi, &train.reading.pinyin);
        let vehicle = details
            .breakdown
            .iter()
            .find(|character| character.hanzi == "车")
            .expect("vehicle character");
        assert_eq!(vehicle.pinyin, "chē");
        assert!(vehicle.meaning.contains("véhicule"));
        assert!(
            vehicle
                .readings
                .iter()
                .any(|reading| reading.pinyin == "jū")
        );
        assert!(details.examples.len() >= 3);
        assert!(
            details
                .examples
                .iter()
                .all(|example| example.hanzi.contains("火车") && example.source.is_some())
        );
    }
}
