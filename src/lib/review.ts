import type { PoolClient } from 'pg';
import { getPool } from '@/lib/db';
import { loadLexicon } from '@/lib/match/lexicon';
import type { ComponentScores, Country, ParsedAddress } from '@/lib/match/types';
import { outcomeLabel, verifyParsed } from '@/lib/verify/run';
import type { VerificationSettlement } from '@/lib/verify/types';

export class ReviewError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ReviewError';
  }
}

export type ReviewItem = {
  review_id: string;
  source_id: string;
  raw_input: string;
  score: number | null;
  suggested_master_id: string | null;
  suggested_address: string | null;
  component_scores: ComponentScores | null;
};

export type ReviewActionResult = {
  review_id: string;
  status: 'approved' | 'rejected_to_verification';
  outcome_label: string;
  master_id: string | null;
  full_address: string | null;
  verification_status: string;
};

type ReviewRow = {
  review_id: string;
  source_id: string;
  suggested_master_id: string | null;
  status: string;
};

type SourceRow = {
  raw_input: string;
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
  parser_notes: { city_input?: string | null; noise?: string[] } | null;
};

export async function listPendingReviews(limit = 200): Promise<ReviewItem[]> {
  const result = await getPool().query<{
    review_id: string;
    source_id: string;
    raw_input: string;
    score: string | null;
    suggested_master_id: string | null;
    suggested_address: string | null;
    component_scores: ComponentScores | null;
  }>(
    `SELECT rq.review_id, rq.source_id, sa.raw_input, rq.score::text AS score,
            rq.suggested_master_id, m.full_address AS suggested_address, mc.component_scores
     FROM review_queue rq
     JOIN source_address sa ON sa.source_id = rq.source_id
     LEFT JOIN master_address m ON m.master_id = rq.suggested_master_id
     LEFT JOIN match_candidate mc
       ON mc.source_id = rq.source_id AND mc.master_id = rq.suggested_master_id
     WHERE rq.status = 'pending'
     ORDER BY rq.created_at ASC
     LIMIT $1`,
    [limit],
  );
  return result.rows.map((row) => ({
    review_id: row.review_id,
    source_id: row.source_id,
    raw_input: row.raw_input,
    score: row.score == null ? null : Number(row.score),
    suggested_master_id: row.suggested_master_id,
    suggested_address: row.suggested_address,
    component_scores: row.component_scores,
  }));
}

export async function insertPendingReview(
  client: PoolClient,
  input: { sourceId: string; suggestedMasterId: string | null; score: number | null },
): Promise<void> {
  await client.query(
    `INSERT INTO review_queue (source_id, suggested_master_id, score, status)
     VALUES ($1, $2, $3, 'pending')`,
    [input.sourceId, input.suggestedMasterId, input.score],
  );
}

