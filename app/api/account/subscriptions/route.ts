import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { customerClassLabel } from '@/lib/classDisplay';
import { subscriptionPaymentCard } from '@/lib/server/subscriptionPaymentCard';
import { pendingClassCancellation } from '@/lib/server/classCancellation';
import { updateSubscriptionCard } from '@/lib/server/subscriptionCardUpdate';
import { prepareAccountChangeEmail } from '@/lib/server/accountChangeEmails';
import { getBootstrapAccount } from '@/lib/server/bootstrapAccount';
import { supabaseAdmin } from '@/lib/admin';
import { ownedSubscription, cancellationPreview, claimBillingOperation, releaseBillingOperation, signBillingPreview, readBillingPreview, billingContact } from '@/lib/server/subscriptionManagement';

export const runtime = 'nodejs';
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: Request) {
  try {
    const context = await getBootstrapAccount();
    if (context.status !== 'existing') return json({ error: 'Please sign in to your account.' }, 401);
    const { data, error } = await supabaseAdmin.from('Bookings')
      .select('id,classId,childId,bookingType,stripeSubscriptionId,bookedDurationMinutes,Children(firstName,lastName),Classes(className,weekday,startTime,endTime,durationMinutes)')
      .eq('accountId', context.account.id).eq('status', 'active').not('stripeSubscriptionId', 'is', null);
    if (error) throw error;
    type Group = { bookingId: string; programme: string; classes: string[]; classBookings: { bookingId: string; classId: string; label: string }[]; students: string[]; children: { id: string; name: string }[]; hours: number };
    const groups = new Map<string, Group>();
    for (const row of data ?? []) {
      const key = row.bookingType + ':' + row.stripeSubscriptionId;
      const group: Group = groups.get(key) ?? { bookingId: row.id, programme: row.bookingType, classes: [], classBookings: [], students: [], children: [], hours: 0 };
      const child = Array.isArray(row.Children) ? row.Children[0] : row.Children;
      const cls = Array.isArray(row.Classes) ? row.Classes[0] : row.Classes;
      group.students.push(`${child?.firstName ?? ''} ${child?.lastName ?? ''}`.trim());
      if (row.childId && !group.children.some(item => item.id === row.childId)) group.children.push({ id: row.childId, name: group.students[group.students.length - 1] });
      group.classes.push(customerClassLabel({ weekday: cls?.weekday ?? null, startTime: cls?.startTime ?? null, endTime: cls?.endTime ?? null, className: cls?.className ?? null, bookedDurationMinutes: row.bookedDurationMinutes }));
      group.classBookings.push({ bookingId: row.id, classId: row.classId, label: group.classes[group.classes.length - 1] });
      group.hours += Number(row.bookedDurationMinutes ?? cls?.durationMinutes ?? 0) / 60;
      groups.set(key, group);
    }
    const bookingStatusOnly = new URL(request.url).searchParams.get('view') === 'booking-status';
    const subscriptions = await Promise.all([...groups.values()].map(async group => {
      try {
        const { stripe, subscription } = await ownedSubscription(context.account.id, group.bookingId);
        const classChange = await pendingClassCancellation(stripe, subscription);
        if (bookingStatusOnly) {
          const end = subscription.cancel_at ?? (subscription.cancel_at_period_end ? subscription.items.data[0]?.current_period_end : null);
          let payments = null;
          let nextPayment = null;
          if (end) {
            try { payments = (await cancellationPreview(stripe, subscription)).payments; }
            catch { /* Keep confirmed end dates visible even when payment forecasting is unavailable. */ }
          }
          if (!end && subscription.status === 'active' && !subscription.pause_collection && subscription.collection_method === 'charge_automatically') {
            try {
              const dueAt = Math.min(...subscription.items.data.map(item => item.current_period_end));
              if (Number.isFinite(dueAt) && dueAt > Date.now() / 1000) {
                const invoice = await stripe.invoices.createPreview({ subscription: subscription.id });
                if (invoice.currency === subscription.currency) nextPayment = { date: dueAt, amount: invoice.amount_due };
              }
            } catch { /* Do not guess an amount when Stripe cannot confirm the upcoming invoice. */ }
          }
          return { subscriptionId: subscription.id, subscriptionStatus: subscription.status, cancellationScheduled: !!end, subscriptionEndsAt: end ?? null, currency: subscription.currency, payments, nextPayment, classCancellation: classChange?.details ?? null };
        }
        let cancellation = null;
        let cancellationError = null;
        try { if (!classChange) cancellation = await cancellationPreview(stripe, subscription); }
        catch (error) { cancellationError = error instanceof Error ? error.message : billingContact; }
        const previewToken = cancellation ? signBillingPreview({ ...cancellation, bookingId: group.bookingId, accountId: context.account.id, expires: Date.now() + 5 * 60000 }) : null;
        const paymentCard = await subscriptionPaymentCard(stripe, subscription);
        const item = subscription.items.data[0];
        const latest = typeof subscription.latest_invoice === 'object' ? subscription.latest_invoice : null;
        return { ...group, students: [...new Set(group.students)], cancellation, cancellationError, previewToken,
          currency: subscription.currency, subscriptionStatus: subscription.status, paymentCard, classCancellation: classChange?.details ?? null,
          monthlyAmount: subscription.items.data.length === 1 && item.price.recurring?.interval === 'month' && item.price.recurring.interval_count === 1 && item.price.unit_amount != null ? item.price.unit_amount * (item.quantity ?? 1) : null,
          lastPayment: latest?.status === 'paid' ? { amount: latest.amount_paid, date: latest.status_transitions.paid_at } : null,
          nextRenewal: subscription.status === 'active' && (!subscription.cancel_at || subscription.cancel_at > item.current_period_end) ? item.current_period_end : null,
          pendingChange: !!subscription.metadata.pendingBookingGroupId,
          canWithdraw: subscription.metadata.customerCancellation === 'true' && !!subscription.cancel_at };
      } catch { return { ...group, error: 'Billing details are unavailable. ' + billingContact }; }
    }));
    if (bookingStatusOnly) return json({ subscriptions });
    let cardState: string | null = null;
    const params = new URL(request.url).searchParams;
    const sessionId = params.get('session');
    const bookingId = params.get('booking');
    if (sessionId && bookingId) {
      try {
        const { stripe, subscription, customerId } = await ownedSubscription(context.account.id, bookingId);
        const session = await stripe.checkout.sessions.retrieve(sessionId);
        if (session.metadata?.accountId !== context.account.id || session.metadata?.subscriptionId !== subscription.id || session.customer !== customerId || session.mode !== 'setup') throw new Error('Invalid card update');
        cardState = subscription.metadata.cardUpdateSession === session.id ? 'saved' : session.status === 'complete' ? 'processing' : 'incomplete';
      } catch { cardState = 'unverified'; }
    }
    return json({ subscriptions, cardState });
  } catch { return json({ error: 'Unable to load your subscriptions. Please try again.' }, 500); }
}

