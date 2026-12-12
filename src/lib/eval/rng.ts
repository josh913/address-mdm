import { createHash } from 'node:crypto';

/** Hashes the parts into an unsigned 32-bit value. Stable across machines and Node versions. */
export function hashSeed(...parts: Array<string | number | bigint>): number {
  const digest = createHash('sha256').update(parts.map(String).join('\u0000')).digest();
  return digest.readUInt32BE(0);
}

/** UUID-shaped id derived from the parts, so ids repeat for the same seed and batch name. */
export function stableUuid(...parts: Array<string | number | bigint>): string {
  const hex = createHash('sha256').update(parts.map(String).join('\u0000')).digest('hex');
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}

/** mulberry32: a small seeded generator. Never reads the clock or Math.random. */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(maxExclusive: number): number {
    return Math.floor(this.next() * maxExclusive);
  }

  range(minInclusive: number, maxInclusive: number): number {
    return minInclusive + this.int(maxInclusive - minInclusive + 1);
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Cannot pick from an empty list');
    return items[this.int(items.length)] as T;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let index = out.length - 1; index > 0; index -= 1) {
      const other = this.int(index + 1);
      const held = out[index] as T;
      out[index] = out[other] as T;
      out[other] = held;
    }
    return out;
  }
}

export function rngFor(seed: bigint | number, ...label: Array<string | number>): Rng {
  return new Rng(hashSeed('address-mdm-dirty', seed, ...label));
}
