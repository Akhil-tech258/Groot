ALTER TABLE leads ADD COLUMN area TEXT;
ALTER TABLE leads ADD COLUMN found_at TEXT;
ALTER TABLE leads ADD COLUMN website_status TEXT NOT NULL DEFAULT 'not_verified'
  CHECK (website_status IN ('has_website', 'no_website', 'not_verified'));
ALTER TABLE leads ADD COLUMN social_links_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE leads ADD COLUMN external_id TEXT;
ALTER TABLE leads ADD COLUMN lat REAL;
ALTER TABLE leads ADD COLUMN lon REAL;
ALTER TABLE leads ADD COLUMN excluded INTEGER NOT NULL DEFAULT 0
  CHECK (excluded IN (0, 1));
ALTER TABLE leads ADD COLUMN dedupe_key TEXT;

UPDATE leads
SET found_at = created_at
WHERE found_at IS NULL;

UPDATE leads
SET website_status = CASE
  WHEN existing_website IS NOT NULL AND TRIM(existing_website) != '' THEN 'has_website'
  ELSE 'not_verified'
END;

UPDATE leads
SET area = COALESCE(city, '')
WHERE area IS NULL;

UPDATE leads
SET dedupe_key = LOWER(TRIM(business_name)) || '|' || LOWER(TRIM(COALESCE(NULLIF(address, ''), COALESCE(area, city, ''))))
WHERE dedupe_key IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_dedupe_key ON leads(dedupe_key);
CREATE INDEX IF NOT EXISTS idx_leads_website_status ON leads(website_status);
CREATE INDEX IF NOT EXISTS idx_leads_excluded ON leads(excluded);
CREATE INDEX IF NOT EXISTS idx_leads_area ON leads(area);

CREATE TABLE IF NOT EXISTS osm_search_cache (
  cache_key TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  area TEXT NOT NULL,
  resolved_area TEXT NOT NULL,
  search_scope_note TEXT,
  results_json TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_osm_search_cache_expires_at ON osm_search_cache(expires_at);
