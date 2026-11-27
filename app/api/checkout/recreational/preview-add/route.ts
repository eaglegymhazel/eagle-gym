import { NextResponse } from 'next/server';
import { getBootstrapAccount } from '@/lib/server/bootstrapAccount';
import { recreationalAddition } from '@/lib/server/recreationalAddition';
import { signBillingPreview } from '@/lib/server/subscriptionManagement';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    const context = await getBootstrapAccount();
    if (context.status !== 'existing') return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const body = await request.json();
    const result = await recreationalAddition(context.account.id, body.childId, body.classIds);
    const previewToken = signBillingPreview({ accountId: context.account.id, subscriptionId: result.subscription.id, childId: result.childId, classIds: result.classIds, fingerprint: result.fingerprint, prorationDate: result.preview.prorationDate, expires: Date.now() + 5 * 60000 });
    return NextResponse.json({ ...result.preview, previewToken }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return NextResponse.json({ error: error instanceof Error && !('type' in error) ? error.message : 'Unable to calculate this change. Please contact the club.' }, { status: 409 }); }
}
