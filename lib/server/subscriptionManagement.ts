import 'server-only';
import Stripe from 'stripe';
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { supabaseAdmin } from '@/lib/admin';
import { CANCELLATION_POLICY_VERSION } from '@/lib/membershipPolicy';

export type Programme = 'competition' | 'recreational';
export const billingContact = 'Please contact a coach or admin, or email Eaglegym1@gmail.com.';

export function billingStripe(programme: Programme) {
  const mode = process.env.NODE_ENV === 'production' ? 'LIVE' : 'TEST';
  const key = process.env[`${mode}_${programme === 'competition' ? 'COMP' : 'REC'}_STRIPE_SECRET_KEY`]?.trim();
  if (!key || (mode === 'TEST' && !key.startsWith('sk_test_')) || (mode === 'LIVE' && !key.startsWith('sk_live_'))) {
    throw new Error('Subscription management is unavailable. ' + billingContact);
  }
  return new Stripe(key, { apiVersion: '2026-01-28.clover' });
}

export function signBillingPreview(value: object) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Billing previews are unavailable.');
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return payload + '.' + createHmac('sha256', key).update(payload).digest('base64url');
}

export function readBillingPreview(token: unknown): Record<string, unknown> {
  try {
    if (typeof token !== 'string' || token.length > 12000) throw new Error();
    const [payload, signature, extra] = token.split('.');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!payload || !signature || extra || !key) throw new Error();
    const expected = createHmac('sha256', key).update(payload).digest('base64url');
    if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw new Error();
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data || typeof data.expires !== 'number' || data.expires < Date.now()) throw new Error();
    return data;
  } catch { throw new Error('This preview is invalid or has expired. Refresh your billing details before confirming.'); }
}

// A durable lock is deliberately not timed out: ambiguous network outcomes require
// reconciliation, rather than a second attempt that could charge twice.
export async function claimBillingOperation(accountId: string, subscriptionId: string, token: string = randomUUID()) {
  const { data, error } = await supabaseAdmin.rpc('claim_billing_operation', {
    p_account_id: accountId, p_subscription_id: subscriptionId, p_token: token,
  });
  if (error || data !== true) throw new Error('A billing change is already being checked, or billing management is unavailable. ' + billingContact);
  return token;
}

export async function releaseBillingOperation(subscriptionId: string, token: string) {
  const { error } = await supabaseAdmin.from('BillingOperationLocks').update({ active: false })
    .eq('subscription_id', subscriptionId).eq('token', token);
  if (error) throw new Error('Your change is being checked. ' + billingContact);
}

export async function ownedSubscription(accountId: string, bookingId: string) {
  const { data: booking, error } = await supabaseAdmin.from('Bookings')
    .select('id,childId,bookingType,stripeSubscriptionId,stripeCustomerId')
    .eq('id', bookingId).eq('accountId', accountId).eq('status', 'active').maybeSingle();
  if (error || !booking || !booking.stripeSubscriptionId || !booking.stripeCustomerId ||
      !['competition', 'recreational'].includes(booking.bookingType)) throw new Error('Subscription not found. ' + billingContact);
  const programme = booking.bookingType as Programme;
  const stripe = billingStripe(programme);
  const subscription = await stripe.subscriptions.retrieve(booking.stripeSubscriptionId, { expand: ['latest_invoice'] });
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
  if (customerId !== booking.stripeCustomerId || subscription.livemode !== (process.env.NODE_ENV === 'production')) {
    throw new Error('We could not verify this subscription. ' + billingContact);
  }
  // Do not allow cancellation of a subscription shared with a different account.
  const { data: linked, error: linkedError } = await supabaseAdmin.from('Bookings')
    .select('accountId,childId,bookingType,stripeCustomerId').eq('stripeSubscriptionId', subscription.id).eq('status', 'active');
  if (linkedError || !linked?.length || linked.some(row => row.accountId !== accountId || row.bookingType !== programme || row.stripeCustomerId !== customerId)) {
    throw new Error('We could not verify all classes on this subscription. ' + billingContact);
  }
  return { stripe, subscription, booking, programme, customerId };
}

function nextMonthlyBoundary(anchor: number, offset: number) {
  const date = new Date(anchor * 1000);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return Math.floor(date.getTime() / 1000);
}