export async function POST(request: Request) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) return json({ error: 'Invalid request origin.' }, 403);
  let lock: { subscriptionId: string; token: string } | null = null;
  try {
    const context = await getBootstrapAccount();
    if (context.status !== 'existing') return json({ error: 'Please sign in to your account.' }, 401);
    const body = await request.json();
    if (typeof body.bookingId !== 'string' || !['cancel', 'withdraw', 'card', 'confirm-card'].includes(body.action)) return json({ error: 'Invalid request.' }, 400);
    let owned = await ownedSubscription(context.account.id, body.bookingId);
    const { stripe, programme, customerId } = owned;
    if (body.action === 'confirm-card') {
      if (typeof body.sessionId !== 'string' || !body.sessionId.startsWith('cs_') || body.sessionId.length > 256) return json({ error: 'Invalid card update.' }, 400);
      const session = await stripe.checkout.sessions.retrieve(body.sessionId);
      const sessionCustomer = typeof session.customer === 'string' ? session.customer : session.customer?.id;
      if (session.metadata?.accountId !== context.account.id || session.metadata?.subscriptionId !== owned.subscription.id || session.metadata?.programme !== programme || sessionCustomer !== customerId || session.mode !== 'setup' || session.livemode !== owned.subscription.livemode) return json({ error: 'We could not verify this card update.' }, 403);
      if (session.status !== 'complete') return json({ cardState: 'processing' });
      return json({ cardState: await updateSubscriptionCard(session) });
    }
    if (body.action === 'card') {
      if (!['active', 'past_due', 'trialing', 'unpaid'].includes(owned.subscription.status)) throw new Error('This subscription is no longer available for a card update. ' + billingContact);
      const origin = process.env.APP_URL?.trim();
      if (!origin) throw new Error('The account return address is not configured. ' + billingContact);
      const session = await stripe.checkout.sessions.create({ mode: 'setup', customer: customerId, currency: 'gbp', payment_method_types: ['card'],
        metadata: { bookingType: 'subscription-card-update', accountId: context.account.id, subscriptionId: owned.subscription.id, programme, operationToken: randomUUID(), emailConfirmation: 'true' },
        success_url: `${origin}/account?tab=bookings&view=billing&card=returned&booking=${encodeURIComponent(body.bookingId)}&session={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/account?tab=bookings&view=billing&card=cancelled` });
      return json({ url: session.url });
    }
    const token = await claimBillingOperation(context.account.id, owned.subscription.id);
    lock = { subscriptionId: owned.subscription.id, token };
    owned = await ownedSubscription(context.account.id, body.bookingId);
    const sub = owned.subscription;
    if (sub.metadata.pendingBookingGroupId || sub.pending_update) throw new Error('Please wait until your class change is complete. ' + billingContact);
    if (body.action === 'withdraw') {
      if (sub.metadata.customerCancellation !== 'true' || !sub.cancel_at || sub.cancel_at <= Date.now() / 1000 || sub.status !== 'active') throw new Error('This cancellation can no longer be withdrawn online. ' + billingContact);
      // Stripe rejects requests containing both cancellation settings, even when clearing them.
      const removeCancellation: Stripe.SubscriptionUpdateParams = sub.cancel_at ? { cancel_at: '' } : { cancel_at_period_end: false };
      const item = sub.items.data[0];
      await prepareAccountChangeEmail({ id: token, accountId: context.account.id, livemode: sub.livemode, programme, kind: 'subscription-reactivated',
        proof: { subscriptionId: sub.id, customerId, childId: owned.booking.childId, operationId: token }, currency: sub.currency,
        monthlyAmount: item.price.unit_amount == null ? undefined : item.price.unit_amount * (item.quantity ?? 1), renewalAt: item.current_period_end });
      await stripe.subscriptions.update(sub.id, { ...removeCancellation, proration_behavior: 'none',
        metadata: { customerCancellation: '', cancellationRequestedAt: '', cancellationPolicyVersion: '', emailOperation: token, accountId: context.account.id } }, { idempotencyKey: `withdraw-${token}` });
    } else {
      const preview = readBillingPreview(body.previewToken);
      const fresh = await cancellationPreview(stripe, sub);
      if (preview.accountId !== context.account.id || preview.bookingId !== body.bookingId || preview.effectiveAt !== fresh.effectiveAt || preview.policyVersion !== fresh.policyVersion || JSON.stringify(preview.payments) !== JSON.stringify(fresh.payments) || preview.currency !== fresh.currency) throw new Error('Your billing preview has changed. Refresh it before confirming.');
      if (!fresh.scheduled) {
        await prepareAccountChangeEmail({ id: token, accountId: context.account.id, livemode: sub.livemode, programme, kind: 'subscription-cancelled',
          proof: { subscriptionId: sub.id, customerId, childId: owned.booking.childId, operationId: token, effectiveAt: fresh.effectiveAt }, currency: fresh.currency,
          effectiveAt: fresh.effectiveAt, payments: fresh.payments });
        await stripe.subscriptions.update(sub.id, { cancel_at: fresh.effectiveAt, proration_behavior: 'none',
          metadata: { customerCancellation: 'true', cancellationPolicyVersion: fresh.policyVersion, cancellationRequestedAt: String(Math.floor(Date.now() / 1000)), emailOperation: token, accountId: context.account.id } }, { idempotencyKey: `cancel-${token}` });
      }
    }
    await releaseBillingOperation(lock.subscriptionId, lock.token);
    lock = null;
    return json({ ok: true });
  } catch (error) {
    // Keep the lock on uncertain outcomes, but a rejected request made no billing change.
    const rejected = error instanceof Stripe.errors.StripeInvalidRequestError;
    if (lock && (rejected || !(error instanceof Error && 'type' in error))) await releaseBillingOperation(lock.subscriptionId, lock.token).catch(() => {});
    return json({ error: rejected ? 'The billing change could not be completed. Refresh your billing details and try again. ' + billingContact : error instanceof Error && !('type' in error) ? error.message : 'The billing change is being checked. ' + billingContact }, 409);
  }
}
