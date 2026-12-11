import type { PoolClient } from 'pg';
import type { Lexicon } from '@/lib/match/lexicon';
import type { ParsedAddress } from '@/lib/match/types';
import { redactSecrets } from '@/lib/pg-client';
import { assessBuildingLevel } from '@/lib/verify/assess';
import { BUDGET_SKIP_NOTE } from '@/lib/verify/attribution';
import { verificationSettings } from '@/lib/verify/config';
import { LiveCallBlockedError, withRecordedMatchType } from '@/lib/verify/geoapify';
import { linkOrCreateMaster, standardizeFeature, streetSimilarity } from '@/lib/verify/masters';
import { resolveProvider } from '@/lib/verify/providers';
import {
  queryFromParsed,
  type ProviderFeature,
  type VerificationProvider,
  type VerificationSettlement,
} from '@/lib/verify/types';

/** Serializes the daily cap check with the call it permits. */
const BUDGET_LOCK_KEY = 8142012;

export const CALLS_TODAY_SQL = `
  SELECT count(*)::int AS n
  FROM source_address
  WHERE verification_provider = 'geoapify'
    AND verification_status IN ('verified', 'partial', 'not_found', 'error')
    AND decided_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
    AND decided_at < (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + interval '1 day'
`;

export async function geoapifyCallsToday(client: Pick<PoolClient, 'query'>): Promise<number> {
  const result = await client.query<{ n: number }>(CALLS_TODAY_SQL);
  return result.rows[0]?.n ?? 0;
}

export function outcomeLabel(status: VerificationSettlement['verificationStatus'], method: VerificationSettlement['matchMethod']): string {
  if (method === 'verification_linked') return 'verified and linked';
  if (method === 'verification_new') return 'verified and new master';
  if (status === 'skipped_budget') return BUDGET_SKIP_NOTE;
  if (status === 'stub') return 'verification stubbed';
  if (status === 'error') return 'verification error';
  return 'not found';
}

/**
 * The one verification path for a low-band match and a rejected review (VER-004).
 * Caller owns the transaction. Stub mode returns without a provider call.
 */
export async function verifyParsed(
  client: PoolClient,
  input: {
    raw: string;
    parsed: ParsedAddress;
    lexicon: Lexicon;
    provider?: VerificationProvider;
    /**
     * A low-band match opens a review row when the cap is reached.
     * A reviewer reject does not: that item is already leaving the queue.
     */
    budgetOpensReview?: boolean;
  },
): Promise<VerificationSettlement> {
  const settings = verificationSettings();
  if (settings.mode !== 'live') return stubSettlement();

  const provider = input.provider ?? resolveProvider(settings.provider);
  if (!provider) {
    return {
      decision: 'unresolved',
      verificationStatus: 'error',
      matchMethod: 'verification_failed',
      masterId: null,
      linkedMaster: null,
      provider: null,
      response: { error: 'provider_not_available', provider: settings.provider },
      note: null,
      openReview: false,
    };
  }

  if (provider.id === 'geoapify') {
    await client.query('SELECT pg_advisory_xact_lock($1)', [BUDGET_LOCK_KEY]);
    const used = await geoapifyCallsToday(client);
    if (used >= settings.dailyBudget) {
      const opensReview = input.budgetOpensReview !== false;
      return {
        decision: opensReview ? 'in_review' : 'unresolved',
        verificationStatus: 'skipped_budget',
        matchMethod: null,
        masterId: null,
        linkedMaster: null,
        provider: 'geoapify',
        response: { skipped: true, budget: settings.dailyBudget, used },
        note: BUDGET_SKIP_NOTE,
        openReview: opensReview,
      };
    }
  }

  let fetched;
  try {
    fetched = await provider.search(queryFromParsed(input.parsed), {
      apiKey: settings.apiKey,
      fetchImpl: globalThis.fetch,
    });
  } catch (error) {
    if (error instanceof LiveCallBlockedError) throw error;
    const message = error instanceof Error ? error.message : 'request failed';
    return failed(provider.id, { error: redactSecrets(message).slice(0, 300) });
  }
  if (!fetched.ok) return failed(provider.id, { http_status: fetched.httpStatus, error: fetched.error });
  if (!fetched.feature) return notFound(provider.id, fetched.raw);

  return assessFeature(client, {
    parsed: input.parsed,
    lexicon: input.lexicon,
    feature: fetched.feature,
    providerId: provider.id,
    streetThreshold: settings.streetThreshold,
    response: fetched.raw,
  });
}

/**
 * Apply VER-002 and VER-003 to a feature that is already in hand.
 * Does not call a provider and does not touch the daily budget.
 */
export async function assessFeature(
  client: PoolClient,
  input: {
    parsed: ParsedAddress;
    lexicon: Lexicon;
    feature: ProviderFeature;
    providerId: string;
    streetThreshold: number;
    /** Full provider body, or the stored verification_response. */
    response: unknown;
  },
): Promise<VerificationSettlement> {
  const feature = input.feature;
  const standardized = standardizeFeature(feature, input.lexicon);
  const similarity = await streetSimilarity(
    client,
    feature.street,
    standardized?.street_name ?? null,
    input.parsed.street_name,
  );
  const assessment = assessBuildingLevel({
    matchType: feature.rank.matchType,
    confidenceBuildingLevel: feature.rank.confidenceBuildingLevel,
    confidence: feature.rank.confidence,
    returnedHouseNumber: feature.housenumber,
    inputHouseNumber: input.parsed.street_number,
    streetSimilarity: similarity,
    streetThreshold: input.streetThreshold,
  });
  const recorded = withRecordedMatchType(input.response, feature.rank.matchType);
  if (assessment.outcome !== 'verified' || !standardized) {
    return notFound(input.providerId, recorded);
  }

  const saved = await linkOrCreateMaster(client, standardized, input.providerId);
  return {
    decision: saved.created ? 'new_master' : 'linked',
    verificationStatus: 'verified',
    matchMethod: saved.created ? 'verification_new' : 'verification_linked',
    masterId: saved.master.master_id,
    linkedMaster: saved.master,
    provider: input.providerId,
    response: recorded,
    note: null,
    openReview: false,
  };
}

function stubSettlement(): VerificationSettlement {
  return {
    decision: 'unresolved',
    verificationStatus: 'stub',
    matchMethod: null,
    masterId: null,
    linkedMaster: null,
    provider: null,
    response: null,
    note: null,
    openReview: false,
  };
}

function notFound(provider: string, response: unknown): VerificationSettlement {
  return {
    decision: 'unresolved',
    verificationStatus: 'not_found',
    matchMethod: 'verification_failed',
    masterId: null,
    linkedMaster: null,
    provider,
    response,
    note: null,
    openReview: false,
  };
}

function failed(provider: string, response: unknown): VerificationSettlement {
  return {
    decision: 'unresolved',
    verificationStatus: 'error',
    matchMethod: 'verification_failed',
    masterId: null,
    linkedMaster: null,
    provider,
    response,
    note: null,
    openReview: false,
  };
}
