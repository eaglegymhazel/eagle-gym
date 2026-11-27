import 'server-only';
import { billingStripe } from './subscriptionManagement';

type Booking = { accountId: string | null; childId: string | null; stripeSubscriptionId: string | null; stripeCustomerId: string | null };
const idOf = (value: string | { id: string } | null) => typeof value === 'string' ? value : value?.id;
export class AdminBookingMoveError extends Error {
  constructor(message: string, public status: 409 | 503 = 409) { super(message); }
}

// Read-only Stripe check. The caller holds the existing billing-operation lock
// so customer cancellation requests cannot race this check and the booking move.
export async function assertAdminBookingCanMove(booking: Booking) {
  if (!booking.stripeSubscriptionId) return;
  try {
    if (!booking.accountId || !booking.childId || !booking.stripeCustomerId) throw new Error('Incomplete subscription identity');
    const stripe = billingStripe('recreational');
    const readOptions = { timeout: 10_000, maxNetworkRetries: 0 };
    const sub = await stripe.subscriptions.retrieve(booking.stripeSubscriptionId, {}, readOptions);
    if (sub.livemode !== (process.env.NODE_ENV === 'production') || idOf(sub.customer) !== booking.stripeCustomerId ||
        sub.metadata.accountId && sub.metadata.accountId !== booking.accountId ||
        sub.metadata.childId && sub.metadata.childId !== booking.childId) throw new Error('Subscription identity mismatch');
    if (sub.cancel_at || sub.cancel_at_period_end) throw new AdminBookingMoveError('This subscription has a scheduled cancellation. Resolve it in Billing or Stripe before moving this booking.');
    if (['canceled', 'incomplete_expired'].includes(sub.status)) throw new AdminBookingMoveError('This subscription has ended. Review its booking and billing records before moving this student.');
    const scheduleId = idOf(sub.schedule) ?? sub.metadata.classCancellationScheduleId;
    if (!scheduleId) return;
    const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId, {}, readOptions);
    if (schedule.livemode !== sub.livemode || idOf(schedule.customer) !== booking.stripeCustomerId ||
        (idOf(schedule.subscription) ?? idOf(schedule.released_subscription)) !== sub.id) throw new Error('Schedule identity mismatch');
    if (schedule.metadata?.kind !== 'class-cancellation' || schedule.metadata.state === 'applied') return;
    const releasedBeforeEnd = schedule.status === 'released' && !!schedule.released_at && schedule.released_at < Number(schedule.metadata.effectiveAt);
    if (releasedBeforeEnd || schedule.status === 'canceled') return;
    throw new AdminBookingMoveError('A class cancellation is scheduled on this subscription. Resolve it in Billing or Stripe before moving a booking.');
  } catch (error) {
    if (error instanceof AdminBookingMoveError) throw error;
    throw new AdminBookingMoveError('We could not check this subscription for scheduled cancellations. No booking was moved. Please try again.', 503);
  }
}
