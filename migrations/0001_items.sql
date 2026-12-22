CREATE TABLE items (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'saved')),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  colour TEXT NOT NULL DEFAULT '',
  pattern TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  original_key TEXT NOT NULL,
  clean_key TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX items_owner ON items (owner, status, created_at DESC);
