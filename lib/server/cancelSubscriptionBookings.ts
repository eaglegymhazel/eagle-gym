import 'server-only';
import type Stripe from 'stripe';
import { revalidateTag } from 'next/cache';
import { supabaseAdmin } from '@/lib/admin';
import { ENROLLED_BOOKING_STATUSES } from '@/lib/enrolledBookingStatus';

// Shared by signed webhooks and the recovery job. A scheduled cancellation,
// unpaid invoice or local date alone must never remove a student.
export async function cancelSubscriptionBookings(subscription: Stripe.Subscription) {
  if (subscription.status !== 'canceled') throw new Error('Subscription has not ended');
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
  if (!subscription.id || !customerId) throw new Error('Subscription identity missing');
  const endedAt = subscription.ended_at;
  const timestamp = new Date().toISOString();
  const { data, error } = await supabaseAdmin.from('Bookings').update({
    status: 'cancelled', autoRenew: false,
    cancelledAt: endedAt ? new Date(endedAt * 1000).toISOString() : timestamp,
    updatedAt: timestamp, cancelReason: 'stripe subscription cancelled',
  }).eq('stripeSubscriptionId', subscription.id).eq('stripeCustomerId', customerId)
    .in('status', [...ENROLLED_BOOKING_STATUSES]).select('id');
  if (error) throw new Error(error.message);
  revalidateTag('class-schedules', { expire: 0 });
  return data?.length ?? 0;
}
