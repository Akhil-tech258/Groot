CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  business_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  city TEXT,
  address TEXT,
  phone TEXT,
  whatsapp TEXT,
  email TEXT,
  existing_website TEXT,
  needs_website_reason TEXT,
  stage TEXT NOT NULL DEFAULT 'new'
    CHECK (stage IN ('new', 'qualified', 'contacted', 'replied', 'proposal', 'won', 'archived')),
  source TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(stage);
CREATE INDEX IF NOT EXISTS idx_leads_category ON leads(category);

CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  channel TEXT NOT NULL
    CHECK (channel IN ('whatsapp', 'email')),
  category TEXT,
  subject TEXT,
  body TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
    CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_templates_channel_active ON templates(channel, is_active);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  template_id TEXT REFERENCES templates(id) ON DELETE SET NULL,
  channel TEXT NOT NULL
    CHECK (channel IN ('whatsapp', 'email')),
  direction TEXT NOT NULL
    CHECK (direction IN ('outbound', 'inbound')),
  recipient TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  body_sha256 TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_at TEXT,
  approved_body_sha256 TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (delivery_status IN ('draft', 'queued', 'sent', 'failed', 'received')),
  sent_at TEXT,
  received_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (
    direction = 'inbound'
    OR approval_status != 'approved'
    OR (approved_at IS NOT NULL AND approved_body_sha256 = body_sha256)
  ),
  CHECK (
    direction = 'inbound'
    OR delivery_status NOT IN ('queued', 'sent')
    OR (
      approval_status = 'approved'
      AND approved_at IS NOT NULL
      AND approved_body_sha256 = body_sha256
    )
  ),
  CHECK (
    delivery_status != 'sent' OR sent_at IS NOT NULL
  ),
  CHECK (
    direction = 'outbound'
    OR delivery_status = 'received'
  ),
  CHECK (
    direction = 'inbound'
    OR delivery_status != 'received'
  )
);

CREATE INDEX IF NOT EXISTS idx_messages_lead_id ON messages(lead_id);
CREATE INDEX IF NOT EXISTS idx_messages_approval_status ON messages(approval_status);
CREATE INDEX IF NOT EXISTS idx_messages_delivery_status ON messages(delivery_status);

CREATE TRIGGER IF NOT EXISTS trg_messages_block_edit_while_approved
BEFORE UPDATE ON messages
WHEN NEW.direction = 'outbound'
  AND (
    NEW.body != OLD.body
    OR COALESCE(NEW.subject, '') != COALESCE(OLD.subject, '')
    OR NEW.recipient != OLD.recipient
    OR NEW.channel != OLD.channel
  )
  AND (
    NEW.approval_status = 'approved'
    OR NEW.delivery_status IN ('queued', 'sent')
  )
BEGIN
  SELECT RAISE(ABORT, 'Outbound message content changed; reset approval_status to pending and delivery_status to draft before sending');
END;

CREATE TABLE IF NOT EXISTS follow_ups (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  due_at TEXT NOT NULL,
  channel TEXT NOT NULL
    CHECK (channel IN ('whatsapp', 'email', 'call', 'other')),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'done', 'snoozed', 'cancelled')),
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_follow_ups_lead_id ON follow_ups(lead_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_status_due_at ON follow_ups(status, due_at);

CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT,
  prototype_path TEXT,
  price_amount INTEGER CHECK (price_amount IS NULL OR price_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'ready', 'sent', 'accepted', 'declined')),
  sent_at TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_proposals_lead_id ON proposals(lead_id);
CREATE INDEX IF NOT EXISTS idx_proposals_status ON proposals(status);
