import type { Rng } from '@/lib/eval/rng';
import type { MutationType } from '@/lib/eval/catalog';

export type CleanMaster = {
  master_id: string;
  country: 'CA' | 'US';
  unit: string | null;
  street_number: string;
  street_name: string;
  street_type: string | null;
  street_direction: string | null;
  city: string;
  municipality_raw: string;
  province_state: string;
  postal_code: string | null;
  postal_area: string | null;
  seed_source: string;
  seed_source_id: string;
};

export type Parts = {
  country: 'CA' | 'US';
  unit: string | null;
  number: string;
  name: string;
  type: string | null;
  dir: string | null;
  city: string;
  prov: string;
  postal: string | null;
};

export type UnitStyle = 'hyphen' | 'unit_prefix' | 'hash' | 'apt_suffix' | 'apt_prefix' | 'app_fr';
export type FieldOrder = 'normal' | 'city_first' | 'postal_first';

export type RenderOptions = {
  unitStyle: UnitStyle;
  order: FieldOrder;
  frenchOrder: boolean;
};

export type TextOp = 'noise' | 'punctuation_spacing' | 'casing';

export type MutationState = {
  master: CleanMaster;
  parts: Parts;
  options: RenderOptions;
  textOps: TextOp[];
};

/** Lookups built once from all clean masters, so a mutation never lands on a real address. */
export type MutationContext = {
  buildingKeys: Set<string>;
  buildingUnits: Map<string, Set<string>>;
  streetNames: Set<string>;
};

export function buildingKey(input: {
  postal: string | null;
  number: string;
  name: string;
  type: string | null;
  dir: string | null;
}): string {
  return [input.postal ?? '', input.number, input.name, input.type ?? '', input.dir ?? ''].join('|');
}

export function buildContext(masters: readonly CleanMaster[]): MutationContext {
  const buildingKeys = new Set<string>();
  const buildingUnits = new Map<string, Set<string>>();
  const streetNames = new Set<string>();
  for (const master of masters) {
    const key = buildingKey({
      postal: master.postal_code,
      number: master.street_number,
      name: master.street_name,
      type: master.street_type,
      dir: master.street_direction,
    });
    buildingKeys.add(key);
    streetNames.add(master.street_name);
    if (master.unit) {
      const units = buildingUnits.get(key) ?? new Set<string>();
      units.add(master.unit);
      buildingUnits.set(key, units);
    }
  }
  return { buildingKeys, buildingUnits, streetNames };
}

export function pristineState(master: CleanMaster): MutationState {
  return {
    master,
    parts: {
      country: master.country,
      unit: master.unit,
      number: master.street_number,
      name: master.street_name,
      type: master.street_type,
      dir: master.street_direction,
      city: master.municipality_raw || master.city,
      prov: master.province_state,
      postal: master.postal_code,
    },
    options: { unitStyle: 'hyphen', order: 'normal', frenchOrder: false },
    textOps: [],
  };
}

export function formatPostal(country: 'CA' | 'US', postal: string): string {
  return country === 'CA' && postal.length === 6 ? `${postal.slice(0, 3)} ${postal.slice(3)}` : postal;
}

/** The same shape the seed writes to `master_address.full_address` when no options are set. */
export function renderText(state: MutationState): string {
  const { parts, options } = state;
  const unit = parts.unit;
  const unitStyle = unit ? options.unitStyle : 'hyphen';
  const hyphenNumber = unit && unitStyle === 'hyphen' ? `${unit}-${parts.number}` : parts.number;

  let body: Array<string | null>;
  if (options.frenchOrder) body = [hyphenNumber, parts.type, parts.name, parts.dir];
  else if (parts.country === 'US') body = [hyphenNumber, parts.dir, parts.name, parts.type];
  else body = [hyphenNumber, parts.name, parts.type, parts.dir];
  let street = body.filter((part) => part).join(' ');

  if (unit) {
    if (unitStyle === 'unit_prefix') street = `UNIT ${unit}, ${street}`;
    else if (unitStyle === 'hash') street = `#${unit} ${street}`;
    else if (unitStyle === 'apt_prefix') street = `APT ${unit}, ${street}`;
    else if (unitStyle === 'apt_suffix') street = `${street}, APT ${unit}`;
    else if (unitStyle === 'app_fr') street = `${street}, APP. ${unit}`;
  }

  const postal = parts.postal ? formatPostal(parts.country, parts.postal) : null;
  const region = postal ? `${parts.prov} ${postal}` : parts.prov;
  const order = options.order === 'postal_first' && !postal ? 'city_first' : options.order;
  if (order === 'city_first') return `${parts.city}, ${street}, ${region}`;
  if (order === 'postal_first' && postal) return `${postal} ${street}, ${parts.city}, ${parts.prov}`;
  return `${street}, ${parts.city}, ${region}`;
}

