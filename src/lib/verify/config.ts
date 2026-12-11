import {
  DEFAULT_DAILY_BUDGET,
  DEFAULT_STREET_SIMILARITY,
  GEOAPIFY_FREE_DAILY_LIMIT,
} from '@/lib/verify/attribution';

export type VerificationSettings = {
  /** Live only when VERIFICATION_MODE=live and GEOAPIFY_API_KEY is set. Otherwise stub. */
  mode: 'stub' | 'live';
  provider: string;
  dailyBudget: number;
  streetThreshold: number;
  apiKey: string;
};

/**
 * Daily cap for Geoapify calls.
 * Missing, non-integer, negative, or 3,000-and-up all fall back to 2,000
 * so a bad setting cannot spend the whole free tier.
 * Zero is allowed and sends every live input to review.
 */
export function verificationDailyBudget(raw = process.env.VERIFICATION_DAILY_BUDGET): number {
  if (!raw || !raw.trim()) return DEFAULT_DAILY_BUDGET;
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < 0 || value >= GEOAPIFY_FREE_DAILY_LIMIT) return DEFAULT_DAILY_BUDGET;
  return value;
}

export function streetSimilarityThreshold(raw = process.env.VERIFICATION_STREET_THRESHOLD): number {
  if (!raw || !raw.trim()) return DEFAULT_STREET_SIMILARITY;
  const value = Number(raw.trim());
  if (!Number.isFinite(value) || value < 0 || value > 1) return DEFAULT_STREET_SIMILARITY;
  return value;
}

function trimmedKey(raw = process.env.GEOAPIFY_API_KEY): string {
  return raw?.trim() ?? '';
}

function requestsLive(raw = process.env.VERIFICATION_MODE): boolean {
  return raw?.trim().toLowerCase() === 'live';
}

/**
 * PIPE-008 stays on the stub path when live is requested but the Geoapify key is missing.
 * The health check treats that as degraded (APP-006).
 */
export function liveModeMissingKey(
  mode = process.env.VERIFICATION_MODE,
  apiKey = process.env.GEOAPIFY_API_KEY,
): boolean {
  return requestsLive(mode) && trimmedKey(apiKey).length === 0;
}

export function verificationSettings(): VerificationSettings {
  const apiKey = trimmedKey();
  const provider = process.env.VERIFICATION_PROVIDER?.trim().toLowerCase() || 'geoapify';
  return {
    mode: requestsLive() && apiKey ? 'live' : 'stub',
    provider,
    dailyBudget: verificationDailyBudget(),
    streetThreshold: streetSimilarityThreshold(),
    apiKey,
  };
}
