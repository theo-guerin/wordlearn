use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct CharacterNote {
    pub hanzi: String,
    pub pinyin: String,
    pub meaning: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ExampleSource {
    pub sentence_id: i64,
    pub translation_id: i64,
    pub author: String,
    pub translator: String,
    pub sentence_license: String,
    pub translation_license: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Example {
    pub hanzi: String,
    #[serde(default)]
    pub pinyin: String,
    pub french: String,
    #[serde(default)]
    pub source: Option<ExampleSource>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct CardContent {
    pub hanzi: String,
    pub pinyin: String,
    pub meaning: String,
    pub breakdown: Vec<CharacterNote>,
    pub examples: Vec<Example>,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Serialize)]
pub struct Card {
    pub id: i64,
    #[serde(flatten)]
    pub content: CardContent,
    pub created_at: i64,
    pub updated_at: i64,
    pub revision: i64,
    pub due_at: i64,
    pub stage: i64,
    pub reviews: i64,
    pub remembered: i64,
}

#[derive(Debug, Deserialize)]
pub struct EditCard {
    #[serde(flatten)]
    pub content: CardContent,
    pub revision: i64,
}

#[derive(Debug, Deserialize)]
pub struct Review {
    pub remembered: bool,
    pub expected_reviews: i64,
}

pub const fn is_han(character: char) -> bool {
    matches!(character, '\u{3007}' | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}' | '\u{20000}'..='\u{2ffff}' | '\u{30000}'..='\u{323af}')
}

pub fn characters(word: &str) -> impl Iterator<Item = char> + '_ {
    word.chars().filter(|character| is_han(*character))
}

fn validate_text(value: &mut String, maximum: usize, required: bool) -> bool {
    *value = value.trim().to_owned();
    (!required || !value.is_empty()) && value.chars().count() <= maximum
}

impl CardContent {
    pub fn validate_word(&mut self) -> Result<(), &'static str> {
        if !validate_text(&mut self.hanzi, 48, true) || characters(&self.hanzi).next().is_none() {
            return Err(
                "Saisis un mot ou une expression en caractères chinois (48 caractères maximum).",
            );
        }
        if !validate_text(&mut self.pinyin, 180, true) {
            return Err("Renseigne le pinyin du mot (180 caractères maximum).");
        }
        if !validate_text(&mut self.meaning, 2000, true) {
            return Err("Renseigne son sens en français (2 000 caractères maximum).");
        }
        Ok(())
    }

    pub fn validate(&mut self) -> Result<(), &'static str> {
        self.validate_word()?;
        if !validate_text(&mut self.notes, 4000, false) {
            return Err("Les notes sont limitées à 4 000 caractères.");
        }

        let expected: Vec<_> = characters(&self.hanzi).collect();
        if expected.len() != self.breakdown.len() {
            return Err("Actualise la décomposition pour qu'elle corresponde au mot.");
        }
        for (note, character) in self.breakdown.iter_mut().zip(expected) {
            if note.hanzi != character.to_string() {
                return Err("Actualise la décomposition pour qu'elle corresponde au mot.");
            }
            if !validate_text(&mut note.pinyin, 180, false)
                || !validate_text(&mut note.meaning, 1500, false)
            {
                return Err("La description d'un caractère est trop longue.");
            }
        }

        if self.examples.len() > 12 {
            return Err("Tu peux enregistrer jusqu'à 12 phrases par fiche.");
        }
        for example in &mut self.examples {
            if !validate_text(&mut example.hanzi, 400, true)
                || characters(&example.hanzi).next().is_none()
                || !validate_text(&mut example.french, 600, true)
                || !validate_text(&mut example.pinyin, 400, false)
            {
                return Err(
                    "Chaque exemple doit comporter une phrase chinoise et sa traduction en français.",
                );
            }
            if let Some(source) = &example.source
                && (source.sentence_id <= 0
                    || source.translation_id <= 0
                    || !valid_license(&source.sentence_license)
                    || !valid_license(&source.translation_license)
                    || source.author.chars().count() > 100
                    || source.translator.chars().count() > 100
                    || source.author.is_empty()
                    || source.translator.is_empty())
            {
                return Err("La source d'un exemple est invalide.");
            }
        }
        Ok(())
    }
}

fn valid_license(value: &str) -> bool {
    matches!(value, "CC BY 2.0 FR" | "CC0 1.0")
}
