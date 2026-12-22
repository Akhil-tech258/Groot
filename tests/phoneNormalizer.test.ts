import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveLeadContactForChannel } from '../server/logic/outreachLinks.ts';
import {
  formatPhoneTypeLabel,
  normalizePhoneNumber,
} from '../server/logic/phoneNormalizer.ts';

test('normalizes Indian mobile numbers across formats and labels them accurately', () => {
  const cases = [
    '+91 98450 79479',
    '09845079479',
    '9845079479',
    '91-98450-79479',
    '(+91) 98450-79479',
    '0091 98450 79479',
  ];

  for (const raw of cases) {
    const res = normalizePhoneNumber(raw, '91');
    assert.equal(res.valid, true, `Expected valid for ${raw}`);
    assert.equal(res.raw, raw);
    assert.equal(res.normalized, '919845079479', `Unexpected normalized for ${raw}`);
    assert.equal(res.phoneType, 'mobile', `Expected mobile for ${raw}`);
  }
  assert.equal(formatPhoneTypeLabel('mobile'), 'Looks like a mobile number');
});

test('classifies Tirupati and other Indian landlines as landline and blocks WhatsApp', () => {
  const landlines = [
    { raw: '0877-2234567', expected: '918772234567' },
    { raw: '08772234567', expected: '918772234567' },
    { raw: '044-22334455', expected: '914422334455' },
    { raw: '080 22345678', expected: '918022345678' },
  ];

  for (const item of landlines) {
    const res = normalizePhoneNumber(item.raw, '91');
    assert.equal(res.valid, true, `Expected valid for ${item.raw}`);
    assert.equal(res.normalized, item.expected);
    assert.equal(res.phoneType, 'landline', `Expected landline for ${item.raw}`);

    const waAttempt = resolveLeadContactForChannel(
      { whatsapp: item.raw, phone: item.raw, email: null },
      'whatsapp',
      '91',
    );
    assert.equal(waAttempt.ok, false);
    if (!waAttempt.ok) {
      assert.ok(waAttempt.reason.toLowerCase().includes('landline'));
    }
  }
});

test('rejects invalid numbers without guessing or padding digits', () => {
  const invalids = [
    '12345',
    '98450-abcde',
    '9845079479123456',
    '1800-123-456',
    'call after 6pm',
    '',
  ];

  for (const raw of invalids) {
    const res = normalizePhoneNumber(raw, '91');
    assert.equal(res.valid, false, `Expected invalid for "${raw}"`);
    assert.equal(res.normalized, null);
    assert.equal(res.phoneType, 'unknown');
  }

  // Starts with 5 -> not a valid Indian mobile prefix, stays unknown and blocked on WhatsApp.
  const fiveStart = normalizePhoneNumber('5551234567', '91');
  assert.equal(fiveStart.normalized, '915551234567');
  assert.equal(fiveStart.phoneType, 'unknown');
  assert.equal(
    resolveLeadContactForChannel(
      { whatsapp: '5551234567', phone: '5551234567', email: null },
      'whatsapp',
      '91',
    ).ok,
    false,
  );
});
