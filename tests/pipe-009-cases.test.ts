import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';
import { fold } from '../src/lib/match/text';
import type { Band, MatchResponse } from '../src/lib/match/types';

type MasterSpec = {
  street_number: string;
  street_name: string;
  unit?: string | null;
  postal_code?: string;
  city?: string;
  street_type?: string;
};

type HandCase = {
  n: number;
  input: string;
  bands: Band[];
  /** Case-table wording, for the results log. */
  table: string;
  master?: MasterSpec;
};

const CASES: HandCase[] = [
  { n: 1, input: '101-1730 EGLINTON AVE E, NORTH YORK, ON M4A 2X9', bands: ['strong'], table: 'Strong → unit 101', master: { street_number: '1730', street_name: 'EGLINTON', unit: '101', postal_code: 'M4A2X9', city: 'TORONTO' } },
  { n: 2, input: 'Unit 101, 1730 Eglinton Avenue East, Toronto, Ontario', bands: ['strong'], table: 'Strong → same master', master: { street_number: '1730', street_name: 'EGLINTON', unit: '101', city: 'TORONTO' } },
  { n: 3, input: '#101 1730 Eglinton Ave E, N York ON M4A2X9', bands: ['strong', 'middle'], table: 'Strong or middle', master: { street_number: '1730', street_name: 'EGLINTON', unit: '101', postal_code: 'M4A2X9' } },
  { n: 4, input: '1730 Eglinton Ave E, Toronto, ON M4A 2X9', bands: ['middle'], table: 'Middle (unit missing)', master: { street_number: '1730', street_name: 'EGLINTON', postal_code: 'M4A2X9' } },
  { n: 5, input: '12261 Yonge Street, Oak Ridges, ON L4E 3M7', bands: ['strong'], table: 'Strong → Richmond Hill L4E', master: { street_number: '12261', street_name: 'YONGE', unit: null, postal_code: 'L4E3M7', city: 'RICHMOND HILL' } },
  { n: 6, input: '12261 Yonge St, Oak Ridges ON', bands: ['strong', 'middle'], table: 'Strong or middle via city_alias', master: { street_number: '12261', street_name: 'YONGE', unit: null, city: 'RICHMOND HILL' } },
  { n: 7, input: '22 Baffin Court, Scarborough, ON M1X 1H3', bands: ['strong'], table: 'Strong', master: { street_number: '22', street_name: 'BAFFIN', unit: null, postal_code: 'M1X1H3', city: 'TORONTO' } },
  { n: 8, input: '10 Anewen Drive North York Ontario', bands: ['strong', 'middle'], table: 'Strong or middle', master: { street_number: '10', street_name: 'ANEWEN', unit: null, city: 'TORONTO' } },
  { n: 9, input: '2-113 Church St, Toronto ON M5C 2G5', bands: ['strong'], table: 'Strong → unit 2', master: { street_number: '113', street_name: 'CHURCH', unit: '2', postal_code: 'M5C2G5' } },
  { n: 10, input: '113 Church Street, Toronto', bands: ['middle'], table: 'Middle → review', master: { street_number: '113', street_name: 'CHURCH', city: 'TORONTO' } },
  { n: 11, input: 'A-2887 Bloor St W, Etobicoke ON M8X 1B3', bands: ['strong'], table: 'Strong', master: { street_number: '2887', street_name: 'BLOOR', unit: 'A', postal_code: 'M8X1B3' } },
  { n: 12, input: '1810 Rue Masson, app. 3, Montréal QC H2H 2P1', bands: ['strong'], table: 'Strong', master: { street_number: '1810', street_name: 'MASSON', unit: '3', postal_code: 'H2H2P1', city: 'MONTRÉAL' } },
  { n: 13, input: '1810 Masson, Montreal, QC', bands: ['middle'], table: 'Middle → review', master: { street_number: '1810', street_name: 'MASSON', city: 'MONTRÉAL' } },
  { n: 14, input: '4383 avenue des Érables, Montréal (Québec) H2H 2C7', bands: ['strong'], table: 'Strong', master: { street_number: '4383', street_name: 'DES ÉRABLES', unit: null, postal_code: 'H2H2C7' } },
  { n: 15, input: '4383 Des Erables Ave, Montreal QC', bands: ['strong', 'middle'], table: 'Strong or middle', master: { street_number: '4383', street_name: 'DES ÉRABLES', unit: null, city: 'MONTRÉAL' } },
  { n: 16, input: '1801 Mont-Royal Ave E, Montreal QC H2H 1J2', bands: ['strong', 'middle'], table: 'Middle or strong', master: { street_number: '1801', street_name: 'DU MONT-ROYAL', unit: null, postal_code: 'H2H1J2' } },
  { n: 17, input: '57 Belvedere Circle, Westmount, QC H3Y 1G7', bands: ['strong'], table: 'Strong', master: { street_number: '57', street_name: 'BELVEDERE', unit: null, postal_code: 'H3Y1G7', city: 'MONTRÉAL' } },
  { n: 18, input: '1901-1077 Cordova Street West, Vancouver BC V6C 2C6', bands: ['strong'], table: 'Strong', master: { street_number: '1077', street_name: 'CORDOVA', unit: '1901', postal_code: 'V6C2C6' } },
  { n: 19, input: '1077 Cordova St W Unit 1902, Vancouver', bands: ['strong', 'middle'], table: 'Strong or middle', master: { street_number: '1077', street_name: 'CORDOVA', unit: '1902', city: 'VANCOUVER' } },
  { n: 20, input: '146-27 25th Road, Flushing, NY 11354', bands: ['strong'], table: 'Strong', master: { street_number: '146-27', street_name: '25', street_type: 'RD', unit: null, postal_code: '11354', city: 'NEW YORK CITY' } },
  { n: 21, input: '146-27 25 Rd, Queens, NY', bands: ['strong', 'middle'], table: 'Strong or middle', master: { street_number: '146-27', street_name: '25', street_type: 'RD', unit: null, city: 'NEW YORK CITY' } },
  { n: 22, input: '26-05 24th Avenue, Astoria NY 11102', bands: ['strong'], table: 'Strong', master: { street_number: '26-05', street_name: '24', street_type: 'AVE', unit: null, postal_code: '11102' } },
  { n: 23, input: '1611 N Cahuenga Blvd, Hollywood, CA 90028', bands: ['strong'], table: 'Strong', master: { street_number: '1611', street_name: 'CAHUENGA', unit: null, postal_code: '90028', city: 'LOS ANGELES' } },
  { n: 24, input: '1611 Cahuenga Boulevard North, Los Angeles CA', bands: ['strong', 'middle'], table: 'Strong or middle', master: { street_number: '1611', street_name: 'CAHUENGA', unit: null, city: 'LOS ANGELES' } },
  { n: 25, input: '13755 Victory Blvd, Van Nuys, CA 91401', bands: ['strong'], table: 'Strong', master: { street_number: '13755', street_name: 'VICTORY', unit: null, postal_code: '91401', city: 'LOS ANGELES' } },
  { n: 26, input: '2300 W Armitage Ave, Chicago, IL 60614', bands: ['strong'], table: 'Strong', master: { street_number: '2300', street_name: 'ARMITAGE', unit: null, postal_code: '60614', city: 'CHICAGO' } },
  { n: 27, input: '2300 West Armitage Avenue Chicago Illinois', bands: ['strong', 'middle'], table: 'Strong or middle', master: { street_number: '2300', street_name: 'ARMITAGE', unit: null, city: 'CHICAGO' } },
  { n: 28, input: '1730 Eglintno Ave E, North York ON M4A 2X9', bands: ['middle'], table: 'Middle → review', master: { street_number: '1730', street_name: 'EGLINTON', postal_code: 'M4A2X9' } },
  { n: 29, input: '99999 Imaginary Lane, Toronto, ON M5C 2G5', bands: ['low'], table: 'Low → unresolved (stub)' },
  { n: 30, input: 'Attn: Accounts, 5000 No Such Blvd, Flushing NY 11354', bands: ['low'], table: 'Low → unresolved (stub)' },
  // §9 says middle. The §5.3 weights score the BSMT master at 0.925 (missing postal is neutral), which is a strong link.
  { n: 31, input: '35 Basement, 35 Casemore Rd, Scarborough ON', bands: ['strong'], table: 'Middle in §9; §5.3 is strong', master: { street_number: '35', street_name: 'CASEMORE', unit: 'BSMT', city: 'TORONTO' } },
];

