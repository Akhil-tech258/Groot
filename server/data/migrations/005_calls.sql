CREATE TABLE lead_stage_log_v5 (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT NOT NULL
    CHECK (to_stage IN ('new', 'contacted', 'replied', 'interested', 'prototype_sent', 'proposal_sent', 'won', 'lost')),
  reason TEXT NOT NULL
    CHECK (reason IN ('initial', 'sent_message', 'reply_button', 'call_outcome', 'manual')),
  detail TEXT,
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO lead_stage_log_v5 (id, lead_id, from_stage, to_stage, reason, detail, changed_at)
SELECT id, lead_id, from_stage, to_stage, reason, detail, changed_at
FROM lead_stage_log;

DROP TABLE lead_stage_log;
ALTER TABLE lead_stage_log_v5 RENAME TO lead_stage_log;

CREATE INDEX IF NOT EXISTS idx_lead_stage_log_lead_id ON lead_stage_log(lead_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  follow_up_id TEXT REFERENCES follow_ups(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL
    CHECK (outcome IN ('interested', 'needs_time', 'discussed_price', 'not_interested', 'no_answer')),
  duration_seconds INTEGER
    CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  notes TEXT,
  prep_notes TEXT,
  called_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_calls_lead_id ON calls(lead_id, called_at DESC);

CREATE TABLE IF NOT EXISTS call_prep_drafts (
  lead_id TEXT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
  prep_notes TEXT NOT NULL DEFAULT '',
  live_notes TEXT NOT NULL DEFAULT '',
  custom_outline_json TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
