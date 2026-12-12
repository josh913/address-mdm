import type { PoolClient } from 'pg';
import { getPool } from '@/lib/db';
import { matchConfig } from '@/lib/match/config';
import { loadLexicon } from '@/lib/match/lexicon';
import { blockCandidates, decideBand, distinctUnits } from '@/lib/match/score';
import { tokenize } from '@/lib/match/tokenize';
import {
  MatchInputError,
  type InputChannel,
  type MatchCandidateView,
  type MatchDecision,
  type MatchMethod,
  type MatchResponse,
  type VerificationStatus,
} from '@/lib/match/types';
import { insertPendingReview } from '@/lib/review';
import { verifyParsed } from '@/lib/verify/run';
import { verificationSettings } from '@/lib/verify/config';

const CHANNELS = new Set<InputChannel>(['ui', 'api', 'batch_csv', 'evaluation']);
const TOP_N = 5;

export async function matchAddress(
  rawInput: string,
  channel: InputChannel = 'api',
  options?: { batchRef?: string | null; evaluation?: { dirtyRecordId: string } },
): Promise<MatchResponse> {
  const raw = rawInput.trim();
  if (!raw) throw new MatchInputError('Enter an address');
  if (raw.length > 500) throw new MatchInputError('Address is too long');
  if (!CHANNELS.has(channel)) throw new MatchInputError('Unknown input channel');

  const lexicon = await loadLexicon();
  const parsed = tokenize(raw, lexicon);
  const config = matchConfig();
  const settings = verificationSettings();
  if (options?.evaluation && settings.mode === 'live') {
    throw new MatchInputError('Evaluation runs in stub mode only (PIPE-008)');
  }
  const client = await getPool().connect();
  let started = false;
  try {
    await client.query('BEGIN');
    started = true;
    const blocked = await blockCandidates(client, parsed, config.weights);
    const top = blocked.candidates[0];
    const siblings = top && !parsed.unit ? await distinctUnits(client, top) : 1;
    const { band, guard } = decideBand(parsed.unit, top, siblings);
    const score = top ? top.total_score : null;
    const candidates = blocked.candidates.slice(0, TOP_N).map((candidate, index) => ({
      ...candidate,
      rank: index + 1,
    }));

    let decision: MatchDecision = band === 'strong' ? 'linked' : band === 'middle' ? 'in_review' : 'unresolved';
    let verificationStatus: VerificationStatus = band === 'low' ? 'stub' : 'not_called';
    let matchMethod: MatchMethod | null = band === 'strong' && top ? 'auto_strong' : null;
    let masterId: string | null = band === 'strong' && top ? top.master_id : null;
    let linkedMaster = band === 'strong' && top
      ? { master_id: top.master_id, full_address: top.full_address, unit: top.unit }
      : null;
    let verificationProvider: string | null = null;
    let verificationResponse: unknown = null;
    let verificationNote: string | null = null;
    let openReview = band === 'middle' && !options?.evaluation;

    if (band === 'low') {
      const settlement = await verifyParsed(client, { raw, parsed, lexicon, budgetOpensReview: true });
      decision = settlement.decision;
      verificationStatus = settlement.verificationStatus;
      matchMethod = settlement.matchMethod;
      masterId = settlement.masterId;
      linkedMaster = settlement.linkedMaster;
      verificationProvider = settlement.provider;
      verificationResponse = settlement.response;
      verificationNote = settlement.note;
      openReview = settlement.openReview && !options?.evaluation;
    }

    const source = await insertSource(client, {
      raw,
      channel,
      batchRef: options?.batchRef ?? null,
      dirtyRecordId: options?.evaluation?.dirtyRecordId ?? null,
      parsed,
      score,
      band,
      layer: blocked.layer,
      decision,
      masterId,
      matchMethod,
      verificationStatus,
      verificationProvider,
      verificationResponse,
      verificationNote,
      guard,
      verificationMode: settings.mode,
    });
    await insertCandidates(client, source.source_id, candidates);
    if (openReview) {
      await insertPendingReview(client, {
        sourceId: source.source_id,
        suggestedMasterId: top?.master_id ?? null,
        score,
      });
    }
    await client.query('COMMIT');

    return {
      source_id: source.source_id,
      raw_input: raw,
      normalized_text: parsed.normalized_text,
      parsed: {
        unit: parsed.unit,
        street_number: parsed.street_number,
        street_number_suffix: parsed.street_number_suffix,
        street_name: parsed.street_name,
        street_type: parsed.street_type,
        street_direction: parsed.street_direction,
        city: parsed.city,
        city_input: parsed.city_input,
        province_state: parsed.province_state,
        postal_code: parsed.postal_code,
        country: parsed.country,
      },
      blocking_layer: blocked.layer,
      score,
      band,
      decision,
      match_method: matchMethod,
      master_id: masterId,
      linked_master: linkedMaster,
      verification_status: verificationStatus,
      verification_note: verificationNote,
      guard,
      candidates,
    };
  } catch (error) {
    if (started) await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function insertSource(
  client: PoolClient,
  input: {
    raw: string;
    channel: InputChannel;
    batchRef: string | null;
    dirtyRecordId: string | null;
    parsed: ReturnType<typeof tokenize>;
    score: number | null;
    band: MatchResponse['band'];
    layer: MatchResponse['blocking_layer'];
    decision: MatchDecision;
    masterId: string | null;
    matchMethod: MatchMethod | null;
    verificationStatus: VerificationStatus;
    verificationProvider: string | null;
    verificationResponse: unknown;
    verificationNote: string | null;
    guard: MatchResponse['guard'];
    verificationMode: 'stub' | 'live';
  },
): Promise<{ source_id: string }> {
  const notes = {
    noise: input.parsed.noise,
    city_input: input.parsed.city_input,
    guard: input.guard,
    verification_mode: input.verificationMode,
    verification_note: input.verificationNote,
  };
  const result = await client.query<{ source_id: string }>(
    `INSERT INTO source_address (
       raw_input, input_channel, batch_ref, normalized_text,
       p_unit, p_street_number, p_street_number_suffix, p_street_name, p_street_type,
       p_street_direction, p_city, p_province_state, p_postal_code, p_country,
       parser_notes, master_id, score, band, blocking_layer, match_method, decision,
       verification_provider, verification_status, verification_response, decided_at, dirty_record_id
     ) VALUES (
       $1, $2, $3, $4,
       $5, $6, $7, $8, $9,
       $10, $11, $12, $13, $14,
       $15::jsonb, $16, $17, $18, $19, $20, $21,
       $22, $23, $24::jsonb, CASE WHEN $21 = 'in_review' THEN NULL ELSE now() END, $25
     )
     RETURNING source_id`,
    [
      input.raw,
      input.channel,
      input.batchRef,
      input.parsed.normalized_text,
      input.parsed.unit,
      input.parsed.street_number,
      input.parsed.street_number_suffix,
      input.parsed.street_name,
      input.parsed.street_type,
      input.parsed.street_direction,
      input.parsed.city,
      input.parsed.province_state,
      input.parsed.postal_code,
      input.parsed.country,
      JSON.stringify(notes),
      input.masterId,
      input.score,
      input.band,
      input.layer,
      input.matchMethod,
      input.decision,
      input.verificationProvider,
      input.verificationStatus,
      input.verificationResponse == null ? null : JSON.stringify(input.verificationResponse),
      input.dirtyRecordId,
    ],
  );
  const source = result.rows[0];
  if (!source) throw new Error('Match did not store a source row');
  return source;
}

async function insertCandidates(client: PoolClient, sourceId: string, candidates: MatchCandidateView[]): Promise<void> {
  for (const candidate of candidates) {
    await client.query(
      `INSERT INTO match_candidate (source_id, master_id, rank, total_score, blocking_layer, component_scores)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        sourceId,
        candidate.master_id,
        candidate.rank,
        candidate.total_score,
        candidate.blocking_layer,
        JSON.stringify(candidate.component_scores),
      ],
    );
  }
}
