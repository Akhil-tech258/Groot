import { escapeHtml } from './prototypeRenderer.ts';
import {
  formatMinorCurrency,
  type CurrencyCode,
} from './proposalMoney.ts';

export interface ProposalDocumentDeliverable {
  name: string;
  description: string | null;
  unitPriceMinor: number;
}

export interface ProposalDocumentInput {
  title: string;
  version: number;
  summary: string | null;
  currency: CurrencyCode;
  deliverables: ProposalDocumentDeliverable[];
  totalMinor: number;
  advancePercent: number;
  advanceMinor: number;
  balanceMinor: number;
  timelineDays: number | null;
  milestones: string[];
  paymentTermsNote: string | null;
  validUntil: string;
  clientNotes: string | null;
  createdAt: string;
  client: {
    name: string;
    category: string;
    area: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
  };
  owner: {
    ownerName: string;
    businessName: string;
    phone: string;
    email: string;
  };
}

function formatReadableDate(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(y, m - 1, d));
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

// Strictly excludes privateNotes. Every external or lead-supplied string is HTML-escaped.
export function renderProposalDocumentHtml(
  doc: ProposalDocumentInput,
  options: { includeToolbar?: boolean } = {},
): string {
  const safeTitle = escapeHtml(doc.title.trim() || 'Website proposal');
  const safeClientName = escapeHtml(doc.client.name.trim() || 'Client');
  const safeClientCategory = escapeHtml(doc.client.category.trim() || '');
  const safeClientArea = doc.client.area ? escapeHtml(doc.client.area.trim()) : '';
  const safeClientAddress = doc.client.address ? escapeHtml(doc.client.address.trim()) : '';
  const safeClientPhone = doc.client.phone ? escapeHtml(doc.client.phone.trim()) : '';
  const safeClientEmail = doc.client.email ? escapeHtml(doc.client.email.trim()) : '';

  const ownerHeading = doc.owner.businessName.trim() || doc.owner.ownerName.trim() || 'Your web developer';
  const safeOwnerHeading = escapeHtml(ownerHeading);
  const safeOwnerName = escapeHtml(doc.owner.ownerName.trim());
  const safeOwnerPhone = escapeHtml(doc.owner.phone.trim());
  const safeOwnerEmail = escapeHtml(doc.owner.email.trim());

  const safeSummary = doc.summary ? escapeHtml(doc.summary.trim()) : '';
  const safeTermsNote = doc.paymentTermsNote ? escapeHtml(doc.paymentTermsNote.trim()) : '';
  const safeClientNotes = doc.clientNotes ? escapeHtml(doc.clientNotes.trim()) : '';

  const totalText = escapeHtml(formatMinorCurrency(doc.totalMinor, doc.currency));
  const advanceText = escapeHtml(formatMinorCurrency(doc.advanceMinor, doc.currency));
  const balanceText = escapeHtml(formatMinorCurrency(doc.balanceMinor, doc.currency));
  const validText = escapeHtml(formatReadableDate(doc.validUntil));
  const dateText = escapeHtml(formatReadableDate(doc.createdAt));

  const deliverablesRows = doc.deliverables
    .map(
      (item) => `<tr>
        <td>
          <strong>${escapeHtml(item.name.trim())}</strong>
          ${item.description?.trim() ? `<div class="desc">${escapeHtml(item.description.trim())}</div>` : ''}
        </td>
        <td class="num">${escapeHtml(formatMinorCurrency(item.unitPriceMinor, doc.currency))}</td>
      </tr>`,
    )
    .join('\n');

  const milestonesHtml =
    doc.milestones.filter((m) => m.trim().length > 0).length > 0
      ? `<section class="section">
          <h2>Milestones</h2>
          <ul class="milestones">
            ${doc.milestones
              .filter((m) => m.trim().length > 0)
              .map((m) => `<li>${escapeHtml(m.trim())}</li>`)
              .join('\n')}
          </ul>
        </section>`
      : '';

  const clientNotesHtml = safeClientNotes
    ? `<section class="section">
        <h2>Notes</h2>
        <p class="body-copy">${safeClientNotes}</p>
      </section>`
    : '';

  const toolbarHtml = options.includeToolbar
    ? `<div class="toolbar no-print">
        <span>Proposal v${doc.version} for ${safeClientName}</span>
        <button type="button" onclick="window.print()">Print or save PDF</button>
      </div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow, noarchive" />
  <title>${safeTitle} | ${safeClientName}</title>
  <style>
    :root {
      --forest: #1f4d3a;
      --cream: #f6efe3;
      --paper: #fdfbf7;
      --ink: #1a231e;
      --muted: #525f57;
      --line: rgba(26, 35, 30, 0.14);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 18px 48px;
      background: var(--cream);
      color: var(--ink);
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.55;
    }
    .toolbar {
      max-width: 820px;
      margin: 0 auto 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 16px;
      border-radius: 12px;
      background: #fff;
      border: 1px solid var(--line);
      font-size: 13px;
      color: var(--muted);
    }
    .toolbar button {
      border: 0;
      border-radius: 999px;
      padding: 8px 16px;
      background: var(--forest);
      color: var(--cream);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      background: var(--paper);
      border: 1px solid var(--line);
      border-radius: 12px;
      overflow: hidden;
    }
    .accent-bar {
      height: 8px;
      background: var(--forest);
    }
    .inner {
      padding: 40px 44px 36px;
    }
    .top-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      padding-bottom: 24px;
      border-bottom: 1px solid var(--line);
    }
    .kicker {
      margin: 0 0 6px;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--forest);
    }
    h1 {
      margin: 0 0 8px;
      font-family: Georgia, 'Times New Roman', serif;
      font-size: 30px;
      line-height: 1.15;
      letter-spacing: -0.02em;
    }
    .meta-col {
      text-align: right;
      font-size: 13px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .meta-col strong {
      display: block;
      color: var(--ink);
      font-size: 14px;
      margin-bottom: 4px;
    }
    .parties {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      padding: 20px 0;
      border-bottom: 1px solid var(--line);
      font-size: 13.5px;
    }
    .party-label {
      margin: 0 0 4px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .party-name {
      font-weight: 600;
      color: var(--ink);
    }
    .section {
      padding: 22px 0;
      border-bottom: 1px solid var(--line);
    }
    .section:last-of-type {
      border-bottom: 0;
    }
    h2 {
      margin: 0 0 10px;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--forest);
    }
    .body-copy {
      margin: 0;
      font-size: 14.5px;
      white-space: pre-wrap;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 14px;
    }
    th {
      text-align: left;
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      padding: 8px 0;
      border-bottom: 1px solid var(--ink);
    }
    th.num, td.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      vertical-align: top;
      padding-left: 16px;
    }
    td {
      padding: 12px 0;
      border-bottom: 1px solid var(--line);
      vertical-align: top;
    }
    .desc {
      margin-top: 3px;
      font-size: 13px;
      color: var(--muted);
    }
    .totals {
      margin-top: 14px;
      margin-left: auto;
      width: min(320px, 100%);
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 14px;
      font-variant-numeric: tabular-nums;
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      gap: 16px;
    }
    .total-row--grand {
      padding-top: 8px;
      border-top: 2px solid var(--forest);
      font-size: 17px;
      font-weight: 700;
      color: var(--forest);
    }
    .terms-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 18px;
    }
    .term-box strong {
      display: block;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .term-box span {
      font-size: 14.5px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .milestones {
      margin: 0;
      padding-left: 18px;
      font-size: 14px;
    }
    .milestones li { margin: 5px 0; }
    .footer {
      padding: 16px 44px;
      background: var(--cream);
      border-top: 1px solid var(--line);
      display: flex;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      font-size: 12.5px;
      color: var(--muted);
    }
    @media (max-width: 640px) {
      .inner { padding: 24px 20px; }
      .top-grid, .parties, .terms-grid { grid-template-columns: 1fr; flex-direction: column; }
      .meta-col { text-align: left; }
      .footer { padding: 14px 20px; }
    }
    @media print {
      body { background: #fff; padding: 0; }
      .no-print { display: none !important; }
      .sheet { border: 0; border-radius: 0; max-width: none; }
      .inner { padding: 24px 28px; }
      .footer { padding: 12px 28px; background: #fff; }
    }
  </style>
</head>
<body>
  ${toolbarHtml}
  <article class="sheet">
    <div class="accent-bar"></div>
    <div class="inner">
      <header class="top-grid">
        <div>
          <p class="kicker">Project proposal</p>
          <h1>${safeTitle}</h1>
          <p class="desc">Prepared for ${safeClientName}</p>
        </div>
        <div class="meta-col">
          <strong>Version ${doc.version}</strong>
          <div>Date: ${dateText}</div>
          <div>Valid until: ${validText}</div>
        </div>
      </header>

      <div class="parties">
        <div>
          <p class="party-label">Prepared for</p>
          <div class="party-name">${safeClientName}</div>
          ${safeClientCategory ? `<div>${safeClientCategory}${safeClientArea ? `, ${safeClientArea}` : ''}</div>` : ''}
          ${safeClientAddress ? `<div>${safeClientAddress}</div>` : ''}
          ${safeClientPhone ? `<div>${safeClientPhone}</div>` : ''}
          ${safeClientEmail ? `<div>${safeClientEmail}</div>` : ''}
        </div>
        <div>
          <p class="party-label">Prepared by</p>
          <div class="party-name">${safeOwnerHeading}</div>
          ${safeOwnerName && doc.owner.businessName.trim() ? `<div>${safeOwnerName}</div>` : ''}
          ${safeOwnerPhone ? `<div>${safeOwnerPhone}</div>` : ''}
          ${safeOwnerEmail ? `<div>${safeOwnerEmail}</div>` : ''}
        </div>
      </div>

      ${
        safeSummary
          ? `<section class="section">
              <h2>Scope</h2>
              <p class="body-copy">${safeSummary}</p>
            </section>`
          : ''
      }

      <section class="section">
        <h2>Deliverables</h2>
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th class="num">Amount (${escapeHtml(doc.currency)})</th>
            </tr>
          </thead>
          <tbody>
            ${deliverablesRows || '<tr><td>No deliverables listed yet.</td><td class="num">0</td></tr>'}
          </tbody>
        </table>
        <div class="totals">
          <div class="total-row total-row--grand">
            <span>Total</span>
            <span>${totalText}</span>
          </div>
          <div class="total-row">
            <span>Advance (${doc.advancePercent}%)</span>
            <span>${advanceText}</span>
          </div>
          <div class="total-row">
            <span>On delivery (${100 - doc.advancePercent}%)</span>
            <span>${balanceText}</span>
          </div>
        </div>
      </section>

      <section class="section">
        <h2>Timeline and payment terms</h2>
        <div class="terms-grid">
          <div class="term-box">
            <strong>Estimated timeline</strong>
            <span>${doc.timelineDays ? `${doc.timelineDays} days` : 'To be agreed'}</span>
          </div>
          <div class="term-box">
            <strong>Payment split</strong>
            <span>${doc.advancePercent}% advance, ${100 - doc.advancePercent}% on delivery</span>
          </div>
          <div class="term-box">
            <strong>Valid until</strong>
            <span>${validText}</span>
          </div>
        </div>
        ${safeTermsNote ? `<p class="body-copy" style="margin-top: 14px;">${safeTermsNote}</p>` : ''}
      </section>

      ${milestonesHtml}
      ${clientNotesHtml}
    </div>

    <footer class="footer">
      <span>${safeOwnerHeading}</span>
      <span>${[safeOwnerEmail, safeOwnerPhone].filter(Boolean).join(' | ') || 'Reply directly to confirm this proposal.'}</span>
    </footer>
  </article>
</body>
</html>
`;
}
