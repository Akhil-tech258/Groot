import type { LeadRecord } from '../data/leadTypes.ts';
import type { MessageChannel } from './approvalPolicy.ts';
import { normalizePhoneNumber } from './phoneNormalizer.ts';

export function normalizeWhatsAppDigits(
  raw: string | null | undefined,
  defaultCountryCode = '91',
): string | null {
  const result = normalizePhoneNumber(raw, defaultCountryCode);
  if (result.valid && result.normalized) {
    return result.normalized;
  }
  return null;
}

export function isValidEmailAddress(raw: string | null | undefined): boolean {
  if (!raw) {
    return false;
  }
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export type ContactResolution =
  | { ok: true; recipient: string }
  | { ok: false; reason: string };

// Strict channel matching: never guess WhatsApp from a phone field, and only allow Mobile numbers on WhatsApp.
export function resolveLeadContactForChannel(
  lead: Pick<LeadRecord, 'whatsapp' | 'phone' | 'email'>,
  channel: MessageChannel,
  defaultCountryCode = '91',
): ContactResolution {
  if (channel === 'whatsapp') {
    const wa = lead.whatsapp?.trim();
    if (!wa) {
      if (lead.phone?.trim()) {
        return {
          ok: false,
          reason:
            'Missing WhatsApp number. A phone number is saved, so verify it supports WhatsApp and copy it to the WhatsApp field first.',
        };
      }
      return {
        ok: false,
        reason: 'Missing WhatsApp number.',
      };
    }
    const parsed = normalizePhoneNumber(wa, defaultCountryCode);
    if (!parsed.valid || !parsed.normalized) {
      return {
        ok: false,
        reason: `WhatsApp number "${wa}" is not a valid phone number.`,
      };
    }
    if (defaultCountryCode === '91' && parsed.phoneType !== 'mobile') {
      return {
        ok: false,
        reason:
          parsed.phoneType === 'landline'
            ? `"${wa}" looks like a landline number. Only mobile numbers can be messaged on WhatsApp; call or email this lead instead.`
            : `"${wa}" could not be confirmed as a mobile number. Only mobile numbers can be messaged on WhatsApp; call or email this lead instead.`,
      };
    }
    return { ok: true, recipient: wa };
  }

  const email = lead.email?.trim();
  if (!email) {
    return {
      ok: false,
      reason: 'Missing email address.',
    };
  }
  if (!isValidEmailAddress(email)) {
    return {
      ok: false,
      reason: `Email address "${email}" does not look valid.`,
    };
  }
  return { ok: true, recipient: email };
}

export function buildWhatsAppClickToChatUrl(
  recipient: string,
  body: string,
  defaultCountryCode = '91',
): string {
  const digits = normalizeWhatsAppDigits(recipient, defaultCountryCode);
  if (!digits) {
    throw new Error('Cannot build WhatsApp link: recipient must be a valid phone number.');
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`;
}

export function buildMailtoUrl(
  recipient: string,
  subject: string | null,
  body: string,
): string {
  const cleanEmail = recipient.trim();
  if (!isValidEmailAddress(cleanEmail)) {
    throw new Error('Cannot build email link: recipient email address is invalid.');
  }
  const params: string[] = [];
  if (subject && subject.trim().length > 0) {
    params.push(`subject=${encodeURIComponent(subject.trim())}`);
  }
  params.push(`body=${encodeURIComponent(body)}`);
  return `mailto:${cleanEmail}?${params.join('&')}`;
}

export function buildSendUrl(input: {
  channel: MessageChannel;
  recipient: string;
  subject: string | null;
  body: string;
  defaultCountryCode?: string;
}): string {
  if (input.channel === 'whatsapp') {
    return buildWhatsAppClickToChatUrl(
      input.recipient,
      input.body,
      input.defaultCountryCode ?? '91',
    );
  }
  return buildMailtoUrl(input.recipient, input.subject, input.body);
}
