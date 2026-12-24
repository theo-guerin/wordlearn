CREATE TABLE hellochinese_imports (
    id INTEGER PRIMARY KEY,
    screenshot_sha256 TEXT NOT NULL,
    cost_microusd INTEGER NOT NULL CHECK (cost_microusd >= 0),
    input_tokens INTEGER,
    output_tokens INTEGER,
    extraction TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX hellochinese_imports_screenshot ON hellochinese_imports (screenshot_sha256);
