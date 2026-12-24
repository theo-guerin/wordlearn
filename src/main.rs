mod dictionary;
mod hellochinese;
mod model;
mod store;

use std::{env, path::PathBuf, sync::Arc};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{StatusCode, header},
    response::{Html, IntoResponse, Response},
    routing::get,
};
use dictionary::{Candidate, Dictionary, Suggestions};
use model::{Card, CardContent, EditCard, Review, characters};
use serde::{Deserialize, Serialize};
use store::{Store, StoreError};
use tower_http::services::ServeDir;

#[derive(Clone, Debug)]
struct AppState {
    store: Store,
    dictionary: Arc<Dictionary>,
    hellochinese: Arc<hellochinese::HelloChineseImport>,
}

#[derive(Debug)]
struct ApiError {
    status: StatusCode,
    message: &'static str,
}

impl ApiError {
    const fn bad_request(message: &'static str) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            message,
        }
    }

    const fn missing_card() -> Self {
        Self {
            status: StatusCode::NOT_FOUND,
            message: "Cette fiche n’existe plus.",
        }
    }

    const fn conflict() -> Self {
        Self {
            status: StatusCode::CONFLICT,
            message: "Cette fiche a changé sur un autre appareil. Recharge-la pour continuer.",
        }
    }
}

impl From<StoreError> for ApiError {
    fn from(error: StoreError) -> Self {
        if let StoreError::Database(sqlx::Error::Database(ref cause)) = error
            && cause.is_unique_violation()
        {
            return Self {
                status: StatusCode::CONFLICT,
                message: "Cette fiche existe déjà dans ta collection.",
            };
        }
        tracing::error!(%error, "Erreur de la base de données");
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            message: "Impossible d'accéder à la collection pour le moment.",
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(serde_json::json!({"error": self.message})),
        )
            .into_response()
    }
}

#[derive(Debug, Serialize)]
struct Collection {
    cards: Vec<Card>,
}

#[derive(Debug, Deserialize)]
struct SearchQuery {
    #[serde(default)]
    q: String,
}

#[derive(Debug, Deserialize)]
struct SuggestionQuery {
    hanzi: String,
    #[serde(default)]
    pinyin: String,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing_subscriber::fmt().init();
    let data = path_from_env("WORDLEARN_DATABASE", "data/wordlearn.sqlite3");
    let language_data = path_from_env("WORDLEARN_DICTIONARY_DIR", "linguistic-data");
    let static_dir = path_from_env("WORDLEARN_STATIC_DIR", "static");
    let address = env::var("WORDLEARN_LISTEN").unwrap_or_else(|_| "127.0.0.1:8090".into());

    let state = AppState {
        store: Store::open(&data).await?,
        dictionary: Arc::new(Dictionary::load(&language_data)?),
        hellochinese: Arc::new(hellochinese::HelloChineseImport::from_env()?),
    };
    let router = app_router(state, static_dir);

    let listener = tokio::net::TcpListener::bind(&address).await?;
    tracing::info!(address = %listener.local_addr()?, "Wordlearn est prêt");
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

fn app_router(state: AppState, static_dir: PathBuf) -> Router {
    Router::new()
        .route("/", get(index))
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/cards", get(list_cards).post(create_card))
        .route(
            "/api/cards/{id}",
            get(get_card).put(edit_card).delete(delete_card),
        )
        .route("/api/cards/{id}/review", axum::routing::post(review_card))
        .route("/api/dictionary", get(search_dictionary))
        .route("/api/suggestions", get(dictionary_suggestions))
        .merge(hellochinese::routes())
        .nest_service(
            "/assets",
            ServeDir::new(static_dir).append_index_html_on_directories(false),
        )
        .layer(DefaultBodyLimit::max(256 * 1024))
        .with_state(state)
}

fn path_from_env(key: &str, default: &str) -> PathBuf {
    env::var_os(key).map_or_else(|| PathBuf::from(default), PathBuf::from)
}

async fn index() -> impl IntoResponse {
    (
        [(header::CACHE_CONTROL, "no-cache")],
        Html(include_str!("../static/index.html")),
    )
}

async fn list_cards(State(state): State<AppState>) -> Result<impl IntoResponse, ApiError> {
    let collection = Collection {
        cards: state.store.cards().await?,
    };
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(collection)))
}

async fn get_card(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<Json<Card>, ApiError> {
    state
        .store
        .card(id)
        .await?
        .map(Json)
        .ok_or_else(ApiError::missing_card)
}

async fn create_card(
    State(state): State<AppState>,
    Json(mut content): Json<CardContent>,
) -> Result<impl IntoResponse, ApiError> {
    content.validate().map_err(ApiError::bad_request)?;
    let card = state.store.create(&content).await?;
    Ok((StatusCode::CREATED, Json(card)))
}

async fn edit_card(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(mut edit): Json<EditCard>,
) -> Result<Json<Card>, ApiError> {
    edit.content.validate().map_err(ApiError::bad_request)?;
    state
        .store
        .edit(id, &edit)
        .await?
        .map(Json)
        .ok_or_else(ApiError::conflict)
}

async fn delete_card(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    if state.store.delete(id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::missing_card())
    }
}

async fn review_card(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(review): Json<Review>,
) -> Result<Json<Card>, ApiError> {
    state
        .store
        .review(id, &review)
        .await?
        .map(Json)
        .ok_or_else(ApiError::conflict)
}

async fn search_dictionary(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> Result<Json<Vec<Candidate>>, ApiError> {
    let query = query.q.trim();
    if query.is_empty() {
        return Ok(Json(Vec::new()));
    }
    if query.chars().count() > 100 {
        return Err(ApiError::bad_request(
            "La recherche est limitée à 100 caractères.",
        ));
    }
    Ok(Json(state.dictionary.search(query)))
}

async fn dictionary_suggestions(
    State(state): State<AppState>,
    Query(query): Query<SuggestionQuery>,
) -> Result<Json<Suggestions>, ApiError> {
    let word = query.hanzi.trim();
    if word.chars().count() > 48
        || characters(word).next().is_none()
        || query.pinyin.chars().count() > 180
    {
        return Err(ApiError::bad_request(
            "Saisis un mot en caractères chinois pour obtenir sa décomposition.",
        ));
    }
    Ok(Json(
        state.dictionary.suggestions(word, query.pinyin.trim()),
    ))
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        match signal(SignalKind::terminate()) {
            Ok(mut terminate) => {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {},
                    _ = terminate.recv() => {},
                }
                return;
            }
            Err(error) => tracing::warn!(%error, "Impossible d'écouter SIGTERM"),
        }
    }
    if let Err(error) = tokio::signal::ctrl_c().await {
        tracing::warn!(%error, "Impossible d'écouter Ctrl+C");
    }
}
