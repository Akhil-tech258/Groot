ALTER TABLE leads ADD COLUMN owner_name TEXT;

CREATE INDEX IF NOT EXISTS idx_messages_sent_at ON messages(sent_at);

CREATE TABLE IF NOT EXISTS outreach_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  daily_send_limit INTEGER NOT NULL DEFAULT 10
    CHECK (daily_send_limit >= 1 AND daily_send_limit <= 500),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO outreach_settings (id, daily_send_limit)
VALUES (1, 10);

INSERT OR IGNORE INTO templates (id, name, channel, category, subject, body, is_active)
VALUES
  (
    'tpl-starter-whatsapp-intro',
    'No website intro (WhatsApp)',
    'whatsapp',
    'general',
    NULL,
    'Hi {owner_name}, I came across {business_name} in {area} and noticed your website status is {website_status}. I build fast, simple websites for local {category} businesses. Would you like to see a quick sample layout I can put together for {business_name}?',
    1
  ),
  (
    'tpl-starter-email-intro',
    'No website intro (Email)',
    'email',
    'general',
    'Simple website idea for {business_name}',
    'Hello {owner_name},

I found {business_name} while looking at local {category} businesses in {area}. Right now your listing shows: {website_status}.

A clear mobile-friendly website makes it easy for customers to find your services, location, and contact details. I am a freelance web developer and would be happy to share a simple homepage draft if you are interested.

No pressure at all. Reply here if you would like to take a look.',
    1
  ),
  (
    'tpl-starter-whatsapp-short',
    'Short note (WhatsApp)',
    'whatsapp',
    'general',
    NULL,
    'Hello {owner_name}, I am a freelance web developer reaching out about {business_name} in {area}. I build straightforward mobile-friendly websites for {category} businesses without one. Happy to share a quick sample idea if useful.',
    1
  );
