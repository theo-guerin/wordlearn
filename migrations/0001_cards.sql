CREATE TABLE cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hanzi TEXT NOT NULL,
    pinyin TEXT NOT NULL,
    meaning TEXT NOT NULL,
    category TEXT NOT NULL,
    breakdown TEXT NOT NULL,
    examples TEXT NOT NULL,
    notes TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
    revision INTEGER NOT NULL DEFAULT 0,
    due_at INTEGER NOT NULL DEFAULT (unixepoch()),
    stage INTEGER NOT NULL DEFAULT 0 CHECK (stage BETWEEN 0 AND 6),
    reviews INTEGER NOT NULL DEFAULT 0 CHECK (reviews >= 0),
    remembered INTEGER NOT NULL DEFAULT 0 CHECK (remembered BETWEEN 0 AND reviews),
    UNIQUE (hanzi, pinyin, meaning)
);

CREATE INDEX cards_due_at ON cards (due_at);
