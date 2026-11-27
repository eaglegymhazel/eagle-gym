import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { billingStripe } from '@/lib/server/subscriptionManagement';
import { reconcileCancellationBookings } from '@/lib/server/cancellationReconciliation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const provided = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  if (!secret) return NextResponse.json({ error: 'Cancellation reconciliation is not configured.' }, { status: 503 });
  if (Buffer.byteLength(provided) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }
  // Development must never scan the shared database beyond an explicit TEST account.
  const live = process.env.NODE_ENV === 'production';
  const accountId = live ? undefined : process.env.CANCELLATION_RECONCILIATION_TEST_ACCOUNT_ID?.trim();
  if (!live && !accountId) return NextResponse.json({ error: 'A scoped TEST account is required.' }, { status: 503 });
  const deadline = Date.now() + 240_000;
  const results = [];
  for (const programme of ['competition', 'recreational'] as const) {
    try {
      results.push({ programme, ...await reconcileCancellationBookings({ stripe: billingStripe(programme), programme, livemode: live, accountId, deadline }) });
    } catch (error) {
      results.push({ programme, complete: false, failures: [{ reason: error instanceof Error ? error.message : 'Unable to reconcile cancellations' }] });
    }
  }
  const ok = results.every(result => result.complete && !result.failures.length);
  // Hosting/scheduler monitoring must alert on non-2xx and missing executions.
  // Do not silently report success after a partial scan or failed subscription.
  if (ok) console.info('[cancellation-reconciliation]', { ok, results });
  else console.error('[cancellation-reconciliation]', { ok, results });
  return NextResponse.json({ ok, results }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
