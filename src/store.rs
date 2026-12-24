use std::{path::Path, time::Duration};

use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
};

use crate::model::{Card, CardContent, EditCard, Review};

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error(transparent)]
    Database(#[from] sqlx::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

#[derive(Clone, Debug)]
pub struct Store {
    pool: SqlitePool,
}

#[derive(Debug, sqlx::FromRow)]
struct StoredCard {
    id: i64,
    hanzi: String,
    pinyin: String,
    meaning: String,
    breakdown: String,
    examples: String,
    notes: String,
    created_at: i64,
    updated_at: i64,
    revision: i64,
    due_at: i64,
    stage: i64,
    reviews: i64,
    remembered: i64,
}

impl TryFrom<StoredCard> for Card {
    type Error = serde_json::Error;

    fn try_from(row: StoredCard) -> Result<Self, Self::Error> {
        Ok(Self {
            id: row.id,
            content: CardContent {
                hanzi: row.hanzi,
                pinyin: row.pinyin,
                meaning: row.meaning,
                breakdown: serde_json::from_str(&row.breakdown)?,
                examples: serde_json::from_str(&row.examples)?,
                notes: row.notes,
            },
            created_at: row.created_at,
            updated_at: row.updated_at,
            revision: row.revision,
            due_at: row.due_at,
            stage: row.stage,
            reviews: row.reviews,
            remembered: row.remembered,
        })
    }
}

impl Store {
    pub async fn open(path: &Path) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        if let Some(parent) = path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            std::fs::create_dir_all(parent)?;
        }
        let options = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(Duration::from_secs(5));
        let pool = SqlitePoolOptions::new()
            .max_connections(2)
            .connect_with(options)
            .await?;
        sqlx::migrate!().run(&pool).await?;
        Ok(Self { pool })
    }

    pub async fn cards(&self) -> Result<Vec<Card>, StoreError> {
        let rows = sqlx::query_as::<_, StoredCard>("SELECT * FROM cards ORDER BY id DESC")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows
            .into_iter()
            .map(Card::try_from)
            .collect::<Result<_, _>>()?)
    }

    pub async fn card(&self, id: i64) -> Result<Option<Card>, StoreError> {
        let row = sqlx::query_as::<_, StoredCard>("SELECT * FROM cards WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(Card::try_from).transpose()?)
    }

    pub async fn create(&self, content: &CardContent) -> Result<Card, StoreError> {
        // Migration 0001 requires a value in the legacy category column.
        let row = sqlx::query_as::<_, StoredCard>(
            "INSERT INTO cards (hanzi, pinyin, meaning, category, breakdown, examples, notes)
             VALUES (?, ?, ?, '', ?, ?, ?) RETURNING *",
        )
        .bind(&content.hanzi)
        .bind(&content.pinyin)
        .bind(&content.meaning)
        .bind(serde_json::to_string(&content.breakdown)?)
        .bind(serde_json::to_string(&content.examples)?)
        .bind(&content.notes)
        .fetch_one(&self.pool)
        .await?;
        Ok(Card::try_from(row)?)
    }

    pub async fn import_cards(&self, cards: &[CardContent]) -> Result<usize, StoreError> {
        let mut transaction = self.pool.begin().await?;
        let mut added = 0;
        for content in cards {
            let result = sqlx::query(
                "INSERT INTO cards (hanzi, pinyin, meaning, category, breakdown, examples, notes)
                 VALUES (?, ?, ?, '', ?, ?, ?)
                 ON CONFLICT(hanzi, pinyin, meaning) DO NOTHING",
            )
            .bind(&content.hanzi)
            .bind(&content.pinyin)
            .bind(&content.meaning)
            .bind(serde_json::to_string(&content.breakdown)?)
            .bind(serde_json::to_string(&content.examples)?)
            .bind(&content.notes)
            .execute(&mut *transaction)
            .await?;
            added += usize::from(result.rows_affected() != 0);
        }
        transaction.commit().await?;
        Ok(added)
    }

    pub async fn cached_screenshot(&self, hash: &str) -> Result<Option<String>, StoreError> {
        Ok(sqlx::query_scalar(
            "SELECT extraction FROM hellochinese_imports
             WHERE screenshot_sha256 = ? AND extraction IS NOT NULL
             ORDER BY id DESC LIMIT 1",
        )
        .bind(hash)
        .fetch_optional(&self.pool)
        .await?)
    }

    pub async fn screenshot_spend(&self) -> Result<i64, StoreError> {
        Ok(
            sqlx::query_scalar("SELECT coalesce(sum(cost_microusd), 0) FROM hellochinese_imports")
                .fetch_one(&self.pool)
                .await?,
        )
    }

    pub async fn reserve_screenshot(
        &self,
        hash: &str,
        cost: i64,
        budget: i64,
    ) -> Result<Option<i64>, StoreError> {
        // Check and reserve the budget atomically before an OpenAI generation.
        // An interrupted request retains its reservation until the cost is known.
        Ok(sqlx::query_scalar(
            "INSERT INTO hellochinese_imports (screenshot_sha256, cost_microusd)
             SELECT ?, ? WHERE ? <= ? - (
                 SELECT coalesce(sum(cost_microusd), 0) FROM hellochinese_imports
             ) RETURNING id",
        )
        .bind(hash)
        .bind(cost)
        .bind(cost)
        .bind(budget)
        .fetch_optional(&self.pool)
        .await?)
    }

    pub async fn finish_screenshot(
        &self,
        id: i64,
        cost: i64,
        input_tokens: Option<u32>,
        output_tokens: Option<u32>,
        extraction: Option<&str>,
    ) -> Result<(), StoreError> {
        sqlx::query(
            "UPDATE hellochinese_imports SET cost_microusd = ?, input_tokens = ?,
             output_tokens = ?, extraction = ? WHERE id = ?",
        )
        .bind(cost)
        .bind(input_tokens.map(i64::from))
        .bind(output_tokens.map(i64::from))
        .bind(extraction)
        .bind(id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn edit(&self, id: i64, edit: &EditCard) -> Result<Option<Card>, StoreError> {
        let content = &edit.content;
        let row = sqlx::query_as::<_, StoredCard>(
            "UPDATE cards SET hanzi = ?, pinyin = ?, meaning = ?, breakdown = ?,
             examples = ?, notes = ?, revision = revision + 1, updated_at = unixepoch()
             WHERE id = ? AND revision = ? RETURNING *",
        )
        .bind(&content.hanzi)
        .bind(&content.pinyin)
        .bind(&content.meaning)
        .bind(serde_json::to_string(&content.breakdown)?)
        .bind(serde_json::to_string(&content.examples)?)
        .bind(&content.notes)
        .bind(id)
        .bind(edit.revision)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(Card::try_from).transpose()?)
    }

    pub async fn delete(&self, id: i64) -> Result<bool, StoreError> {
        let result = sqlx::query("DELETE FROM cards WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() != 0)
    }

    pub async fn review(&self, id: i64, review: &Review) -> Result<Option<Card>, StoreError> {
        // The schedule and counters change in the same statement. An already
        // submitted grade cannot be applied again with the same review count.
        let row = sqlx::query_as::<_, StoredCard>(
            "UPDATE cards SET
               due_at = unixepoch() + CASE WHEN ?1 THEN
                 CASE stage
                   WHEN 0 THEN 86400
                   WHEN 1 THEN 259200
                   WHEN 2 THEN 604800
                   WHEN 3 THEN 1209600
                   WHEN 4 THEN 2592000
                   ELSE 5184000
                 END
               ELSE 600 END,
               stage = CASE WHEN ?1 THEN min(stage + 1, 6) ELSE 0 END,
               reviews = reviews + 1,
               remembered = remembered + ?1
             WHERE id = ?2 AND reviews = ?3 RETURNING *",
        )
        .bind(review.remembered)
        .bind(id)
        .bind(review.expected_reviews)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(Card::try_from).transpose()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{CharacterNote, Example};

    #[tokio::test]
    #[allow(
        clippy::panic_in_result_fn,
        reason = "Assertions intentionally fail this integration test"
    )]
    async fn collection_and_reviews_survive_reopening()
    -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let directory = tempfile::tempdir()?;
        let path = directory.path().join("test.sqlite3");
        let store = Store::open(&path).await?;
        let mut content = CardContent {
            hanzi: "火车".into(),
            pinyin: "huǒ chē".into(),
            meaning: "train".into(),
            breakdown: vec![
                CharacterNote {
                    hanzi: "火".into(),
                    pinyin: "huǒ".into(),
                    meaning: "feu".into(),
                },
                CharacterNote {
                    hanzi: "车".into(),
                    pinyin: "chē".into(),
                    meaning: "véhicule".into(),
                },
            ],
            examples: vec![Example {
                hanzi: "我坐火车。".into(),
                pinyin: String::new(),
                french: "Je prends le train.".into(),
                source: None,
            }],
            notes: String::new(),
        };
        content.validate()?;
        let card = store.create(&content).await?;
        // Simulate a card saved by the version that had grammatical categories.
        sqlx::query("UPDATE cards SET category = 'Nom' WHERE id = ?")
            .bind(card.id)
            .execute(&store.pool)
            .await?;
        let review = Review {
            remembered: true,
            expected_reviews: 0,
        };
        let graded = store
            .review(card.id, &review)
            .await?
            .expect("not yet graded");
        assert_eq!((graded.stage, graded.reviews, graded.remembered), (1, 1, 1));
        assert!(graded.due_at > card.due_at);
        assert!(store.review(card.id, &review).await?.is_none());

        content.notes = "Mon exemple".into();
        let edit = EditCard {
            content,
            revision: card.revision,
        };
        assert!(store.edit(card.id, &edit).await?.is_some());
        assert!(store.edit(card.id, &edit).await?.is_none());
        store.pool.close().await;

        let reopened = Store::open(&path).await?;
        let saved = reopened.card(card.id).await?.expect("persisted card");
        assert_eq!(saved.content.hanzi, "火车");
        assert_eq!(saved.content.breakdown.len(), 2);
        assert_eq!(saved.content.notes, "Mon exemple");
        assert_eq!(saved.reviews, 1);
        let legacy_category: String = sqlx::query_scalar("SELECT category FROM cards WHERE id = ?")
            .bind(card.id)
            .fetch_one(&reopened.pool)
            .await?;
        assert_eq!(legacy_category, "Nom");
        let forgotten = reopened
            .review(
                saved.id,
                &Review {
                    remembered: false,
                    expected_reviews: 1,
                },
            )
            .await?
            .expect("new review");
        assert_eq!(
            (forgotten.stage, forgotten.reviews, forgotten.remembered),
            (0, 2, 1)
        );
        assert!(forgotten.due_at < saved.due_at);
        assert!(reopened.delete(saved.id).await?);
        assert!(reopened.cards().await?.is_empty());
        Ok(())
    }
}
