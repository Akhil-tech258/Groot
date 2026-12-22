CREATE TABLE leads_v4 (
  id TEXT PRIMARY KEY,
  business_name TEXT NOT NULL,
  owner_name TEXT,
  category TEXT NOT NULL DEFAULT 'other',
  city TEXT,
  address TEXT,
  area TEXT,
  phone TEXT,
  whatsapp TEXT,
  email TEXT,
  existing_website TEXT,
  website_status TEXT NOT NULL DEFAULT 'not_verified'
    CHECK (website_status IN ('has_website', 'no_website', 'not_verified')),
  social_links_json TEXT NOT NULL DEFAULT '{}',
  needs_website_reason TEXT,
  stage TEXT NOT NULL DEFAULT 'new'
    CHECK (stage IN ('new', 'contacted', 'replied', 'interested', 'prototype_sent', 'proposal_sent', 'won', 'lost')),
  source TEXT,
  external_id TEXT,
  lat REAL,
  lon REAL,
  found_at TEXT,
  notes TEXT,
  excluded INTEGER NOT NULL DEFAULT 0
    CHECK (excluded IN (0, 1)),
  dedupe_key TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO leads_v4 (
  id, business_name, owner_name, category, city, address, area,
  phone, whatsapp, email, existing_website, website_status, social_links_json,
  needs_website_reason, stage, source, external_id, lat, lon,
  found_at, notes, excluded, dedupe_key, created_at, updated_at
)
SELECT
  id,
  business_name,
  owner_name,
  category,
  city,
  address,
  area,
  phone,
  whatsapp,
  email,
  existing_website,
  website_status,
  social_links_json,
  needs_website_reason,
  CASE stage
    WHEN 'qualified' THEN 'new'
    WHEN 'proposal' THEN 'proposal_sent'
    WHEN 'archived' THEN 'lost'
    WHEN 'new' THEN 'new'
    WHEN 'contacted' THEN 'contacted'
    WHEN 'replied' THEN 'replied'
    WHEN 'interested' THEN 'interested'
    WHEN 'prototype_sent' THEN 'prototype_sent'
    WHEN 'proposal_sent' THEN 'proposal_sent'
    WHEN 'won' THEN 'won'
    WHEN 'lost' THEN 'lost'
    ELSE 'new'
  END,
  source,
  external_id,
  lat,
  lon,
  found_at,
  notes,
  excluded,
  dedupe_key,
  created_at,
  updated_at
FROM leads;

DROP TABLE leads;
ALTER TABLE leads_v4 RENAME TO leads;

CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(stage);
CREATE INDEX IF NOT EXISTS idx_leads_category ON leads(category);
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_dedupe_key ON leads(dedupe_key);
CREATE INDEX IF NOT EXISTS idx_leads_website_status ON leads(website_status);
CREATE INDEX IF NOT EXISTS idx_leads_excluded ON leads(excluded);
CREATE INDEX IF NOT EXISTS idx_leads_area ON leads(area);

ALTER TABLE follow_ups ADD COLUMN reason TEXT;
ALTER TABLE follow_ups ADD COLUMN source_reply_id TEXT;

CREATE TABLE IF NOT EXISTS lead_replies (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  reply_type TEXT NOT NULL
    CHECK (reply_type IN ('interested', 'not_interested', 'call_me_later', 'asking_for_price')),
  previous_reply_type TEXT
    CHECK (
      previous_reply_type IS NULL
      OR previous_reply_type IN ('interested', 'not_interested', 'call_me_later', 'asking_for_price')
    ),
  note TEXT,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_lead_replies_lead_id ON lead_replies(lead_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_replies_message_id ON lead_replies(message_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS lead_stage_log (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT NOT NULL
    CHECK (to_stage IN ('new', 'contacted', 'replied', 'interested', 'prototype_sent', 'proposal_sent', 'won', 'lost')),
  reason TEXT NOT NULL
    CHECK (reason IN ('initial', 'sent_message', 'reply_button', 'manual')),
  detail TEXT,
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_lead_stage_log_lead_id ON lead_stage_log(lead_id, changed_at DESC);

INSERT INTO lead_stage_log (id, lead_id, from_stage, to_stage, reason, detail, changed_at)
SELECT
  'init-' || id,
  id,
  NULL,
  stage,
  'initial',
  'Existing lead record',
  created_at
FROM leads;
