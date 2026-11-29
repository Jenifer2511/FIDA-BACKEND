CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  parent TEXT NOT NULL CHECK (parent IN ('women', 'accessories')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS categories_name_case_insensitive_idx
  ON categories (lower(name));

CREATE INDEX IF NOT EXISTS categories_parent_name_idx
  ON categories (parent, name);

INSERT INTO categories (id, name, parent)
VALUES
  ('builtin-women-kurtis', 'Kurtis', 'women'),
  ('builtin-women-lehengas', 'Lehengas', 'women'),
  ('builtin-women-sarees', 'Sarees', 'women'),
  ('builtin-women-daily-wears', 'Daily Wears', 'women'),
  ('builtin-women-premium-abayas', 'Premium Abayas', 'women'),
  ('builtin-women-wedding-collections', 'Wedding Collections', 'women')
ON CONFLICT DO NOTHING;