describe('PIPE-009 hand-written test set', () => {
  it('reports band and linked master for each of the 31 cases', async () => {
    const lines = ['| # | Expected | Actual band | Linked master | Top candidate | Layer | Score |'];
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    const failures: string[] = [];

    for (const item of CASES) {
      const result = await matchAddress(item.input, 'api');
      const top = result.candidates[0];
      const linked = result.linked_master?.full_address ?? '—';
      const topLabel = top ? `${top.full_address}` : '—';
      lines.push(
        `| ${item.n} | ${item.table} | ${result.band} | ${linked} | ${topLabel} | ${result.blocking_layer} | ${result.score ?? '—'} |`,
      );
      failures.push(...(await problemsFor(item, result)));
    }

    console.log(['', 'PIPE-009 results', ...lines].join('\n'));
    expect(failures, failures.join('\n')).toEqual([]);
  });
});

async function problemsFor(item: HandCase, result: MatchResponse): Promise<string[]> {
  const problems: string[] = [];
  if (!item.bands.includes(result.band)) {
    problems.push(`case ${item.n}: band ${result.band}, expected ${item.bands.join(' or ')}`);
  }
  if (result.band === 'strong') {
    if (result.decision !== 'linked' || !result.master_id) {
      problems.push(`case ${item.n}: strong band did not link`);
    }
  } else if (result.master_id) {
    problems.push(`case ${item.n}: ${result.band} band linked ${result.master_id}`);
  }
  if (result.band === 'middle' && result.decision !== 'in_review') {
    problems.push(`case ${item.n}: middle decision ${result.decision}`);
  }
  if (result.band === 'low') {
    if (result.decision !== 'unresolved') problems.push(`case ${item.n}: low decision ${result.decision}`);
    if (result.verification_status !== 'stub') problems.push(`case ${item.n}: verification ${result.verification_status}`);
  }
  if (item.n === 6 && result.blocking_layer !== 'city_alias') {
    problems.push(`case 6: blocking layer ${result.blocking_layer}`);
  }
  const compared = result.band === 'strong' ? result.master_id : result.candidates[0]?.master_id;
  if (item.master && compared) {
    problems.push(...(await masterProblems(item.n, compared, item.master)));
  } else if (item.master && result.band !== 'low') {
    problems.push(`case ${item.n}: no candidate to compare`);
  }
  return problems;
}

