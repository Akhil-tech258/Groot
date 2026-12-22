-- Lead Finder correction & addition:
-- Real data only fields (opening hours, optional rating/reviews, multi-source list),
-- phone raw/normalized/type classification, and default-off Google Maps (unofficial) settings.

CREATE TABLE IF NOT EXISTS lead_finder_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  default_country_code TEXT NOT NULL DEFAULT '91',
  google_maps_enabled INTEGER NOT NULL DEFAULT 0 CHECK (google_maps_enabled IN (0, 1)),
  google_maps_headless INTEGER NOT NULL DEFAULT 0 CHECK (google_maps_headless IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO lead_finder_settings (id, default_country_code, google_maps_enabled, google_maps_headless)
VALUES (1, '91', 0, 0);

ALTER TABLE leads ADD COLUMN phone_raw TEXT;
ALTER TABLE leads ADD COLUMN phone_normalized TEXT;
ALTER TABLE leads ADD COLUMN phone_type TEXT NOT NULL DEFAULT 'unknown'
  CHECK (phone_type IN ('mobile', 'landline', 'unknown'));

ALTER TABLE leads ADD COLUMN whatsapp_raw TEXT;
ALTER TABLE leads ADD COLUMN whatsapp_normalized TEXT;
ALTER TABLE leads ADD COLUMN whatsapp_type TEXT NOT NULL DEFAULT 'unknown'
  CHECK (whatsapp_type IN ('mobile', 'landline', 'unknown'));

ALTER TABLE leads ADD COLUMN opening_hours TEXT;
ALTER TABLE leads ADD COLUMN rating REAL
  CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5));
ALTER TABLE leads ADD COLUMN review_count INTEGER
  CHECK (review_count IS NULL OR review_count >= 0);
ALTER TABLE leads ADD COLUMN sources_json TEXT NOT NULL DEFAULT '[]';

-- Backfill raw phone text and sources array for existing leads without guessing or fabricating values.
UPDATE leads
SET phone_raw = phone
WHERE phone IS NOT NULL AND phone_raw IS NULL;

UPDATE leads
SET whatsapp_raw = whatsapp
WHERE whatsapp IS NOT NULL AND whatsapp_raw IS NULL;

UPDATE leads
SET sources_json = json_array(COALESCE(NULLIF(TRIM(source), ''), 'Manual'))
WHERE sources_json = '[]';
