CREATE TABLE IF NOT EXISTS prototypes (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  template_id TEXT NOT NULL
    CHECK (template_id IN ('restaurant', 'hotel', 'cafe', 'salon', 'clinic', 'general')),
  color_preset TEXT NOT NULL
    CHECK (color_preset IN ('forest', 'terracotta', 'coastal', 'charcoal')),
  tagline TEXT NOT NULL,
  about_text TEXT NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  opening_hours TEXT NOT NULL DEFAULT '',
  folder_path TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(lead_id, version)
);

CREATE INDEX IF NOT EXISTS idx_prototypes_lead_id ON prototypes(lead_id, version DESC);

CREATE TABLE IF NOT EXISTS preview_links (
  id TEXT PRIMARY KEY,
  prototype_id TEXT NOT NULL REFERENCES prototypes(id) ON DELETE CASCADE,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'netlify',
  site_id TEXT NOT NULL,
  site_name TEXT NOT NULL,
  url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired', 'revoked')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  deleted_remote_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_preview_links_lead_id ON preview_links(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_preview_links_status_expiry ON preview_links(status, expires_at);

ALTER TABLE messages ADD COLUMN preview_link_id TEXT REFERENCES preview_links(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_messages_preview_link_id ON messages(preview_link_id);

INSERT OR IGNORE INTO templates (id, name, channel, category, subject, body, is_active)
VALUES
  (
    'tpl-starter-preview-whatsapp',
    'Preview link (WhatsApp)',
    'whatsapp',
    'preview',
    NULL,
    'Hi {owner_name}, I put together a quick website preview for {business_name} in {area}: {preview_link} . Take a look when you have a minute and let me know what you think. This link is unlisted and expires in a few days.',
    1
  ),
  (
    'tpl-starter-preview-email',
    'Preview link (Email)',
    'email',
    'preview',
    'Website preview for {business_name}',
    'Hello {owner_name},

I put together a quick sample homepage preview for {business_name} in {area}. You can view it here:
{preview_link}

Placeholder shapes mark where your real photos will go. This preview link is unlisted and will expire automatically in a few days. Let me know what you think or what you would like adjusted.',
    1
  );
