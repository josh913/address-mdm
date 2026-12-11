import { canonicalOf, pickCity, standaloneUnit, type Lexicon } from '@/lib/match/lexicon';
import { fold, isCivicToken, preprocess } from '@/lib/match/text';
import type { Country, ParsedAddress } from '@/lib/match/types';

const NOISE = new Set(['ATTN', 'ATTENTION', 'FAO']);
const DIRECTION_WORD: Record<string, string> = { N: 'NORTH', S: 'SOUTH', E: 'EAST', W: 'WEST' };

export function tokenize(raw: string, lexicon: Lexicon): ParsedAddress {
  const noise: string[] = [];
  let tokens = stripNoise(preprocess(raw), lexicon, noise);
  const postal = takePostal(tokens);
  tokens = postal?.rest ?? tokens;
  const provinceHit = takeProvince(tokens, lexicon);
  tokens = provinceHit?.rest ?? tokens;
  let province = provinceHit?.entry.canonical ?? null;
  let country: Country | null = provinceHit?.entry.country ?? null;

  const cityHit = takeCity(tokens, lexicon, province);
  tokens = cityHit?.rest ?? tokens;
  if (!province && cityHit) province = cityHit.entry.province;
  if (!country && cityHit) country = cityHit.entry.country;
  if (!country && postal) country = /^[A-Z]/.test(postal.postal) ? 'CA' : 'US';

  const street = extractUnitAndNumber(tokens, lexicon, country ?? 'CA', province ?? '');
  const parsedStreet = parseStreetRest(street.rest, lexicon, country ?? 'CA', province ?? '');

  const cityInput = cityHit?.input ?? null;
  const city = cityHit?.entry.canonical ?? null;
  const parsed: ParsedAddress = {
    unit: street.unit,
    street_number: street.number,
    street_number_suffix: street.suffix,
    street_name: parsedStreet.name,
    street_type: parsedStreet.type,
    street_direction: parsedStreet.direction,
    city,
    city_input: cityInput,
    province_state: province,
    postal_code: postal?.postal ?? null,
    country,
    normalized_text: '',
    noise,
  };
  parsed.normalized_text = normalizedLine(parsed);
  return parsed;
}

function normalizedLine(parsed: ParsedAddress): string {
  return [
    parsed.unit ? `UNIT ${parsed.unit}` : '',
    parsed.street_number,
    parsed.street_number_suffix,
    parsed.street_name,
    parsed.street_type,
    parsed.street_direction,
    parsed.city_input ?? parsed.city,
    parsed.province_state,
    parsed.postal_code,
  ]
    .filter((part) => part)
    .join(' ');
}

function stripNoise(tokens: string[], lexicon: Lexicon, noise: string[]): string[] {
  const kept = [...tokens];
  while (kept.length > 0 && NOISE.has(fold(kept[0] ?? ''))) {
    noise.push(kept.shift() ?? '');
    let extra = 0;
    while (kept.length > 0 && extra < 3 && !isCivicToken(kept[0] ?? '') && !lexicon.unitMarkers.has(fold(kept[0] ?? ''))) {
      noise.push(kept.shift() ?? '');
      extra += 1;
    }
  }
  return kept;
}

function takePostal(tokens: string[]): { postal: string; rest: string[] } | null {
  if (tokens.length >= 2) {
    const area = fold(tokens[tokens.length - 2] ?? '');
    const local = fold(tokens[tokens.length - 1] ?? '');
    if (/^[A-Z]\d[A-Z]$/.test(area) && /^\d[A-Z]\d$/.test(local)) {
      return { postal: `${area}${local}`, rest: tokens.slice(0, -2) };
    }
  }
  if (tokens.length === 0) return null;
  const last = fold(tokens[tokens.length - 1] ?? '');
  if (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(last)) {
    return { postal: last, rest: tokens.slice(0, -1) };
  }
  const zip4 = /^(\d{5})-\d{4}$/.exec(last);
  if (zip4 && tokens.length > 1) {
    return { postal: zip4[1] ?? last, rest: tokens.slice(0, -1) };
  }
  if (/^\d{5}$/.test(last) && tokens.length > 1) {
    return { postal: last, rest: tokens.slice(0, -1) };
  }
  return null;
}

function takeProvince(
  tokens: string[],
  lexicon: Lexicon,
): { entry: { canonical: string; country: Country }; rest: string[] } | null {
  const max = Math.min(4, tokens.length - 1);
  for (let length = max; length >= 1; length -= 1) {
    const window = tokens.slice(tokens.length - length);
    const entry = lexicon.provinces.get(window.map(fold).join(' '));
    if (entry) return { entry, rest: tokens.slice(0, -length) };
  }
  return null;
}

function takeCity(
  tokens: string[],
  lexicon: Lexicon,
  province: string | null,
): { entry: { canonical: string; province: string; country: Country }; input: string; rest: string[] } | null {
  const max = Math.min(3, tokens.length - 1);
  for (let length = max; length >= 1; length -= 1) {
    const window = tokens.slice(tokens.length - length);
    const folded = window.map(fold);
    const direct = pickCity(lexicon.cities.get(folded.join(' ')), province);
    const expandedFirst = DIRECTION_WORD[folded[0] ?? ''];
    const expanded = expandedFirst ? pickCity(lexicon.cities.get([expandedFirst, ...folded.slice(1)].join(' ')), province) : null;
    const entry = direct ?? expanded;
    if (entry) return { entry, input: window.join(' '), rest: tokens.slice(0, -length) };
  }
  return null;
}

