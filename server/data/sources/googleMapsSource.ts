import type { LeadFinderSettingsRepository } from '../leadFinderSettingsRepository.ts';
import {
  buildCandidateFromGoogleListing,
  detectGoogleBlock,
} from '../../logic/googleMapsParser.ts';
import {
  GOOGLE_MAPS_LIMITS,
  GOOGLE_MAPS_SELECTORS,
} from './googleMapsSelectors.ts';
import {
  LeadSourceError,
  type LeadSearchQuery,
  type LeadSearchResult,
  type LeadSourceAdapter,
  type RawLeadCandidate,
} from './types.ts';

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractPlaceIdFromUrl(href: string): string {
  const match = /!1s([^!/?]+)/.exec(href);
  if (match) return `gmaps:${match[1]}`;
  return `gmaps:${href.slice(0, 140)}`;
}

// Unofficial browser-based Google Maps source.
// Uses the owner's installed Chrome visibly by default with NO bot-detection evasion.
export class GoogleMapsSource implements LeadSourceAdapter {
  readonly id = 'google_maps';
  readonly label = 'Google Maps (unofficial)';
  readonly cacheTtlMs = GOOGLE_MAPS_LIMITS.cacheTtlMs;

  private readonly settings: LeadFinderSettingsRepository;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private requestQueue: Promise<void> = Promise.resolve();

  constructor(options: {
    settings: LeadFinderSettingsRepository;
    sleepImpl?: (ms: number) => Promise<void>;
  }) {
    this.settings = options.settings;
    this.sleepImpl = options.sleepImpl ?? defaultSleep;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const resultPromise = this.requestQueue.then(task, task);
    this.requestQueue = resultPromise.then(
      () => undefined,
      () => undefined,
    );
    return resultPromise;
  }

