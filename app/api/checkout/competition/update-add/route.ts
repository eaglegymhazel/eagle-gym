import Stripe from 'stripe';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/admin';
import { getBootstrapAccount } from '@/lib/server/bootstrapAccount';
import { competitionAddition } from '@/lib/server/competitionAddition';
import { finalizeCompetitionSubscriptionAddition } from '@/lib/server/classAdditionCompletion';
import { prepareAccountChangeEmail } from '@/lib/server/accountChangeEmails';
import { readBillingPreview, claimBillingOperation, releaseBillingOperation } from '@/lib/server/subscriptionManagement';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  let lock: { id: string; token: string } | null = null;
  let groupId = '';
  let mutationStarted = false;
  let refreshPreview = true;
  try {
    const context = await getBootstrapAccount();
    if (context.status !== 'existing') return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const body = await request.json();
    if (body.acceptedTerms !== true) return NextResponse.json({ error: "Please read and accept the booking terms before continuing." }, { status: 400 });
    const signed = readBillingPreview(body.previewToken);
    if (signed.accountId !== context.account.id || signed.draftId !== body.draftId || typeof signed.subscriptionId !== 'string' || typeof signed.prorationDate !== 'number') throw new Error('Refresh the subscription preview before confirming.');
    const token = await claimBillingOperation(context.account.id, signed.subscriptionId);
    lock = { id: signed.subscriptionId, token };
    // The signed quote identifies the subscription; fully validate once under
    // the cross-request lock instead of repeating every Stripe read twice.
    const result = await competitionAddition(context.account.id, body.draftId, signed.prorationDate);
    if (result.subscription.id !== signed.subscriptionId) throw new Error('Your subscription changed. Refresh the preview before confirming.');
    if (!Array.isArray(body.selections) || body.selections.some((s: unknown) => !s || typeof s !== 'object' || !('classId' in s) || !('bookedDurationMinutes' in s))) throw new Error('Refresh your selected classes before confirming.');
    const selected = body.selections.map((s: { classId: unknown; bookedDurationMinutes: unknown }) => ({ classId: s.classId, bookedDurationMinutes: s.bookedDurationMinutes })).sort((a: { classId: unknown }, b: { classId: unknown }) => String(a.classId).localeCompare(String(b.classId)));
    const saved = [...result.draft.selections].sort((a, b) => a.classId.localeCompare(b.classId));
    if (JSON.stringify(selected) !== JSON.stringify(saved)) throw new Error('Your selected classes have changed. Refresh your selection before confirming.');
    if (result.fingerprint !== signed.fingerprint) throw new Error('Your booking details have changed. Please review the refreshed price and first class dates, then confirm again.');
    refreshPreview = false;
    const { data, error } = await supabaseAdmin.rpc('create_competition_class_booking_hold', {
      p_account_id: context.account.id, p_child_id: result.draft.childId, p_selections: result.draft.selections, p_hold_minutes: 31,
    });
    if (error) throw new Error('The selected class spaces could not be reserved. Please refresh your selection.');
    groupId = Array.isArray(data) ? data[0]?.booking_group_id : '';
    if (!groupId) throw new Error('Unable to reserve class spaces.');
    // Keep capacity reserved until the paid invoice is reconciled, even if a
    // webhook is delayed. Never expire a hold that might already have been paid.
    const { error: groupError } = await supabaseAdmin.from('ClassBookingGroups').update({ holdExpiresAt: 'infinity', stripeSubscriptionId: result.subscription.id, stripeCustomerId: result.customerId,
      additionJoiningAmount: result.preview.proratedAmount, additionMonthlyAmount: result.preview.newMonthlyAmount, additionCurrency: result.preview.currency,
      additionRenewalAt: new Date(result.preview.currentPeriodEnd * 1000).toISOString(),
    }).eq('id', groupId).eq('accountId', context.account.id);
    if (groupError) {
      console.error('[competition-add] Hold could not be attached to subscription', { groupId, code: groupError.code, message: groupError.message });
      throw new Error('We could not reserve your additional classes. No payment was taken. Please try again or contact the club.');
    }
    await prepareAccountChangeEmail({ id: groupId, accountId: context.account.id, livemode: result.subscription.livemode, programme: 'competition', kind: 'classes-added',
      proof: { subscriptionId: result.subscription.id, customerId: result.customerId, childId: result.draft.childId, operationId: token, groupId },
      selections: result.draft.selections, currency: result.preview.currency, joiningAmount: result.preview.proratedAmount,
      monthlyAmount: result.preview.newMonthlyAmount, renewalAt: result.preview.currentPeriodEnd });
    mutationStarted = true;
    await result.stripe.subscriptions.update(result.subscription.id, { metadata: {
      pendingBookingAmount: String(result.preview.proratedAmount), pendingBookingGroupId: groupId, pendingBookingType: 'competition', pendingBookingPrice: result.newPriceId, pendingBookingLock: token,
    } });
    const updated = await result.stripe.subscriptions.update(result.subscription.id, {
      items: [{ id: result.subscription.items.data[0].id, price: result.newPriceId }],
      expand: ['latest_invoice'],
      billing_cycle_anchor: "unchanged", add_invoice_items: result.invoiceItems,
      proration_behavior: 'always_invoice', proration_date: signed.prorationDate, payment_behavior: 'error_if_incomplete',
    }, { idempotencyKey: 'competition-add-' + groupId });
    // Save paid classes immediately where possible. Signed invoice webhooks
    // remain the retry path if database/metadata cleanup is temporarily delayed.
    try {
      if (updated.latest_invoice && typeof updated.latest_invoice !== 'string' && updated.latest_invoice.status === 'paid') {
        await finalizeCompetitionSubscriptionAddition(updated.latest_invoice, true);
      }
    } catch (error) { console.error('[competition-add] Paid addition awaiting completion', { groupId, error: error instanceof Error ? error.message : 'Unknown error' }); }
    return NextResponse.json({ url: `/account?tab=bookings&view=classes&refresh=bookings&addition=${encodeURIComponent(groupId)}` });
  } catch (error) {
    const definitiveFailure = error instanceof Stripe.errors.StripeCardError;
    if (lock && (!mutationStarted || definitiveFailure)) {
      if (groupId) {
        const { error: itemsError } = await supabaseAdmin.from('ClassBookingGroupItems').update({ status: 'cancelled' }).eq('bookingGroupId', groupId).eq('status', 'pending');
        const { error: groupError } = await supabaseAdmin.from('ClassBookingGroups').update({ status: 'failed' }).eq('id', groupId).eq('status', 'pending');
        if (itemsError || groupError) return NextResponse.json({ error: 'Your change needs a billing review. Please contact Eaglegym1@gmail.com.' }, { status: 409 });
      }
      if (definitiveFailure) {
        const { billingStripe } = await import('@/lib/server/subscriptionManagement');
        await billingStripe('competition').subscriptions.update(lock.id, { metadata: { pendingBookingAmount: '', pendingBookingGroupId: '', pendingBookingType: '', pendingBookingPrice: '', pendingBookingLock: '' } });
      }
      await releaseBillingOperation(lock.id, lock.token);
    }
    return NextResponse.json({ refreshPreview: !mutationStarted && refreshPreview, paymentState: mutationStarted && !definitiveFailure ? 'processing' : definitiveFailure ? 'declined' : 'not-started', error: definitiveFailure ? 'The payment could not be completed. Your subscription price and bookings have not changed. Update your card or contact the club.' : mutationStarted ? 'Your payment is being checked. Please refresh your bookings before trying again, or contact Eaglegym1@gmail.com.' : error instanceof Error && !('type' in error) ? error.message : 'Unable to update the subscription. Please contact Eaglegym1@gmail.com.' }, { status: 409 });
  }
}
