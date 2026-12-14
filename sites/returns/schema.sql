-- returns.93.fyi D1 schema. Data is loaded from Gmail by Claude, never committed.
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,              -- stable: account + store + order + line
  account TEXT,                     -- which Gmail inbox the order mail is in
  store TEXT NOT NULL,
  order_no TEXT,
  order_date TEXT,                  -- YYYY-MM-DD
  delivery_date TEXT,               -- YYYY-MM-DD or NULL
  item TEXT NOT NULL,
  size TEXT,
  color TEXT,
  qty INTEGER DEFAULT 1,
  price REAL,                       -- per line, as shown in the order mail
  card TEXT,                        -- e.g. "Amex 1008", last digits only
  amex_rp INTEGER DEFAULT 0,        -- 1 if the card had Amex Return Protection on the purchase date
  category TEXT,
  status TEXT DEFAULT 'ordered',    -- ordered, delivered, return_started, returned, refunded, cancelled
  status_note TEXT,
  store_deadline TEXT,              -- last day to return to the store
  store_rule TEXT,                  -- short wording of the rule used
  store_source TEXT,                -- email, policy, guess
  amex_deadline TEXT,               -- order date + 90 days when amex_rp = 1
  email_url TEXT,
  user_status TEXT,                 -- set on the site: keep, return, returned
  user_note TEXT,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS items_store_deadline ON items(store_deadline);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