async function masterProblems(n: number, masterId: string, spec: MasterSpec): Promise<string[]> {
  const result = await query<MasterRow>(
    `SELECT street_number, street_name, street_type, unit, postal_code, city FROM master_address WHERE master_id = $1`,
    [masterId],
  );
  const row = result.rows[0];
  if (!row) return [`case ${n}: master ${masterId} missing`];
  const problems: string[] = [];
  if (row.street_number !== spec.street_number) problems.push(`case ${n}: number ${row.street_number}`);
  if (fold(row.street_name) !== fold(spec.street_name)) problems.push(`case ${n}: name ${row.street_name}`);
  if (spec.unit !== undefined && (row.unit ?? null) !== spec.unit) problems.push(`case ${n}: unit ${row.unit}`);
  if (spec.postal_code && row.postal_code !== spec.postal_code) problems.push(`case ${n}: postal ${row.postal_code}`);
    if (spec.city && row.city !== spec.city) problems.push(`case ${n}: city ${row.city}`);
    if (spec.street_type && row.street_type !== spec.street_type) problems.push(`case ${n}: type ${row.street_type}`);
  return problems;
}

type MasterRow = {
  street_number: string;
  street_name: string;
  street_type: string | null;
  unit: string | null;
  postal_code: string | null;
  city: string;
};
