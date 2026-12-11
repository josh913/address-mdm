import { NextResponse, type NextRequest } from 'next/server';
import { requireHealthAccess } from '@/lib/api-guard';
import { healthHttpStatus, runHealthCheck } from '@/lib/health';

export const dynamic = 'force-dynamic';

/**
 * Read-only health check (APP-005, APP-006, D-021).
 * No Geoapify call and no `?deep=1` probe in v0.1.4. Query params are ignored.
 */
export async function GET(request: NextRequest) {
  const denied = await requireHealthAccess(request);
  if (denied) return denied;

  const report = await runHealthCheck();
  if (report.status === 'fail') {
    console.error(`health check failed: ${report.checks.database.reason ?? 'unknown'}`);
  }
  return NextResponse.json(report, {
    status: healthHttpStatus(report.status),
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