export async function actOnReview(reviewId: string, action: 'approve' | 'reject', note?: string): Promise<ReviewActionResult> {
  if (!reviewId) throw new ReviewError('Choose a review item', 400);
  if (action !== 'approve' && action !== 'reject') throw new ReviewError('Choose approve or reject', 400);
  const reviewerNote = note?.trim() ? note.trim() : null;
  if (reviewerNote && reviewerNote.length > 500) throw new ReviewError('The note is too long', 400);

  const client = await getPool().connect();
  let started = false;
  try {
    await client.query('BEGIN');
    started = true;
    const locked = await client.query<ReviewRow>(
      `SELECT review_id, source_id, suggested_master_id, status
       FROM review_queue WHERE review_id = $1 FOR UPDATE`,
      [reviewId],
    );
    const review = locked.rows[0];
    if (!review) throw new ReviewError('That review item was not found', 404);
    if (review.status !== 'pending') throw new ReviewError('That review item is already decided', 409);

    if (action === 'approve') {
      const result = await approve(client, review, reviewerNote);
      await client.query('COMMIT');
      return result;
    }
    const result = await reject(client, review, reviewerNote);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (started) await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function approve(client: PoolClient, review: ReviewRow, note: string | null): Promise<ReviewActionResult> {
  if (!review.suggested_master_id) throw new ReviewError('This item has no suggested master to approve', 400);
  const master = await client.query<{ full_address: string }>(
    `SELECT full_address FROM master_address WHERE master_id = $1 AND status = 'active'`,
    [review.suggested_master_id],
  );
  const fullAddress = master.rows[0]?.full_address;
  if (!fullAddress) throw new ReviewError('The suggested master is no longer active', 400);

  await client.query(
    `UPDATE source_address
     SET master_id = $2, decision = 'linked', match_method = 'review_approved', decided_at = now()
     WHERE source_id = $1`,
    [review.source_id, review.suggested_master_id],
  );
  await client.query(
    `UPDATE review_queue
     SET status = 'approved', resolved_master_id = $2, resolved_at = now(), reviewer_note = $3
     WHERE review_id = $1`,
    [review.review_id, review.suggested_master_id, note],
  );
  return {
    review_id: review.review_id,
    status: 'approved',
    outcome_label: 'approved and linked',
    master_id: review.suggested_master_id,
    full_address: fullAddress,
    verification_status: 'not_called',
  };
}

async function reject(client: PoolClient, review: ReviewRow, note: string | null): Promise<ReviewActionResult> {
  const source = await client.query<SourceRow>(
    `SELECT raw_input, normalized_text, p_unit, p_street_number, p_street_number_suffix, p_street_name,
            p_street_type, p_street_direction, p_city, p_province_state, p_postal_code, p_country, parser_notes
     FROM source_address WHERE source_id = $1`,
    [review.source_id],
  );
  const row = source.rows[0];
  if (!row) throw new ReviewError('The source address is missing', 404);

  const lexicon = await loadLexicon();
  const settlement = await verifyParsed(client, {
    raw: row.raw_input,
    parsed: parsedFromRow(row),
    lexicon,
    budgetOpensReview: false,
  });
  await applySettlement(client, review.source_id, settlement);
  await client.query(
    `UPDATE review_queue
     SET status = 'rejected_to_verification', resolved_master_id = $2, resolved_at = now(), reviewer_note = $3
     WHERE review_id = $1`,
    [review.review_id, settlement.masterId, note],
  );
  return {
    review_id: review.review_id,
    status: 'rejected_to_verification',
    outcome_label: outcomeLabel(settlement.verificationStatus, settlement.matchMethod),
    master_id: settlement.masterId,
    full_address: settlement.linkedMaster?.full_address ?? null,
    verification_status: settlement.verificationStatus,
  };
}

async function applySettlement(client: PoolClient, sourceId: string, settlement: VerificationSettlement): Promise<void> {
  await client.query(
    `UPDATE source_address
     SET master_id = $2,
         decision = $3,
         match_method = $4,
         verification_provider = $5,
         verification_status = $6,
         verification_response = $7::jsonb,
         decided_at = CASE WHEN $3 = 'in_review' THEN NULL ELSE now() END,
         parser_notes = COALESCE(parser_notes, '{}'::jsonb) || $8::jsonb
     WHERE source_id = $1`,
    [
      sourceId,
      settlement.masterId,
      settlement.decision,
      settlement.matchMethod,
      settlement.provider,
      settlement.verificationStatus,
      settlement.response == null ? null : JSON.stringify(settlement.response),
      JSON.stringify({ verification_note: settlement.note, verification_mode: settlement.verificationStatus === 'stub' ? 'stub' : 'live' }),
    ],
  );
}

function parsedFromRow(row: SourceRow): ParsedAddress {
  const country: Country | null = row.p_country === 'US' ? 'US' : row.p_country === 'CA' ? 'CA' : null;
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
    noise: Array.isArray(row.parser_notes?.noise) ? row.parser_notes.noise : [],
  };
}
