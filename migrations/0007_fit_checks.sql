-- How an item fits its owner: '', too_small, slightly_small, good, slightly_large or too_large.
ALTER TABLE items ADD COLUMN fits TEXT NOT NULL DEFAULT '';

-- Clothes that fit well, measured flat in cm. Size charts are compared with these.
-- Usually a wardrobe item; name and type are only used when there is no item.
CREATE TABLE yardsticks (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  item_id TEXT UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT '',
  measures TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX yardsticks_owner ON yardsticks (owner);

-- Something the owner is thinking of buying.
CREATE TABLE checks (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'reading' CHECK (state IN ('reading', 'read', 'failed')),
  status TEXT NOT NULL DEFAULT 'considering' CHECK (status IN ('considering', 'bought', 'skipped')),
  name TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  chart TEXT NOT NULL DEFAULT '',
  confirmed INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  yardstick_id TEXT,
  pref TEXT NOT NULL DEFAULT 'regular' CHECK (pref IN ('slim', 'regular', 'oversized')),
  bought_size TEXT NOT NULL DEFAULT '',
  item_id TEXT,
  job TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX checks_owner ON checks (owner, created_at DESC);