type Mutation = {
  type: Exclude<MutationType, 'fake'>;
  applies: (state: MutationState, context: MutationContext) => boolean;
  apply: (state: MutationState, rng: Rng, context: MutationContext) => void;
};

const FULL_TYPE: Readonly<Record<string, string>> = {
  AVE: 'AVENUE',
  AV: 'AVENUE',
  ST: 'STREET',
  RD: 'ROAD',
  DR: 'DRIVE',
  BLVD: 'BOULEVARD',
  BOUL: 'BOULEVARD',
  CRES: 'CRESCENT',
  CRT: 'COURT',
  CT: 'COURT',
  PL: 'PLACE',
  LN: 'LANE',
  TRL: 'TRAIL',
  TERR: 'TERRACE',
  TER: 'TERRACE',
  PKWY: 'PARKWAY',
  CIR: 'CIRCLE',
  SQ: 'SQUARE',
  CH: 'CHEMIN',
  TSSE: 'TERRASSE',
};

const FULL_DIRECTION: Readonly<Record<string, string>> = { N: 'NORTH', S: 'SOUTH', E: 'EAST', W: 'WEST' };

const FRENCH_TYPE: Readonly<Record<string, string>> = {
  AV: 'AVENUE',
  RUE: 'RUE',
  BOUL: 'BOULEVARD',
  CH: 'CHEMIN',
  PL: 'PLACE',
  CRES: 'CROISSANT',
  TSSE: 'TERRASSE',
};

const CA_FSA_LETTERS = 'ABCEGHJKLMNPRSTVXY';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
}

function changeDigit(rng: Rng, digit: string): string {
  const options = '0123456789'.split('').filter((candidate) => candidate !== digit);
  return rng.pick(options);
}

function changeLetter(rng: Rng, letter: string, pool = ALPHABET): string {
  const options = pool.split('').filter((candidate) => candidate !== letter);
  return rng.pick(options);
}

function changeChar(rng: Rng, char: string, country: 'CA' | 'US', index: number): string {
  if (/\d/.test(char)) return changeDigit(rng, char);
  return changeLetter(rng, char, country === 'CA' && index === 0 ? CA_FSA_LETTERS : ALPHABET);
}

function transposeCandidates(number: string): number[] {
  const out: number[] = [];
  for (let index = 0; index < number.length - 1; index += 1) {
    const left = number[index] ?? '';
    const right = number[index + 1] ?? '';
    if (/\d/.test(left) && /\d/.test(right) && left !== right) out.push(index);
  }
  return out;
}

function swapAt(number: string, index: number): string {
  const chars = number.split('');
  const held = chars[index] as string;
  chars[index] = chars[index + 1] as string;
  chars[index + 1] = held;
  return chars.join('');
}

function stateBuildingKey(state: MutationState, number = state.parts.number): string {
  return buildingKey({
    postal: state.master.postal_code,
    number,
    name: state.master.street_name,
    type: state.master.street_type,
    dir: state.master.street_direction,
  });
}

function transposeOptions(state: MutationState, context: MutationContext): string[] {
  return transposeCandidates(state.parts.number)
    .map((index) => swapAt(state.parts.number, index))
    .filter((next) => !context.buildingKeys.has(stateBuildingKey(state, next)));
}