  async search(query: LeadSearchQuery): Promise<LeadSearchResult> {
    const currentSettings = this.settings.get();
    if (!currentSettings.googleMapsEnabled) {
      throw new LeadSourceError(
        'source_disabled',
        'Google Maps (unofficial) is turned off. Turn it on in Settings after reading the notice, or use OpenStreetMap.',
        403,
      );
    }

    const category = query.category.trim();
    const area = query.area.trim();
    if (!category || !area) {
      throw new LeadSourceError(
        'invalid_query',
        'Enter both a business category and an area name.',
        400,
      );
    }

    return this.enqueue(async () => {
      const { chromium } = await import('playwright-core');
      let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
      const candidates: RawLeadCandidate[] = [];
      let partial = false;
      let warningMessage: string | null = null;

      try {
        try {
          browser = await chromium.launch({
            channel: 'chrome',
            headless: currentSettings.googleMapsHeadless,
          });
        } catch {
          throw new LeadSourceError(
            'upstream_error',
            'Could not launch Google Chrome from this laptop. Make sure Chrome is installed, or use the OpenStreetMap source.',
            500,
          );
        }

        const context = await browser.newContext();
        const page = await context.newPage();
        page.setDefaultTimeout(GOOGLE_MAPS_LIMITS.detailLoadTimeoutMs);

        const searchTerm = `${category} in ${area}`;
        const mapsUrl = `https://www.google.com/maps/search/${encodeURIComponent(searchTerm)}`;

        await page.goto(mapsUrl, {
          waitUntil: 'domcontentloaded',
          timeout: GOOGLE_MAPS_LIMITS.navigationTimeoutMs,
        });
        await this.sleepImpl(2000);

        // Click a visible cookie or consent button like a person would.
        for (const selector of GOOGLE_MAPS_SELECTORS.consentButtons) {
          const btn = page.locator(selector).first();
          if (await btn.isVisible().catch(() => false)) {
            await btn.click({ timeout: 4000 }).catch(() => {});
            await this.sleepImpl(1500);
            break;
          }
        }

        const checkBlocked = async (): Promise<boolean> => {
          const url = page.url();
          const bodyText = await page
            .evaluate('document.body ? document.body.innerText.slice(0, 4000) : ""')
            .then((val) => (typeof val === 'string' ? val : ''))
            .catch(() => '');
          if (detectGoogleBlock({ url, bodyText })) {
            return true;
          }
          for (const sel of GOOGLE_MAPS_SELECTORS.blockIndicators) {
            if (await page.locator(sel).first().isVisible().catch(() => false)) {
              return true;
            }
          }
          return false;
        };

        if (await checkBlocked()) {
          throw new LeadSourceError(
            'blocked',
            'Google blocked this search (captcha or unusual traffic check). Try again later or switch to OpenStreetMap.',
            429,
          );
        }

        // Scroll feed gently until up to 30 unique listing URLs are collected or end is reached.
        const placeUrls: string[] = [];
        const seen = new Set<string>();
        const feedLocator = page.locator(GOOGLE_MAPS_SELECTORS.feed).first();

        for (let step = 0; step < GOOGLE_MAPS_LIMITS.maxScrollAttempts; step += 1) {
          const hrefs = await page
            .locator(GOOGLE_MAPS_SELECTORS.resultCardLink)
            .evaluateAll((els) =>
              els
                .map((el) => el.getAttribute('href') ?? '')
                .filter((href) => href.includes('/maps/place/')),
            )
            .catch(() => [] as string[]);

          for (const href of hrefs) {
            const absolute = href.startsWith('http') ? href : `https://www.google.com${href}`;
            if (!seen.has(absolute)) {
              seen.add(absolute);
              placeUrls.push(absolute);
            }
            if (placeUrls.length >= GOOGLE_MAPS_LIMITS.maxResultsPerSearch) break;
          }

          if (placeUrls.length >= GOOGLE_MAPS_LIMITS.maxResultsPerSearch) break;
          if (!(await feedLocator.isVisible().catch(() => false))) break;

          await feedLocator.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          }).catch(() => {});
          await this.sleepImpl(GOOGLE_MAPS_LIMITS.scrollStepPauseMs);

          if (await checkBlocked()) {
            partial = true;
            warningMessage =
              'Google stopped this search with a block or captcha while scrolling. Try again later or use OpenStreetMap.';
            break;
          }
        }

        // Visit each place URL slowly one at a time, stopping immediately if blocked.
        for (const placeUrl of placeUrls.slice(0, GOOGLE_MAPS_LIMITS.maxResultsPerSearch)) {
          if (partial) break;

          await this.sleepImpl(GOOGLE_MAPS_LIMITS.delayBetweenListingsMs);

          try {
            await page.goto(placeUrl, {
              waitUntil: 'domcontentloaded',
              timeout: GOOGLE_MAPS_LIMITS.navigationTimeoutMs,
            });
            await this.sleepImpl(1200);
          } catch {
            // Could not load this listing cleanly; do not guess fields.
            continue;
          }

          if (await checkBlocked()) {
            partial = true;
            warningMessage =
              'Google blocked the search with a captcha or unusual traffic page. Kept the real results already read. Try again later or use OpenStreetMap.';
            break;
          }

          const readText = async (selector: string): Promise<string | null> => {
            const loc = page.locator(selector).first();
            if (!(await loc.isVisible().catch(() => false))) return null;
            return (await loc.innerText().catch(() => null)) ?? null;
          };

          const readAttr = async (selector: string, attr: string): Promise<string | null> => {
            const loc = page.locator(selector).first();
            if ((await loc.count().catch(() => 0)) === 0) return null;
            return (await loc.getAttribute(attr).catch(() => null)) ?? null;
          };

          const name = await readText(GOOGLE_MAPS_SELECTORS.detailHeading);
          const detailLoaded = Boolean(name && name.trim().length > 0);
          const categoryText = await readText(GOOGLE_MAPS_SELECTORS.categoryButton);
          const address =
            (await readAttr(GOOGLE_MAPS_SELECTORS.addressButton, 'aria-label')) ??
            (await readText(GOOGLE_MAPS_SELECTORS.addressButton));
          const phone =
            (await readAttr(GOOGLE_MAPS_SELECTORS.phoneButton, 'aria-label')) ??
            (await readText(GOOGLE_MAPS_SELECTORS.phoneButton));
          const websiteHref = await readAttr(GOOGLE_MAPS_SELECTORS.websiteLink, 'href');
          const openingHours =
            (await readAttr(GOOGLE_MAPS_SELECTORS.openingHours, 'aria-label')) ??
            (await readText(GOOGLE_MAPS_SELECTORS.openingHours));
          const ratingText =
            (await readAttr(GOOGLE_MAPS_SELECTORS.ratingLabel, 'aria-label')) ??
            (await readText(GOOGLE_MAPS_SELECTORS.ratingLabel));
          const reviewCountText = await readAttr(GOOGLE_MAPS_SELECTORS.reviewCountLabel, 'aria-label');

          const candidate = buildCandidateFromGoogleListing(
            {
              externalId: extractPlaceIdFromUrl(placeUrl),
              name,
              category: categoryText,
              address,
              phone,
              websiteHref,
              openingHours,
              ratingText,
              reviewCountText,
              detailLoaded,
            },
            { category, area },
          );
          if (candidate) {
            candidates.push(candidate);
          }
        }

        const scopeParts: string[] = [
          `Read up to ${GOOGLE_MAPS_LIMITS.maxResultsPerSearch} listings from Google Maps (unofficial).`,
        ];
        if (partial && warningMessage) {
          scopeParts.push(warningMessage);
        }

        return {
          source: this.label,
          query: { category, area },
          resolvedArea: area,
          searchScopeNote: scopeParts.join(' '),
          candidates,
          fromCache: false,
          partial,
          warningMessage,
          fetchedAt: new Date().toISOString(),
        };
      } catch (error) {
        if (error instanceof LeadSourceError) {
          throw error;
        }
        if (candidates.length > 0) {
          return {
            source: this.label,
            query: { category, area },
            resolvedArea: area,
            searchScopeNote: 'Google Maps stopped partway through. Showing the real partial results read so far.',
            candidates,
            fromCache: false,
            partial: true,
            warningMessage:
              'Google Maps stopped unexpectedly. Partial real results were kept. Try again later or use OpenStreetMap.',
            fetchedAt: new Date().toISOString(),
          };
        }
        throw new LeadSourceError(
          'upstream_error',
          'Google Maps search stopped before any results could be read. Try again later or use OpenStreetMap.',
          502,
        );
      } finally {
        await browser?.close().catch(() => {});
      }
    });
  }
}
