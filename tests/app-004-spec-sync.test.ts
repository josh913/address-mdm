import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { APP_VERSION } from '../src/lib/version';

type Requirement = {
  id: string;
  since_version: string;
  status: string;
  tests?: string[];
};

const V01 = [
  'APP-001',
  'APP-002',
  'APP-003',
  'APP-004',
  'DATA-001',
  'SEED-001',
  'SEED-002',
  'SEED-003',
  'SEED-004',
  'SEED-005',
  'UI-002',
];

describe('APP-004 same-PR spec and changelog update', () => {
  const doc = parse(readFileSync('docs/requirements.yaml', 'utf8')) as { requirements: Requirement[] };
  const spec = readFileSync('docs/SPEC.md', 'utf8');
  const changelog = readFileSync('CHANGELOG.md', 'utf8');

  it('marks this release live, lists a test file for each requirement, and leaves later work planned', () => {
    expect(APP_VERSION).toBe('v0.1.0');
    expect(spec).toContain('v0.1.0 is live');
    expect(changelog).toContain('## v0.1.0');
    for (const id of V01) {
      const requirement = doc.requirements.find((item) => item.id === id);
      expect(requirement?.since_version).toBe('v0.1.0');
      expect(requirement?.status).toBe('live');
      expect(requirement?.tests?.length).toBeGreaterThan(0);
      for (const test of requirement?.tests ?? []) expect(existsSync(test)).toBe(true);
      expect(spec.split(`### ${id} ·`)[1]?.slice(0, 280)).toContain('Status: live');
      expect(changelog).toContain(id);
    }
    const later = doc.requirements.filter((item) => item.since_version !== 'v0.1.0');
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((item) => item.status === 'planned')).toBe(true);
  });
});
