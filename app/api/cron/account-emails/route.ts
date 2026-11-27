import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/admin';
import { deliverAccountChangeEmail } from '@/lib/server/accountChangeEmails';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const provided = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  if (!secret) return NextResponse.json({ error: 'Email recovery is not configured.' }, { status: 503 });
  if (Buffer.byteLength(provided) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  if (process.env.ACCOUNT_CHANGE_EMAILS_ENABLED !== 'true') return NextResponse.json({ enabled: false });
  const live = process.env.NODE_ENV === 'production';
  if (!live && !process.env.ACCOUNT_CHANGE_EMAIL_TEST_RECIPIENT?.trim()) return NextResponse.json({ error: 'A test recipient is required.' }, { status: 503 });
  const { data, error } = await supabaseAdmin.from('AccountChangeEmails').select('id').eq('status', 'pending').eq('livemode', live).lte('nextAttemptAt', new Date().toISOString()).order('nextAttemptAt').limit(20);
  if (error) return NextResponse.json({ error: 'Unable to load pending emails.' }, { status: 503 });
  const deadline = Date.now() + 210000;
  let failures = 0;
  for (const row of data ?? []) {
    if (Date.now() >= deadline) break;
    try { await deliverAccountChangeEmail(row.id); }
    catch { failures++; console.error('[account-change-email] Retry failed', { id: row.id }); }
  }
  // Pending rows that exceeded the safe provider retry window need attention.
  const { count, error: reviewError } = await supabaseAdmin.from('AccountChangeEmails').select('id', { count: 'exact', head: true }).eq('status', 'review').eq('livemode', live);
  if (count) console.error('[account-change-email] Manual review required', { count });
  return NextResponse.json({ ok: !failures && !count && !reviewError, failures, review: count ?? 0 }, { status: failures || count || reviewError ? 503 : 200 });
}
