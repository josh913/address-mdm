import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/match/route';
import { signSession } from '../src/lib/auth';

describe('PIPE-007 match API', () => {
  it('returns parsed components, the blocking layer, top candidates, band, and decision', async () => {
    const refused = await POST(
      new NextRequest('http://localhost/api/match', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input: '12261 Yonge St, Richmond Hill' }),
      }),
    );
    expect(refused.status).toBe(401);

    const token = await signSession('test-password');
    const response = await POST(
      new NextRequest('http://localhost/api/match', {
        method: 'POST',
        headers: { cookie: `mdm_session=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ input: '12261 Yonge St, Richmond Hill' }),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      parsed: { street_number: string; street_name: string; city: string };
      blocking_layer: string;
      candidates: Array<{ rank: number; component_scores: Record<string, number>; total_score: number }>;
      band: string;
      decision: string;
      score: number;
    };
    expect(body.parsed.street_number).toBe('12261');
    expect(body.parsed.street_name).toBe('YONGE');
    expect(body.parsed.city).toBe('RICHMOND HILL');
    expect(body.blocking_layer).toBeTruthy();
    expect(body.candidates.length).toBeGreaterThan(0);
    expect(body.candidates.length).toBeLessThanOrEqual(5);
    expect(body.candidates[0]?.component_scores).toHaveProperty('street_name');
    expect(body.candidates[0]?.total_score).toBeTypeOf('number');
    expect(body.band).toBeTruthy();
    expect(body.decision).toBeTruthy();
    expect(body.score).toBeTypeOf('number');
  });
});
