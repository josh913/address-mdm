import type { PoolClient } from 'pg';
import { getPool } from '@/lib/db';
import { loadLexicon } from '@/lib/match/lexicon';
import type { Country, ParsedAddress } from '@/lib/match/types';
import { verificationSettings } from '@/lib/verify/config';
import { featureFromStored } from '@/lib/verify/geoapify';
import { assessFeature } from '@/lib/verify/run';

export type ReassessReport = {
  checked: number;
  verified: number;
  linked: number;
  created: number;
  stillNotFound: number;
  unreadable: number;
};

type StoredSource = {
  source_id: string;
  normalized_text: string | null;
  p_unit: string | null;
  p_street_number: string | null;
  p_street_number_suffix: string | null;
  p_street_name: string | null;
  p_street_type: string | null;
  p_street_direction: string | null;
  p_city: string | null;
  p_province_state: string | null;
  p_postal_code: string | null;
  p_country: string | null;
  parser_notes: { city_input?: string | null; noise?: unknown } | null;
  verification_response: unknown;
  verification_provider: string | null;
};

/**
 * Re-run VER-002 on not-found rows that already have a verification_response.
 * Reads only the stored JSON. Makes no provider call and does not change
 * decided_at, so the daily budget count stays the same (VER-005).
 */
export async function reassessStoredNotFound(): Promise<ReassessReport> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const report = await reassessStoredNotFoundOn(client);
    await client.query('COMMIT');
    return report;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function reassessStoredNotFoundOn(client: PoolClient): Promise<ReassessReport> {
  const lexicon = await loadLexicon();
  const threshold = verificationSettings().streetThreshold;
  const rows = await client.query<StoredSource>(
    `SELECT source_id, normalized_text, p_unit, p_street_number, p_street_number_suffix,
            p_street_name, p_street_type, p_street_direction, p_city, p_province_state,
            p_postal_code, p_country, parser_notes, verification_response, verification_provider
     FROM source_address
     WHERE verification_status = 'not_found'
       AND verification_response IS NOT NULL
     ORDER BY created_at, source_id
     FOR UPDATE`,
  );

  const report: ReassessReport = {
    checked: rows.rows.length,
    verified: 0,
    linked: 0,
    created: 0,
    stillNotFound: 0,
    unreadable: 0,
  };

  for (const row of rows.rows) {
    const feature = featureFromStored(row.verification_response);
    if (!feature) {
      report.unreadable += 1;
      report.stillNotFound += 1;
      continue;
    }
    const settlement = await assessFeature(client, {
      parsed: parsedFromStored(row),
      lexicon,
      feature,
      providerId: row.verification_provider || 'geoapify',
      streetThreshold: threshold,
      response: row.verification_response,
    });
    if (settlement.verificationStatus !== 'verified' || !settlement.masterId) {
      report.stillNotFound += 1;
      continue;
    }
    const updated = await client.query(
      `UPDATE source_address
       SET master_id = $2,
           decision = $3,
           match_method = $4,
           verification_status = $5,
           verification_provider = COALESCE(verification_provider, $6),
           verification_response = $7::jsonb
       WHERE source_id = $1
         AND verification_status = 'not_found'`,
      [
        row.source_id,
        settlement.masterId,
        settlement.decision,
        settlement.matchMethod,
        settlement.verificationStatus,
        settlement.provider,
        JSON.stringify(settlement.response),
      ],
    );
    if ((updated.rowCount ?? 0) === 0) {
      report.stillNotFound += 1;
      continue;
    }
    report.verified += 1;
    if (settlement.matchMethod === 'verification_new') report.created += 1;
    else report.linked += 1;
  }

  return report;
}

function parsedFromStored(row: StoredSource): ParsedAddress {
  const country: Country | null = row.p_country === 'US' ? 'US' : row.p_country === 'CA' ? 'CA' : null;
  const noise = Array.isArray(row.parser_notes?.noise)
    ? row.parser_notes.noise.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    unit: row.p_unit,
    street_number: row.p_street_number,
    street_number_suffix: row.p_street_number_suffix,
    street_name: row.p_street_name,
    street_type: row.p_street_type,
    street_direction: row.p_street_direction,
    city: row.p_city,
    city_input: row.parser_notes?.city_input ?? row.p_city,
    province_state: row.p_province_state,
    postal_code: row.p_postal_code,
    country,
    normalized_text: row.normalized_text ?? '',
    noise,
  };
}
