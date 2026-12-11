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

export function verificationSettings(): VerificationSettings {
  const apiKey = process.env.GEOAPIFY_API_KEY?.trim() ?? '';
  const requested = process.env.VERIFICATION_MODE?.trim().toLowerCase();
  const provider = process.env.VERIFICATION_PROVIDER?.trim().toLowerCase() || 'geoapify';
  return {
    mode: requested === 'live' && apiKey ? 'live' : 'stub',
    provider,
    dailyBudget: verificationDailyBudget(),
    streetThreshold: streetSimilarityThreshold(),
    apiKey,
  };
}
