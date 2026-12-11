/** Fold accents and case for lookups. Hyphens stay so 146-27 and MONT-ROYAL survive. */
export function fold(value: string): string {
  return value
    .normalize('NFC')
    .toUpperCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Z0-9 -]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Uppercase, strip punctuation, keep accents, hyphens, and the unit marker from `#`. */
export function preprocess(raw: string): string[] {
  const cleaned = raw
    .normalize('NFC')
    .replace(/#/g, ' UNIT ')
    .replace(/[’']/g, '')
    .replace(/&/g, ' AND ')
    .replace(/[.,;:()"\\[\]{}!?]/g, ' ')
    .replace(/\//g, ' ')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.split(' ') : [];
}

export function isCivicToken(token: string): boolean {
  const folded = fold(token);
  return /^\d+$/.test(folded) || /^\d+-\d+$/.test(folded) || /^\d+[A-Z]$/.test(folded);
}
