import 'server-only';
import type Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/admin';
import { ENROLLED_BOOKING_STATUSES } from '@/lib/enrolledBookingStatus';
import { cancelSubscriptionBookings } from './cancelSubscriptionBookings';
import { reconcileClassCancellation } from './classCancellation';

type Programme = 'competition' | 'recreational';
type Booking = { id: string; accountId: string; stripeSubscriptionId: string; stripeCustomerId: string | null };
const idOf = (value: string | { id: string } | null) => typeof value === 'string' ? value : value?.id;

// Keyset pagination remains stable when this job cancels rows while scanning.
// The job never changes a Stripe price, charges a card, or creates a cancellation.
export async function reconcileCancellationBookings(options: {
  stripe: Stripe; programme: Programme; livemode: boolean; accountId?: string; deadline?: number;
}) {
  const { stripe, programme, livemode, accountId } = options;
  const result = { checked: 0, cancelledBookings: 0, classChangesChecked: 0, failures: [] as { subscriptionId: string; reason: string }[], complete: true };
  const seen = new Set<string>();
  const identities = new Map<string, { customerId: string | undefined; accountId: string }>();
  let cursor = '';
  for (;;) {
    if (options.deadline && Date.now() >= options.deadline) { result.complete = false; break; }
    let query = supabaseAdmin.from('Bookings').select('id,accountId,stripeSubscriptionId,stripeCustomerId')
      .eq('bookingType', programme).in('status', [...ENROLLED_BOOKING_STATUSES])
      .not('stripeSubscriptionId', 'is', null).order('id').limit(200);
    if (cursor) query = query.gt('id', cursor);
    if (accountId) query = query.eq('accountId', accountId);
    const { data, error } = await query;
    if (error) throw new Error('Unable to scan enrolled bookings: ' + error.message);
    const rows = (data ?? []) as Booking[];
    if (!rows.length) break;
    cursor = rows[rows.length - 1].id;
    for (const row of rows) {
      if (seen.has(row.stripeSubscriptionId)) {
        const identity = identities.get(row.stripeSubscriptionId);
        if (identity && (identity.customerId !== row.stripeCustomerId || identity.accountId !== row.accountId)) {
          result.failures.push({ subscriptionId: row.stripeSubscriptionId, reason: 'Enrolled bookings have conflicting ownership; manual review required' });
        }
        continue;
      }
      if (options.deadline && Date.now() >= options.deadline) { result.complete = false; break; }
      seen.add(row.stripeSubscriptionId);
      result.checked++;
      try {
        const sub = await stripe.subscriptions.retrieve(row.stripeSubscriptionId);
        if (sub.livemode !== livemode || sub.id !== row.stripeSubscriptionId || idOf(sub.customer) !== row.stripeCustomerId ||
          sub.metadata.accountId && sub.metadata.accountId !== row.accountId) throw new Error('Subscription ownership or mode mismatch');
        identities.set(sub.id, { customerId: idOf(sub.customer), accountId: row.accountId });
        if (sub.status === 'canceled') {
          result.cancelledBookings += await cancelSubscriptionBookings(sub);
          continue;
        }
        const scheduleId = idOf(sub.schedule) ?? sub.metadata.classCancellationScheduleId;
        if (scheduleId) {
          const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
          if (schedule.livemode !== livemode || idOf(schedule.customer) !== idOf(sub.customer) ||
            (idOf(schedule.subscription) ?? idOf(schedule.released_subscription)) !== sub.id) throw new Error('Schedule ownership or mode mismatch');
          if (schedule.metadata?.kind === 'class-cancellation') {
            await reconcileClassCancellation(stripe, schedule);
            result.classChangesChecked++;
          }
        }
      } catch (error) {
        // Missing Stripe resources/keys and network failures are NOT proof that
        // a subscription ended. Retain bookings and report an actionable failure.
        result.failures.push({ subscriptionId: row.stripeSubscriptionId, reason: error instanceof Error ? error.message : 'Unknown reconciliation failure' });
      }
    }
    if (!result.complete) break;
  }
  return result;
}