function wrongUnitOptions(state: MutationState, context: MutationContext): string[] {
  const unit = state.parts.unit;
  if (!unit) return [];
  const taken = context.buildingUnits.get(stateBuildingKey(state, state.master.street_number)) ?? new Set<string>();
  const candidates: string[] = [];
  if (/^\d+$/.test(unit)) {
    const value = Number(unit);
    for (const delta of [1, 2, 3, 5, 10, 11, -1, -2, -3, -10]) {
      const next = value + delta;
      if (next > 0) candidates.push(String(next));
    }
  } else if (/^[A-Z]$/.test(unit)) {
    const code = unit.charCodeAt(0) - 65;
    for (const delta of [1, 2, 3, -1, -2]) {
      const next = code + delta;
      if (next >= 0 && next < 26) candidates.push(String.fromCharCode(65 + next));
    }
  } else if (/^\d+[A-Z]$/.test(unit)) {
    const digits = unit.slice(0, -1);
    const letter = unit.slice(-1);
    for (const next of ['A', 'B', 'C', 'D']) if (next !== letter) candidates.push(`${digits}${next}`);
  }
  return candidates.filter((candidate) => candidate !== unit && !taken.has(candidate));
}

function aliasOptions(state: MutationState): string[] {
  const { master, parts } = state;
  const out = new Set<string>();
  if (master.municipality_raw && master.municipality_raw !== master.city) out.add(master.city);
  if (master.postal_area === 'L4E') out.add('OAK RIDGES');
  if (master.postal_area === '11354') out.add('FLUSHING');
  if (master.postal_area === '11102') out.add('ASTORIA');
  if (master.postal_area === '90028') out.add('HOLLYWOOD');
  if (master.postal_area === '91401') out.add('VAN NUYS');
  out.delete(parts.city);
  return [...out];
}

function typoWords(name: string): number[] {
  const words = name.split(' ');
  return words.map((word, index) => (/^\p{L}{4,}$/u.test(word) ? index : -1)).filter((index) => index >= 0);
}

function typoWord(rng: Rng, word: string): string {
  const chars = word.split('');
  const kind = rng.int(4);
  if (kind === 0) {
    const swaps: number[] = [];
    for (let index = 0; index < chars.length - 1; index += 1) if (chars[index] !== chars[index + 1]) swaps.push(index);
    if (swaps.length > 0) {
      const at = rng.pick(swaps);
      const held = chars[at] as string;
      chars[at] = chars[at + 1] as string;
      chars[at + 1] = held;
      return chars.join('');
    }
  }
  if (kind === 1 && chars.length > 4) {
    chars.splice(rng.range(1, chars.length - 1), 1);
    return chars.join('');
  }
  if (kind === 2) {
    const at = rng.range(1, chars.length - 1);
    chars[at] = changeLetter(rng, chars[at] as string);
    return chars.join('');
  }
  const at = rng.range(1, chars.length - 1);
  chars.splice(at, 0, chars[at] as string);
  return chars.join('');
}

const postalFilled = (state: MutationState): boolean => Boolean(state.parts.postal);

