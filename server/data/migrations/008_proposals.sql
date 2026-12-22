-- Step 8: proposals, deliverables, versions, status log, owner profile, and message links.

CREATE TABLE IF NOT EXISTS owner_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  owner_name TEXT NOT NULL DEFAULT '',
  business_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  default_currency TEXT NOT NULL DEFAULT 'INR'
    CHECK (default_currency IN ('INR', 'USD', 'EUR', 'GBP')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO owner_profile (id, owner_name, business_name, phone, email, default_currency)
VALUES (1, '', '', '', '', 'INR');

-- Extend lead_stage_log reason check to include proposal_status.
CREATE TABLE lead_stage_log_v8 (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT NOT NULL
    CHECK (to_stage IN ('new', 'contacted', 'replied', 'interested', 'prototype_sent', 'proposal_sent', 'won', 'lost')),
  reason TEXT NOT NULL
    CHECK (reason IN ('initial', 'sent_message', 'reply_button', 'call_outcome', 'proposal_status', 'manual')),
  detail TEXT,
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO lead_stage_log_v8 (id, lead_id, from_stage, to_stage, reason, detail, changed_at)
SELECT id, lead_id, from_stage, to_stage, reason, detail, changed_at
FROM lead_stage_log;

DROP TABLE lead_stage_log;
ALTER TABLE lead_stage_log_v8 RENAME TO lead_stage_log;

CREATE INDEX IF NOT EXISTS idx_lead_stage_log_lead_id ON lead_stage_log(lead_id, changed_at DESC);

-- Upgrade proposals table while preserving existing rows.
CREATE TABLE proposals_v8 (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT,
  prototype_path TEXT,
  price_amount INTEGER CHECK (price_amount IS NULL OR price_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR'
    CHECK (currency IN ('INR', 'USD', 'EUR', 'GBP')),
  timeline_days INTEGER CHECK (timeline_days IS NULL OR timeline_days >= 1),
  milestones_json TEXT NOT NULL DEFAULT '[]',
  advance_percent INTEGER NOT NULL DEFAULT 50
    CHECK (advance_percent >= 0 AND advance_percent <= 100),
  payment_terms_note TEXT,
  valid_until TEXT NOT NULL,
  client_notes TEXT,
  private_notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'sent', 'in_discussion', 'accepted', 'declined', 'archived')),
  previous_status TEXT
    CHECK (previous_status IS NULL OR previous_status IN ('draft', 'sent', 'in_discussion', 'accepted', 'declined')),
  current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  sent_version INTEGER,
  sent_at TEXT,
  last_status_changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at TEXT,
  archived_at TEXT,
  pdf_path TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO proposals_v8 (
  id, lead_id, title, summary, prototype_path, price_amount, currency,
  valid_until, status, sent_at, last_status_changed_at, decided_at,
  created_at, updated_at
)
SELECT
  id,
  lead_id,
  title,
  summary,
  prototype_path,
  price_amount,
  CASE WHEN currency IN ('INR', 'USD', 'EUR', 'GBP') THEN currency ELSE 'INR' END,
  strftime('%Y-%m-%d', created_at, '+14 days'),
  CASE status
    WHEN 'ready' THEN 'draft'
    WHEN 'sent' THEN 'sent'
    WHEN 'accepted' THEN 'accepted'
    WHEN 'declined' THEN 'declined'
    ELSE 'draft'
  END,
  sent_at,
  COALESCE(sent_at, updated_at, created_at),
  decided_at,
  created_at,
  updated_at
FROM proposals;

DROP TABLE proposals;
ALTER TABLE proposals_v8 RENAME TO proposals;

CREATE INDEX IF NOT EXISTS idx_proposals_lead_id ON proposals(lead_id);
CREATE INDEX IF NOT EXISTS idx_proposals_status ON proposals(status);
CREATE INDEX IF NOT EXISTS idx_proposals_valid_until ON proposals(valid_until);

CREATE TABLE IF NOT EXISTS proposal_deliverables (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0)
);

CREATE INDEX IF NOT EXISTS idx_proposal_deliverables_pid ON proposal_deliverables(proposal_id, sort_order ASC);

-- Note: private_notes is intentionally omitted from version snapshots so it can never leak.
CREATE TABLE IF NOT EXISTS proposal_versions (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  title TEXT NOT NULL,
  summary TEXT,
  deliverables_json TEXT NOT NULL,
  total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
  advance_minor INTEGER NOT NULL CHECK (advance_minor >= 0),
  balance_minor INTEGER NOT NULL CHECK (balance_minor >= 0),
  currency TEXT NOT NULL
    CHECK (currency IN ('INR', 'USD', 'EUR', 'GBP')),
  timeline_days INTEGER,
  milestones_json TEXT NOT NULL DEFAULT '[]',
  advance_percent INTEGER NOT NULL DEFAULT 50,
  payment_terms_note TEXT,
  valid_until TEXT NOT NULL,
  client_notes TEXT,
  was_sent INTEGER NOT NULL DEFAULT 0 CHECK (was_sent IN (0, 1)),
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (proposal_id, version)
);

CREATE INDEX IF NOT EXISTS idx_proposal_versions_pid ON proposal_versions(proposal_id, version DESC);

CREATE TABLE IF NOT EXISTS proposal_status_log (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_proposal_status_log_pid ON proposal_status_log(proposal_id, changed_at DESC);

ALTER TABLE messages ADD COLUMN proposal_id TEXT REFERENCES proposals(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN proposal_version INTEGER;
CREATE INDEX IF NOT EXISTS idx_messages_proposal_id ON messages(proposal_id);

-- Starter templates for sending proposals with explicit approval.
INSERT OR IGNORE INTO templates (id, name, channel, category, subject, body, is_active)
VALUES (
  'tpl-starter-proposal-whatsapp',
  'Send proposal (WhatsApp)',
  'whatsapp',
  'proposal',
  NULL,
  'Hi {owner_name}, I have put together the website proposal for {business_name}: {proposal_title}.

Scope: {proposal_summary}
Total: {proposal_total} ({proposal_advance} advance)
Valid until: {proposal_valid_until}

I am attaching the proposal PDF right here. Let me know if you have any questions or want to adjust anything.',
  1
);

INSERT OR IGNORE INTO templates (id, name, channel, category, subject, body, is_active)
VALUES (
  'tpl-starter-proposal-email',
  'Send proposal (Email)',
  'email',
  'proposal',
  'Website proposal for {business_name}: {proposal_title}',
  'Hi {owner_name},

Please find the website proposal for {business_name} attached as a PDF.

Summary: {proposal_summary}
Total: {proposal_total}
Advance: {proposal_advance}
Valid until: {proposal_valid_until}

Happy to walk through any part of this on a quick call or adjust the scope if needed.',
  1
);
