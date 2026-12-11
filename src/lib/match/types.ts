export type Country = 'CA' | 'US';

export type BlockingLayer = 'postal' | 'fsa' | 'city_alias' | 'province_fallback' | 'none';

export type Band = 'strong' | 'middle' | 'low';

export type MatchDecision = 'linked' | 'in_review' | 'unresolved' | 'new_master';

export type VerificationStatus =
  | 'not_called'
  | 'stub'
  | 'verified'
  | 'partial'
  | 'not_found'
  | 'error'
  | 'skipped_budget';

export type MatchMethod =
  | 'auto_strong'
  | 'review_approved'
  | 'verification_new'
  | 'verification_linked'
  | 'verification_failed';

export type UnitGuard = 'unit_conflict' | 'unit_missing' | null;

export type InputChannel = 'ui' | 'api' | 'batch_csv' | 'evaluation';

export type ComponentScores = {
  street_number: number;
  street_name: number;
  postal_code: number;
  unit: number;
  street_type: number;
  direction: number;
  city: number;
};

export type ParsedAddress = {
  unit: string | null;
  street_number: string | null;
  street_number_suffix: string | null;
  street_name: string | null;
  street_type: string | null;
  street_direction: string | null;
  /** Canonical city group when an alias matched, otherwise the city text. */
  city: string | null;
  city_input: string | null;
  province_state: string | null;
  postal_code: string | null;
  country: Country | null;
  normalized_text: string;
  noise: string[];
};

export type MatchCandidateView = {
  rank: number;
  master_id: string;
  full_address: string;
  unit: string | null;
  street_number: string;
  street_name: string;
  street_type: string | null;
  street_direction: string | null;
  city: string;
  province_state: string;
  postal_code: string | null;
  total_score: number;
  blocking_layer: BlockingLayer;
  component_scores: ComponentScores;
};

export type MatchResponse = {
  source_id: string;
  raw_input: string;
  normalized_text: string;
  parsed: {
    unit: string | null;
    street_number: string | null;
    street_number_suffix: string | null;
    street_name: string | null;
    street_type: string | null;
    street_direction: string | null;
    city: string | null;
    city_input: string | null;
    province_state: string | null;
    postal_code: string | null;
    country: Country | null;
  };
  blocking_layer: BlockingLayer;
  score: number | null;
  band: Band;
  decision: MatchDecision;
  match_method: MatchMethod | null;
  master_id: string | null;
  linked_master: { master_id: string; full_address: string; unit: string | null } | null;
  verification_status: VerificationStatus;
  verification_note: string | null;
  guard: UnitGuard;
  candidates: MatchCandidateView[];
};

export class MatchInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MatchInputError';
  }
}