const MUTATIONS: readonly Mutation[] = [
  {
    type: 'abbrev_swap',
    applies: (state) => {
      const { type, dir } = state.parts;
      return Boolean((type && FULL_TYPE[type] && FULL_TYPE[type] !== type) || (dir && FULL_DIRECTION[dir]));
    },
    apply: (state) => {
      const { type, dir } = state.parts;
      if (type && FULL_TYPE[type]) state.parts.type = FULL_TYPE[type] as string;
      if (dir && FULL_DIRECTION[dir]) state.parts.dir = FULL_DIRECTION[dir] as string;
    },
  },
  {
    type: 'dropped_postal',
    applies: postalFilled,
    apply: (state) => {
      state.parts.postal = null;
    },
  },
  {
    type: 'wrong_postal',
    applies: postalFilled,
    apply: (state, rng) => {
      const postal = state.parts.postal as string;
      const index = rng.int(3);
      const chars = postal.split('');
      chars[index] = changeChar(rng, chars[index] as string, state.parts.country, index);
      state.parts.postal = chars.join('');
    },
  },
  {
    type: 'wrong_postal_same_fsa',
    applies: postalFilled,
    apply: (state, rng) => {
      const postal = state.parts.postal as string;
      const chars = postal.split('');
      const tail: number[] = [];
      for (let index = 3; index < chars.length; index += 1) tail.push(index);
      const first = rng.pick(tail);
      chars[first] = changeChar(rng, chars[first] as string, state.parts.country, first);
      if (tail.length > 1 && rng.chance(0.4)) {
        const second = rng.pick(tail.filter((index) => index !== first));
        chars[second] = changeChar(rng, chars[second] as string, state.parts.country, second);
      }
      state.parts.postal = chars.join('');
    },
  },
  {
    type: 'typo',
    applies: (state) => typoWords(state.parts.name).length > 0,
    apply: (state, rng) => {
      const words = state.parts.name.split(' ');
      const at = rng.pick(typoWords(state.parts.name));
      let next = typoWord(rng, words[at] as string);
      if (next === words[at]) next = `${next}${next[next.length - 1]}`;
      words[at] = next;
      state.parts.name = words.join(' ');
    },
  },
  {
    type: 'transposed_numbers',
    applies: (state, context) => transposeOptions(state, context).length > 0,
    apply: (state, rng, context) => {
      state.parts.number = rng.pick(transposeOptions(state, context));
    },
  },
  {
    type: 'alias_city',
    applies: (state) => aliasOptions(state).length > 0,
    apply: (state, rng) => {
      state.parts.city = rng.pick(aliasOptions(state));
    },
  },
  {
    type: 'unit_format',
    applies: (state) => Boolean(state.parts.unit),
    apply: (state, rng) => {
      const styles: UnitStyle[] = ['unit_prefix', 'hash', 'apt_suffix', 'apt_prefix'];
      if (state.parts.prov === 'QC') styles.push('app_fr');
      state.options.unitStyle = rng.pick(styles);
    },
  },
  {
    type: 'missing_unit',
    applies: (state) => Boolean(state.parts.unit),
    apply: (state) => {
      state.parts.unit = null;
    },
  },
  {
    type: 'wrong_unit',
    applies: (state, context) => wrongUnitOptions(state, context).length > 0,
    apply: (state, rng, context) => {
      state.parts.unit = rng.pick(wrongUnitOptions(state, context));
    },
  },
  {
    type: 'punctuation_spacing',
    applies: () => true,
    apply: (state) => {
      state.textOps.push('punctuation_spacing');
    },
  },
  {
    type: 'casing',
    applies: () => true,
    apply: (state) => {
      state.textOps.push('casing');
    },
  },
  {
    type: 'fr_en_variant',
    applies: (state) => {
      const { parts } = state;
      if (parts.country !== 'CA' || parts.prov !== 'QC') return false;
      const accents = stripAccents(parts.name) !== parts.name || stripAccents(parts.city) !== parts.city;
      return accents || Boolean(parts.type && FRENCH_TYPE[parts.type]);
    },
    apply: (state) => {
      const { parts } = state;
      parts.name = stripAccents(parts.name);
      parts.city = stripAccents(parts.city);
      if (parts.type && FRENCH_TYPE[parts.type]) {
        parts.type = FRENCH_TYPE[parts.type] as string;
        state.options.frenchOrder = true;
      }
    },
  },
  {
    type: 'field_order',
    applies: () => true,
    apply: (state, rng) => {
      state.options.order = rng.pick<FieldOrder>(['city_first', 'postal_first']);
    },
  },
  {
    type: 'noise',
    applies: () => true,
    apply: (state) => {
      state.textOps.push('noise');
    },
  },
];

const BY_TYPE = new Map(MUTATIONS.map((mutation) => [mutation.type, mutation]));

/** Component-level mutations run before rendering, in this fixed order. */
const APPLY_ORDER: ReadonlyArray<Mutation['type']> = MUTATIONS.map((mutation) => mutation.type);

