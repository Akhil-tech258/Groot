import { chromium } from 'playwright-core';
import { GOOGLE_MAPS_SELECTORS } from '../server/data/sources/googleMapsSelectors.ts';
import { detectGoogleBlock } from '../server/logic/googleMapsParser.ts';

// Self-check script: runs one small known search in visible Chrome and reports which selectors still match.
async function main(): Promise<void> {
  const query = process.argv.slice(2).join(' ').trim() || 'cafe in Indiranagar Bengaluru';
  console.log(`Checking Google Maps selectors with query: "${query}"`);

  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  try {
    const page = await browser.newPage();
    await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(query)}`, {
      waitUntil: 'domcontentloaded',
      timeout: 25000,
    });
    await page.waitForTimeout(2500);

    for (const sel of GOOGLE_MAPS_SELECTORS.consentButtons) {
      const btn = page.locator(sel).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(1500);
        break;
      }
    }

    const rawBody = await page.evaluate('document.body ? document.body.innerText.slice(0, 4000) : ""');
    const bodyText = typeof rawBody === 'string' ? rawBody : '';
    if (detectGoogleBlock({ url: page.url(), bodyText })) {
      console.error('BLOCKED: Google showed a captcha or unusual traffic check. Stopping without retry.');
      process.exitCode = 2;
      return;
    }

    const feedCount = await page.locator(GOOGLE_MAPS_SELECTORS.feed).count();
    const linkLoc = page.locator(GOOGLE_MAPS_SELECTORS.resultCardLink);
    const linkCount = await linkLoc.count();
    console.log(`${feedCount > 0 ? 'OK' : 'MISSING'}  feed (${feedCount})`);
    console.log(`${linkCount > 0 ? 'OK' : 'MISSING'}  resultCardLink (${linkCount})`);

    if (linkCount === 0) {
      process.exitCode = 1;
      return;
    }

    const firstHref = await linkLoc.first().getAttribute('href');
    if (firstHref) {
      const target = firstHref.startsWith('http') ? firstHref : `https://www.google.com${firstHref}`;
      await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(2000);
    }

    const checks: Array<[string, string]> = [
      ['detailHeading', GOOGLE_MAPS_SELECTORS.detailHeading],
      ['categoryButton', GOOGLE_MAPS_SELECTORS.categoryButton],
      ['addressButton', GOOGLE_MAPS_SELECTORS.addressButton],
      ['phoneButton', GOOGLE_MAPS_SELECTORS.phoneButton],
      ['websiteLink', GOOGLE_MAPS_SELECTORS.websiteLink],
      ['openingHours', GOOGLE_MAPS_SELECTORS.openingHours],
      ['ratingLabel', GOOGLE_MAPS_SELECTORS.ratingLabel],
      ['reviewCountLabel', GOOGLE_MAPS_SELECTORS.reviewCountLabel],
    ];

    let missingCritical = false;
    for (const [name, selector] of checks) {
      const count = await page.locator(selector).count();
      console.log(`${count > 0 ? 'OK' : 'MISSING'}  ${name} (${count})`);
      if (count === 0 && (name === 'detailHeading' || name === 'addressButton')) {
        missingCritical = true;
      }
    }

    if (missingCritical) {
      console.error('One or more critical selectors did not match. Update server/data/sources/googleMapsSelectors.ts.');
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

void main();
