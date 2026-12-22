// Single config file for every fragile Google Maps selector.
// When Google changes its layout, run `npm run check:gmaps` and update selectors here only.
export const GOOGLE_MAPS_SELECTORS = {
  // Consent / cookie banner buttons clicked normally if shown.
  consentButtons: [
    'button[aria-label*="Accept all" i]',
    'form[action*="consent"] button[type="submit"]',
    'button:has-text("Accept all")',
    'button:has-text("Reject all")',
    'button:has-text("I agree")',
  ],

  // Captcha or block indicators (stop immediately if matched).
  blockIndicators: [
    'iframe[src*="recaptcha"]',
    'form#captcha-form',
    '#recaptcha',
    'div:has-text("unusual traffic")',
  ],
  blockTextPatterns: [
    'unusual traffic from your computer network',
    'our systems have detected unusual traffic',
    'not a robot',
    'sorry/index',
    'verify you are human',
  ],
  blockUrlPatterns: ['/sorry/', 'consent.google.com/m?continue='],

  // Search results feed and individual place links.
  feed: 'div[role="feed"]',
  resultCardLink: 'a[href*="/maps/place/"]',

  // Business detail panel fields (photos are intentionally never read or stored).
  detailHeading: 'h1.DUwDvf, h1[data-attrid="title"], h1',
  categoryButton: 'button[jsaction*="category"], button.DkEaL',
  addressButton: 'button[data-item-id="address"], button[aria-label^="Address:" i]',
  phoneButton: 'button[data-item-id^="phone:"], button[aria-label^="Phone:" i]',
  websiteLink: 'a[data-item-id="authority"], a[aria-label^="Website:" i]',
  openingHours:
    'div[aria-label*="hours" i], button[data-item-id="oh"], div[data-item-id="oh"], table.eK4R0e',
  ratingLabel: 'span[aria-label*="stars" i], div.F7nice span[aria-hidden="true"]',
  reviewCountLabel:
    'span[aria-label*="reviews" i], button[aria-label*="reviews" i], span[aria-label*="review" i]',
} as const;

export const GOOGLE_MAPS_LIMITS = {
  maxResultsPerSearch: 30,
  delayBetweenListingsMs: 2500,
  scrollStepPauseMs: 1800,
  maxScrollAttempts: 12,
  navigationTimeoutMs: 25000,
  detailLoadTimeoutMs: 12000,
  cacheTtlMs: 24 * 60 * 60 * 1000,
} as const;
