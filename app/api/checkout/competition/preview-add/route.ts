import { NextResponse } from 'next/server';
import { getBootstrapAccount } from '@/lib/server/bootstrapAccount';
import { competitionAddition } from '@/lib/server/competitionAddition';
import { signBillingPreview } from '@/lib/server/subscriptionManagement';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    const context = await getBootstrapAccount();
    if (context.status !== 'existing') return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const body = await request.json();
    if (typeof body.draftId !== 'string') return NextResponse.json({ error: 'Select your classes first.' }, { status: 400 });
    const result = await competitionAddition(context.account.id, body.draftId);
    const previewToken = signBillingPreview({ accountId: context.account.id, subscriptionId: result.subscription.id, draftId: body.draftId, fingerprint: result.fingerprint, prorationDate: result.preview.prorationDate, expires: Date.now() + 5 * 60000 });
    return NextResponse.json({ ...result.preview, previewToken }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error && !('type' in error) ? error.message : 'Unable to calculate this change. Please contact Eaglegym1@gmail.com.' }, { status: 409 });
  }
}
