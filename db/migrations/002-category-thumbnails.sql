ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS thumbnail_data BYTEA,
  ADD COLUMN IF NOT EXISTS thumbnail_mime_type TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_revision UUID;
