import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

describe('APP-001 separate project and stack', () => {
  it('is its own Next.js TypeScript app and does not use Blob', () => {
    expect(pkg.name).toBe('address-mdm');
    expect(pkg.name).not.toBe('research-desk');
    expect(pkg.dependencies?.next).toBeTruthy();
    expect(pkg.dependencies?.react).toBeTruthy();
    expect(pkg.dependencies?.pg).toBeTruthy();
    expect(pkg.devDependencies?.typescript).toBeTruthy();
    const all = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(Object.keys(all).some((name) => name.includes('blob'))).toBe(false);
    expect(readFileSync('src/app/layout.tsx', 'utf8')).toContain('Address MDM');
    expect(readFileSync('src/proxy.ts', 'utf8')).toContain('export async function proxy');
    expect(readFileSync('tsconfig.json', 'utf8')).toContain('"strict": true');
  });

  it('tells Josh to connect Vercel and add Neon, without a research-desk dependency', () => {
    const readme = readFileSync('README.md', 'utf8');
    expect(readme).toContain('Neon');
    expect(readme).toContain('Marketplace');
    expect(readme).toContain('APP_PASSWORD');
    expect(readme).toContain('npm run seed');
    expect(readme.toLowerCase()).not.toContain('josh-sheriff/research-desk');
  });
});
