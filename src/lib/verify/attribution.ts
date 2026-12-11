/** Free-plan credits required by Geoapify (VER-006, D-014). */
export const GEOAPIFY_CREDIT = {
  poweredBy: { text: 'Powered by Geoapify', href: 'https://www.geoapify.com/' },
  osm: { text: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' },
} as const;

export const BUDGET_SKIP_NOTE = 'verification skipped (budget)';

/** Geoapify free tier. The app must stay under this (D-014). */
export const GEOAPIFY_FREE_DAILY_LIMIT = 3000;

/** Default daily cap. Under the free tier, and the fallback for an unsafe setting. */
export const DEFAULT_DAILY_BUDGET = 2000;

export const DEFAULT_STREET_SIMILARITY = 0.6;

/** Name similarity that links a verified result to an existing master. */
export const LINK_NAME_SIMILARITY = 0.8;