export async function cancellationPreview(stripe: Stripe, sub: Stripe.Subscription, now = Math.floor(Date.now() / 1000)) {
  const item = sub.items.data[0];
  const invoice = typeof sub.latest_invoice === 'object' ? sub.latest_invoice : null;
  const price = item?.price;
  // Restrict precise previews to ordinary, fully paid, fixed monthly billing.
  if (sub.status !== 'active' || sub.items.data.length !== 1 || sub.pending_update || sub.schedule ||
      sub.pause_collection || sub.collection_method !== 'charge_automatically' || !invoice || invoice.status !== 'paid' ||
      price?.recurring?.interval !== 'month' || price.recurring.interval_count !== 1 || price.recurring.usage_type !== 'licensed' ||
      price.billing_scheme !== 'per_unit' || price.unit_amount == null || sub.discounts.length || sub.automatic_tax.enabled ||
      sub.default_tax_rates?.length || item.tax_rates?.length || item.discounts?.length || sub.pending_invoice_item_interval || sub.billing_thresholds || item.billing_thresholds || sub.trial_end && sub.trial_end > now || item.current_period_end <= now) {
    throw new Error('We cannot confirm the final payments for this subscription automatically. ' + billingContact);
  }
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const [customer, open, pendingItems, drafts] = await Promise.all([
    stripe.customers.retrieve(customerId),
    stripe.invoices.list({ subscription: sub.id, status: 'open', limit: 1 }),
    stripe.invoiceItems.list({ customer: customerId, pending: true, limit: 1 }),
    stripe.invoices.list({ subscription: sub.id, status: 'draft', limit: 1 }),
  ]);
  if (customer.deleted || customer.balance !== 0) throw new Error('Your account needs a billing review before cancellation. ' + billingContact);
  if (open.data.length) throw new Error('Please resolve the outstanding invoice before requesting cancellation. ' + billingContact);
  if (pendingItems.data.length || drafts.data.length) throw new Error('Pending invoice adjustments need a billing review. ' + billingContact);
  const scheduled = sub.cancel_at || (sub.cancel_at_period_end ? item.current_period_end : null);
  if (scheduled && sub.metadata.customerCancellation !== 'true') throw new Error('The club is already managing this cancellation. ' + billingContact);
  let effective = item.current_period_end;
  // Use the original billing anchor to avoid drifting Jan 31 -> Feb 28 -> Mar 28.
  const anchorDate = new Date(sub.billing_cycle_anchor * 1000);
  const currentDate = new Date(item.current_period_end * 1000);
  const offset = (currentDate.getUTCFullYear() - anchorDate.getUTCFullYear()) * 12 + currentDate.getUTCMonth() - anchorDate.getUTCMonth();
  if (scheduled) {
    // Preserve agreed dates, including cancellations made under the previous policy.
    effective = scheduled;
  } else {
    const calendarDay = (timestamp: number) => {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(timestamp * 1000));
      const part = (type: string) => Number(parts.find(value => value.type === type)?.value);
      return Date.UTC(part('year'), part('month') - 1, part('day')) / 86400000;
    };
    if (!Number.isFinite(item.current_period_start) || item.current_period_start > now) throw new Error('The billing dates need to be reviewed. ' + billingContact);
    const daysSincePayment = calendarDay(now) - calendarDay(item.current_period_start);
    if (daysSincePayment > 1) {
      effective = nextMonthlyBoundary(sub.billing_cycle_anchor, offset + 1);
      if (effective <= item.current_period_end) throw new Error('The billing dates need to be reviewed. ' + billingContact);
    }
  }
  const payments: { date: number; amount: number }[] = [];
  let boundary = item.current_period_end;
  let count = 0;
  while (boundary < effective && count++ < 36) {
    payments.push({ date: boundary, amount: price.unit_amount * (item.quantity ?? 1) });
    const boundaryDate = new Date(boundary * 1000);
    let n = (boundaryDate.getUTCFullYear() - anchorDate.getUTCFullYear()) * 12 + boundaryDate.getUTCMonth() - anchorDate.getUTCMonth();
    while (nextMonthlyBoundary(sub.billing_cycle_anchor, n) <= boundary && n < 2400) n++;
    boundary = nextMonthlyBoundary(sub.billing_cycle_anchor, n);
  }
  if (boundary !== effective) throw new Error('The scheduled end does not match a full monthly billing period. ' + billingContact);
  if (payments.length) {
    const next = await stripe.invoices.createPreview({ subscription: sub.id });
    if (next.amount_due !== payments[0].amount || next.currency !== price.currency || next.lines.has_more ||
        next.lines.data.some(line => line.parent?.type === 'invoice_item_details')) {
      throw new Error('Your final invoice needs a billing review. ' + billingContact);
    }
  }
  return { requestedAt: sub.metadata.cancellationRequestedAt ? Number(sub.metadata.cancellationRequestedAt) : now,
    effectiveAt: effective, lastAccessAt: effective - 1, payments, currency: price.currency,
    scheduled: !!scheduled, subscriptionStatus: sub.status, policyVersion: CANCELLATION_POLICY_VERSION };
}