function extractUnitAndNumber(
  tokens: string[],
  lexicon: Lexicon,
  country: Country,
  province: string,
): { unit: string | null; number: string | null; suffix: string | null; rest: string[] } {
  const rest = [...tokens];
  let unit: string | null = null;

  const leading = rest[0] ? splitHyphen(rest[0], country) : null;
  if (leading?.kind === 'queens') {
    rest.shift();
    return { unit: null, number: leading.number, suffix: null, rest };
  }
  if (leading?.kind === 'unit') {
    rest.shift();
    return { unit: leading.unit, number: leading.number, suffix: null, rest };
  }

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index] ?? '';
    if (!lexicon.unitMarkers.has(fold(token))) continue;
    const canonical = canonicalOf(lexicon, 'unit_designator', token, country, province);
    const next = rest[index + 1];
    const after = rest[index + 2];
    const nextIsId = next ? isUnitId(next, lexicon) : false;
    const nextIsStreetNumber = nextIsId && followedByStreet(after, lexicon);
    if (next && nextIsId && !nextIsStreetNumber) {
      unit = fold(next);
      rest.splice(index, 2);
    } else if (standaloneUnit(canonical)) {
      unit = standaloneUnit(canonical);
      rest.splice(index, 1);
    } else {
      continue;
    }
    break;
  }

  let numberIndex = rest.findIndex((token) => isCivicToken(token));
  if (
    numberIndex >= 0 &&
    rest[numberIndex + 1] &&
    fold(rest[numberIndex] ?? '') === fold(rest[numberIndex + 1] ?? '') &&
    isCivicToken(rest[numberIndex + 1] ?? '')
  ) {
    numberIndex += 1;
  }
  if (numberIndex < 0) return { unit, number: null, suffix: null, rest };

  const rawNumber = rest[numberIndex] ?? '';
  const { number, suffix } = splitSuffix(rawNumber);
  return { unit, number, suffix, rest: rest.slice(numberIndex + 1) };
}

function splitHyphen(
  token: string,
  country: Country,
): { kind: 'queens'; number: string } | { kind: 'unit'; unit: string; number: string } | null {
  const folded = fold(token);
  const match = /^([A-Z0-9]+)-([A-Z0-9]+)$/.exec(folded);
  if (!match) return null;
  const left = match[1] ?? '';
  const right = match[2] ?? '';
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric && right.length === 2 && country !== 'CA') {
    return { kind: 'queens', number: folded };
  }
  if ((leftNumeric || /^[A-Z]$/.test(left)) && rightNumeric) {
    return { kind: 'unit', unit: left, number: right };
  }
  return null;
}

function isUnitId(token: string, lexicon: Lexicon): boolean {
  const folded = fold(token);
  if (!folded) return false;
  if (lexicon.streetTypes.has(folded) || lexicon.directionals.has(folded) || lexicon.unitMarkers.has(folded)) {
    return false;
  }
  return /^\d+[A-Z]?$/.test(folded) || /^[A-Z]$/.test(folded);
}

function followedByStreet(token: string | undefined, lexicon: Lexicon): boolean {
  if (!token) return false;
  if (isCivicToken(token)) return false;
  const folded = fold(token);
  if (lexicon.unitMarkers.has(folded)) return false;
  return /[A-Z]/.test(folded);
}

function splitSuffix(token: string): { number: string; suffix: string | null } {
  const folded = fold(token);
  const ordinal = /^(\d+)(ST|ND|RD|TH)$/.exec(folded);
  if (ordinal) return { number: ordinal[1] ?? folded, suffix: null };
  const suffix = /^(\d+)([A-Z])$/.exec(folded);
  if (suffix) return { number: suffix[1] ?? folded, suffix: suffix[2] ?? null };
  return { number: folded, suffix: null };
}

function parseStreetRest(
  tokens: string[],
  lexicon: Lexicon,
  country: Country,
  province: string,
): { name: string | null; type: string | null; direction: string | null } {
  const rest = [...tokens];
  let type: string | null = null;
  let direction: string | null = null;

  if (rest.length > 1 && isLeadingType(rest[0] ?? '', lexicon, province)) {
    type = canonicalOf(lexicon, 'street_type', rest[0] ?? '', country, province);
    rest.shift();
  }
  if (rest.length > 1 && lexicon.directionals.has(fold(rest[0] ?? ''))) {
    direction = canonicalOf(lexicon, 'directional', rest[0] ?? '', country, province);
    rest.shift();
  }
  if (rest.length > 1 && lexicon.directionals.has(fold(rest[rest.length - 1] ?? ''))) {
    direction = canonicalOf(lexicon, 'directional', rest[rest.length - 1] ?? '', country, province);
    rest.pop();
  }
  if (rest.length > 1 && lexicon.streetTypes.has(fold(rest[rest.length - 1] ?? ''))) {
    type = canonicalOf(lexicon, 'street_type', rest[rest.length - 1] ?? '', country, province);
    rest.pop();
  }

  const name = ordinalName(rest.join(' ').trim());
  return { name: name || null, type, direction };
}

function isLeadingType(token: string, lexicon: Lexicon, province: string): boolean {
  const folded = fold(token);
  if (!lexicon.streetTypes.has(folded)) return false;
  if (lexicon.beforeNameTypes.has(folded)) return true;
  return province === 'QC' && lexicon.streetTypes.has(folded);
}

function ordinalName(name: string): string {
  return name.replace(/^(\d+)(ST|ND|RD|TH)$/, '$1');
}