export function mutationApplies(type: MutationType, state: MutationState, context: MutationContext): boolean {
  if (type === 'fake') return false;
  return BY_TYPE.get(type)?.applies(state, context) ?? false;
}

/** Applies the chosen mutations in catalog order. Returns the types that actually changed the record. */
export function applyMutations(
  chosen: ReadonlySet<MutationType>,
  state: MutationState,
  rng: Rng,
  context: MutationContext,
): MutationType[] {
  const applied: MutationType[] = [];
  for (const type of APPLY_ORDER) {
    if (!chosen.has(type)) continue;
    const mutation = BY_TYPE.get(type);
    if (!mutation || !mutation.applies(state, context)) continue;
    mutation.apply(state, rng, context);
    applied.push(type);
  }
  return applied;
}

const NOISE_PREFIX = ['ATTN: RECEIVING, ', 'C/O ACCOUNTS PAYABLE, ', 'ATTN: ACCOUNTS ', 'C/O FRONT DESK '];
const NOISE_SUFFIX = [' TEL 555-0142', ', PH: 555-0199 EXT 4', ' (DELIVER TO REAR DOOR)', ', CALL 555-0123 BEFORE DELIVERY'];

function titleCase(text: string): string {
  return text.toLowerCase().replace(/(^|[\s,.-])(\p{L})/gu, (_, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
}

/** Text-level mutations. Order is fixed: noise, punctuation and spacing, then casing. */
export function applyTextOps(text: string, ops: readonly TextOp[], rng: Rng): string {
  let out = text;
  if (ops.includes('noise')) {
    out = rng.chance(0.5) ? `${rng.pick(NOISE_PREFIX)}${out}` : `${out}${rng.pick(NOISE_SUFFIX)}`;
  }
  if (ops.includes('punctuation_spacing')) {
    const before = out;
    const kind = rng.int(4);
    if (kind === 0) out = out.replace(/ /g, (space) => (rng.chance(0.4) ? '  ' : space));
    else if (kind === 1) out = out.replace(/, /g, (comma) => (rng.chance(0.6) ? ' ,' : comma));
    else if (kind === 2) out = out.replace(/, /g, ',,').replace(/ (AVE|ST|RD|DR|BLVD|AV|BOUL|CRES|CRT|PL|CT|LANE)\b/, ' $1.');
    else out = `${out}.`.replace(/, /g, ',');
    if (out === before) out = out.replace(' ', '  ');
  }
  if (ops.includes('casing')) {
    const kind = rng.int(3);
    if (kind === 0) out = out.toLowerCase();
    else if (kind === 1) out = titleCase(out);
    else {
      out = out
        .split(' ')
        .map((word) => (rng.chance(0.5) ? word.toLowerCase() : word))
        .join(' ');
      if (out === text) out = out.toLowerCase();
    }
  }
  return out;
}

const FAKE_STREETS = [
  'IMAGINARY',
  'NOSUCH',
  'MICKEY MOUSE',
  'FAKEVILLE',
  'QWERTY',
  'UNICORN',
  'XYZZY',
  'ATLANTIS',
  'NEVERLAND',
  'ZZYZX',
  'PLACEHOLDER',
  'TESTBED',
];

export type FakeResult = { text: string; variant: 'far_number' | 'invented_street' };

/** A fabricated address in a real postal area. It never matches an existing street number and name. */
export function fabricate(master: CleanMaster, rng: Rng, context: MutationContext): FakeResult {
  const state = pristineState(master);
  state.parts.unit = null;
  const farNumber = rng.chance(0.5);
  if (farNumber) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const number = master.street_number.includes('-')
        ? `${rng.range(900, 999)}-${rng.range(10, 99)}`
        : String(rng.range(90000, 99999));
      if (!context.buildingKeys.has(stateBuildingKey(state, number))) {
        state.parts.number = number;
        return { text: renderText(state), variant: 'far_number' };
      }
    }
  }
  const names = FAKE_STREETS.filter((name) => !context.streetNames.has(name));
  state.parts.name = rng.pick(names);
  return { text: renderText(state), variant: 'invented_street' };
}
