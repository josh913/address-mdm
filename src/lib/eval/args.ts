/** Minimal `--name value` and `--flag` parsing for the eval scripts. */
export function parseArgs(argv: readonly string[], flags: ReadonlySet<string> = new Set()): Map<string, string> {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`);
    const name = arg.slice(2);
    if (flags.has(name)) {
      values.set(name, 'true');
      continue;
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) throw new Error(`Missing value for --${name}`);
    values.set(name, next);
    index += 1;
  }
  return values;
}

export function assertKnown(values: ReadonlyMap<string, string>, known: readonly string[]): void {
  for (const name of values.keys()) {
    if (!known.includes(name)) throw new Error(`Unknown option --${name}`);
  }
}

export function parseSeed(raw: string | undefined, fallback: bigint): bigint {
  if (raw === undefined) return fallback;
  if (!/^\d{1,18}$/.test(raw)) throw new Error('--seed must be a whole number of up to 18 digits');
  return BigInt(raw);
}

export function parseVolume(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw new Error('--volume must be a whole number');
  const value = Number(raw);
  if (value < min || value > max) throw new Error(`--volume must be between ${min} and ${max}`);
  return value;
}

export function parseBatchName(raw: string | undefined, fallback: string): string {
  const name = raw ?? fallback;
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) {
    throw new Error('--batch-name may use letters, digits, underscore, dot and dash (up to 64 characters)');
  }
  return name;
}

export function parseThreshold(raw: string | undefined, fallback: number, label: string): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`--${label} must be a number from 0 to 1`);
  return value;
}
