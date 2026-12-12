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

const LIVE: Record<string, string[]> = {
  'v0.1.0': [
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
  ],
  'v0.1.1': [
    'PIPE-001',
    'PIPE-002',
    'PIPE-003',
    'PIPE-004',
    'PIPE-005',
    'PIPE-006',
    'PIPE-007',
    'PIPE-008',
    'PIPE-009',
    'UI-001',
  ],
  'v0.1.2': [
    'DATA-002',
    'REV-001',
    'REV-002',
    'UI-003',
    'UI-004',
    'UI-005',
    'VER-001',
    'VER-002',
    'VER-003',
    'VER-004',
    'VER-005',
    'VER-006',
  ],
  'v0.1.4': ['APP-005', 'APP-006'],
  'v0.1.5': ['EVAL-001', 'EVAL-002', 'EVAL-003', 'EVAL-004', 'PIPE-010', 'APP-007'],
};

describe('APP-004 same-PR spec and changelog update', () => {
  const doc = parse(readFileSync('docs/requirements.yaml', 'utf8')) as { requirements: Requirement[] };
  const spec = readFileSync('docs/SPEC.md', 'utf8');
  const changelog = readFileSync('CHANGELOG.md', 'utf8');

  it('marks this release live, lists a test file for each requirement, and leaves later work planned', () => {
    expect(APP_VERSION).toBe('v0.1.5');
    expect(spec).toContain('v0.1.5 is live');
    expect(changelog).toContain('## v0.1.1');
    expect(changelog).toContain('## v0.1.0');
    for (const [version, ids] of Object.entries(LIVE)) {
      for (const id of ids) {
        const requirement = doc.requirements.find((item) => item.id === id);
        expect(requirement?.since_version).toBe(version);
        expect(requirement?.status).toBe('live');
        expect(requirement?.tests?.length).toBeGreaterThan(0);
        for (const test of requirement?.tests ?? []) expect(existsSync(test)).toBe(true);
        expect(spec.split(`### ${id} ·`)[1]?.slice(0, 400)).toContain('Status: live');
        expect(changelog).toContain(id);
      }
    }
    const later = doc.requirements.filter((item) => item.status !== 'live');
    expect(later.every((item) => item.status === 'planned')).toBe(true);
    expect(later.every((item) => item.since_version === 'v0.1.5')).toBe(true);
  });
});
