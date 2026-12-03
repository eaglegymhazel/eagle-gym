import { NextResponse } from 'next/server';
import { CANCELLATION_POLICY_VERSION } from '@/lib/membershipPolicy';
import Stripe from 'stripe';
import { z } from 'zod';
import { getBootstrapAccount } from '@/lib/server/bootstrapAccount';
import { classCancellationPreview, pendingClassCancellation } from '@/lib/server/classCancellation';
import { prepareAccountChangeEmail } from '@/lib/server/accountChangeEmails';
import { ownedSubscription, signBillingPreview, readBillingPreview, claimBillingOperation, releaseBillingOperation, billingContact } from '@/lib/server/subscriptionManagement';

export const runtime = 'nodejs';
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const payload = z.object({ bookingId: z.string().uuid(), action: z.enum(['preview', 'cancel', 'undo']), previewToken: z.string().max(12000).optional() }).strict();

export async function POST(request: Request) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) return json({ error: 'Invalid request origin.' }, 403);
  let lock: { id: string; token: string } | null = null;
  let mutationStarted = false;
  let createdSchedule: string | null = null;
  let client: Stripe | null = null;
  try {
    const context = await getBootstrapAccount();
    if (context.status !== 'existing') return json({ error: 'Please sign in.' }, 401);
    const body = payload.parse(await request.json());
    if (body.action === 'undo') {
      let owned = await ownedSubscription(context.account.id, body.bookingId);
      const token = await claimBillingOperation(context.account.id, owned.subscription.id);
      lock = { id: owned.subscription.id, token };
      owned = await ownedSubscription(context.account.id, body.bookingId);
      client = owned.stripe;
      const pending = await pendingClassCancellation(client, owned.subscription);
      if (!pending || pending.details.bookingId !== body.bookingId || pending.schedule.metadata?.accountId !== context.account.id || pending.schedule.metadata?.childId !== owned.booking.childId || pending.details.effectiveAt <= Date.now() / 1000) throw new Error('This class cancellation can no longer be undone online. Refresh Billing to check its status.');
      await prepareAccountChangeEmail({ id: token, accountId: context.account.id, livemode: owned.subscription.livemode, programme: owned.programme, kind: 'class-restored',
        proof: { subscriptionId: owned.subscription.id, customerId: owned.customerId, childId: owned.booking.childId, operationId: token, scheduleId: pending.schedule.id, effectiveAt: pending.details.effectiveAt },
        currency: pending.details.currency, monthlyAmount: pending.details.currentMonthlyAmount, renewalAt: owned.subscription.items.data[0].current_period_end });
      mutationStarted = true;
      await client.subscriptionSchedules.release(pending.schedule.id, {}, { idempotencyKey: 'undo-class-drop-' + token });
      await releaseBillingOperation(lock.id, lock.token); lock = null;
      return json({ ok: true });
    }
    const signed = body.action === 'cancel' ? readBillingPreview(body.previewToken) : null;
    if (signed && (signed.accountId !== context.account.id || signed.bookingId !== body.bookingId || typeof signed.requestedAt !== 'number')) throw new Error('Refresh your class cancellation preview.');
    let result = await classCancellationPreview(context.account.id, body.bookingId, signed?.requestedAt as number | undefined);
    if (body.action === 'preview') return json({ preview: { ...result.details, classLabel: result.classLabel, remainingClasses: result.remainingClasses, programme: result.programme,
      previewToken: signBillingPreview({ accountId: context.account.id, bookingId: body.bookingId, requestedAt: result.details.requestedAt, fingerprint: result.fingerprint, expires: Date.now() + 5 * 60000 }) } });
    const token = await claimBillingOperation(context.account.id, result.subscription.id);
    lock = { id: result.subscription.id, token };
    result = await classCancellationPreview(context.account.id, body.bookingId, signed!.requestedAt as number);
    if (result.fingerprint !== signed!.fingerprint) throw new Error('Your class or billing details have changed. Refresh the preview before confirming.');
    client = result.stripe;
    await prepareAccountChangeEmail({ id: token, accountId: context.account.id, livemode: result.subscription.livemode, programme: result.programme, kind: 'class-cancelled',
      proof: { subscriptionId: result.subscription.id, customerId: result.customerId, childId: result.booking.childId, operationId: token, effectiveAt: result.details.effectiveAt },
      classes: [result.classLabel], currency: result.details.currency, effectiveAt: result.details.effectiveAt, payments: result.details.payments, monthlyAmount: result.details.newMonthlyAmount });
    mutationStarted = true;
    const schedule = await client.subscriptionSchedules.create({ from_subscription: result.subscription.id }, { idempotencyKey: 'create-class-drop-' + token });
    createdSchedule = schedule.id;
    if (!schedule.current_phase) throw new Error('The scheduled change needs a billing review. ' + billingContact);
    const d = result.details;
    const saved = await client.subscriptionSchedules.update(schedule.id, {
      end_behavior: 'release', proration_behavior: 'none',
      metadata: { kind: 'class-cancellation', state: 'pending', cancellationPolicyVersion: CANCELLATION_POLICY_VERSION, emailOperation: token, accountId: context.account.id, childId: result.booking.childId, bookingId: body.bookingId, classId: d.classId,
        programme: result.programme, requestedAt: String(d.requestedAt), effectiveAt: String(d.effectiveAt), newPriceId: result.newPriceId, newQuantity: String(result.newQuantity),
        currentMonthlyAmount: String(d.currentMonthlyAmount), newMonthlyAmount: String(d.newMonthlyAmount), remainingHours: String(d.remainingHours), currency: d.currency, payments: JSON.stringify(d.payments) },
      phases: [
        { start_date: schedule.current_phase.start_date, end_date: d.effectiveAt, items: [{ price: result.subscription.items.data[0].price.id, quantity: result.subscription.items.data[0].quantity ?? 1 }], proration_behavior: 'none', billing_cycle_anchor: 'automatic', metadata: { classCancellationScheduleId: schedule.id } },
        { start_date: d.effectiveAt, duration: { interval: 'month', interval_count: 1 }, items: [{ price: result.newPriceId, quantity: result.newQuantity }], proration_behavior: 'none', billing_cycle_anchor: 'automatic', metadata: { classCancellationScheduleId: schedule.id } },
      ],
    }, { idempotencyKey: 'configure-class-drop-' + token });
    if (saved.phases[1]?.start_date !== d.effectiveAt) throw new Error('The scheduled class change needs a billing review. ' + billingContact);
    await releaseBillingOperation(lock.id, lock.token); lock = null;
    return json({ ok: true });
  } catch (error) {
    const rejected = error instanceof Stripe.errors.StripeInvalidRequestError;
    // Compensate a definitely rejected configuration only when the schedule has
    // no class change attached. Ambiguous outcomes retain the operation lock.
    if (lock && rejected && createdSchedule && client) {
      try {
        const schedule = await client.subscriptionSchedules.retrieve(createdSchedule);
        if (!schedule.metadata?.kind && schedule.status === 'active') {
          await client.subscriptionSchedules.release(schedule.id, {}, { idempotencyKey: 'rollback-class-drop-' + lock.token });
          mutationStarted = false;
        }
      } catch { /* Preserve the lock until the outcome can be reconciled. */ }
    } else if (rejected && !createdSchedule) mutationStarted = false;
    if (lock && !mutationStarted) await releaseBillingOperation(lock.id, lock.token).catch(() => {});
    return json({ error: mutationStarted ? 'Your class change is being checked. Refresh Billing before trying again. ' + billingContact : error instanceof Error && !('type' in error) && !(error instanceof z.ZodError) ? error.message : 'Unable to update this class booking. Refresh Billing and try again. ' + billingContact }, 409);
  }
}
