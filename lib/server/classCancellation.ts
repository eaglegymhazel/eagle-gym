import { ENROLLED_BOOKING_STATUSES } from '@/lib/enrolledBookingStatus';
import { CANCELLATION_POLICY_VERSION } from '@/lib/membershipPolicy';
import 'server-only';
import Stripe from 'stripe';
import { revalidateTag } from 'next/cache';
import { supabaseAdmin } from '@/lib/admin';
import { customerClassLabel } from '@/lib/classDisplay';
import { getCompetitionPricing } from './classes';
import { getCompetitionStripePriceId } from './competitionStripePricing';
import { ownedSubscription, cancellationPreview, billingContact } from './subscriptionManagement';
import type { ClassCancellationDetails } from '@/lib/classCancellationTypes';

const kind = 'class-cancellation';
const idOf = (value: string | { id: string } | null) => typeof value === 'string' ? value : value?.id;

export async function classCancellationPreview(accountId: string, bookingId: string, now = Math.floor(Date.now() / 1000)) {
  const owned = await ownedSubscription(accountId, bookingId);
  const { stripe, subscription: sub, booking, programme } = owned;
  if (sub.cancel_at || sub.cancel_at_period_end || sub.schedule || sub.metadata.pendingBookingGroupId) throw new Error('A subscription change is already scheduled. Manage that change in Billing before cancelling another class.');
  const cancellation = await cancellationPreview(stripe, sub, now);
  const { data: rows, error } = await supabaseAdmin.from('Bookings')
    .select('id,accountId,childId,classId,bookingType,bookedDurationMinutes,Classes(className,weekday,startTime,endTime,durationMinutes)')
    .eq('stripeSubscriptionId', sub.id).eq('status', 'active').order('id');
  if (error || !booking.childId || !rows?.length || rows.some(row => row.accountId !== accountId || row.childId !== booking.childId || row.bookingType !== programme)) throw new Error('These bookings need a billing review. ' + billingContact);
  if (rows.length < 2) throw new Error('This is the last class on this subscription. Use Cancel subscription instead.');
  const selected = rows.find(row => row.id === bookingId);
  if (!selected) throw new Error('Class booking not found.');
  const remaining = rows.filter(row => row.id !== bookingId);
  const cls = (row: typeof selected) => Array.isArray(row.Classes) ? row.Classes[0] : row.Classes;
  const minutes = (row: typeof selected) => Number(row.bookedDurationMinutes ?? cls(row)?.durationMinutes);
  if (rows.some(row => !Number.isInteger(minutes(row)) || minutes(row) <= 0)) throw new Error('Booked hours need a billing review. ' + billingContact);
  const item = sub.items.data[0];
  let newPriceId = item.price.id;
  let quantity = remaining.length;
  const currentHours = rows.reduce((sum, row) => sum + minutes(row), 0) / 60;
  const remainingHours = remaining.reduce((sum, row) => sum + minutes(row), 0) / 60;
  if (programme === 'competition') {
    if ((item.quantity ?? 1) !== 1) throw new Error('Competition pricing needs a billing review. ' + billingContact);
    const pricing = await getCompetitionPricing();
    const current = pricing.filter(row => Number(row.hoursPerWeek) === currentHours);
    const target = pricing.filter(row => Number(row.hoursPerWeek) === remainingHours);
    if (current.length !== 1 || target.length !== 1) throw new Error('Pricing is unavailable for the remaining booked hours. ' + billingContact);
    const currentId = await getCompetitionStripePriceId({ stripe, pricingRow: current[0] });
    const targetId = await getCompetitionStripePriceId({ stripe, pricingRow: target[0] });
    if (currentId !== item.price.id || !targetId) throw new Error('The subscription does not match current competition pricing. ' + billingContact);
    newPriceId = targetId; quantity = 1;
  } else if ((item.quantity ?? 1) !== rows.length) throw new Error('The subscription does not match the number of booked classes. ' + billingContact);
  const price = newPriceId === item.price.id ? item.price : await stripe.prices.retrieve(newPriceId);
  if (price.livemode !== sub.livemode || !price.active || price.currency !== sub.currency || price.unit_amount === null || price.billing_scheme !== 'per_unit' || price.recurring?.interval !== 'month' || price.recurring.interval_count !== 1) throw new Error('The updated monthly price could not be confirmed. ' + billingContact);
  const label = (row: typeof selected) => customerClassLabel({ ...cls(row), bookedDurationMinutes: minutes(row), className: cls(row)?.className ?? null, weekday: cls(row)?.weekday ?? null, startTime: cls(row)?.startTime ?? null, endTime: cls(row)?.endTime ?? null });
  const details: ClassCancellationDetails = { bookingId, classId: selected.classId, requestedAt: now, effectiveAt: cancellation.effectiveAt,
    currentMonthlyAmount: item.price.unit_amount! * (item.quantity ?? 1), newMonthlyAmount: price.unit_amount * quantity,
    remainingHours, currency: sub.currency, payments: cancellation.payments };
  const fingerprint = JSON.stringify({ policyVersion: CANCELLATION_POLICY_VERSION, details, rows: rows.map(row => ({ id: row.id, classId: row.classId, minutes: minutes(row) })), currentPrice: item.price.id, quantity: item.quantity, newPriceId, newQuantity: quantity, periodEnd: item.current_period_end });
  return { ...owned, details, newPriceId, newQuantity: quantity, fingerprint, classLabel: label(selected), remainingClasses: remaining.map(label) };
}

function decode(schedule: Stripe.SubscriptionSchedule): ClassCancellationDetails {
  const m = schedule.metadata ?? {};
  const details = { bookingId: m.bookingId, classId: m.classId, requestedAt: Number(m.requestedAt), effectiveAt: Number(m.effectiveAt),
    currentMonthlyAmount: Number(m.currentMonthlyAmount), newMonthlyAmount: Number(m.newMonthlyAmount), remainingHours: Number(m.remainingHours), currency: m.currency,
    payments: JSON.parse(m.payments || '[]') as { date: number; amount: number }[] };
  const minimumEnd = details.requestedAt + (m.cancellationPolicyVersion === CANCELLATION_POLICY_VERSION ? 0 : 30 * 86400);
  if (!details.bookingId || !details.classId || !m.accountId || !m.childId || !['competition', 'recreational'].includes(m.programme) || !Number.isFinite(details.requestedAt) || !Number.isFinite(details.effectiveAt) || details.effectiveAt <= details.requestedAt || details.effectiveAt < minimumEnd || !Number.isFinite(details.newMonthlyAmount) || details.newMonthlyAmount < 0 || !Number.isFinite(details.currentMonthlyAmount) || !Number.isFinite(details.remainingHours) || details.remainingHours <= 0 || !Array.isArray(details.payments) || details.payments.some(p => !Number.isFinite(p.date) || !Number.isFinite(p.amount))) throw new Error('Scheduled class change needs a billing review. ' + billingContact);
  return details;
}

export async function pendingClassCancellation(stripe: Stripe, sub: Stripe.Subscription) {
  if (!sub.schedule) return null;
  const schedule = typeof sub.schedule === 'string' ? await stripe.subscriptionSchedules.retrieve(sub.schedule) : sub.schedule;
  if (schedule.metadata?.kind !== kind || schedule.metadata?.state === 'applied' || !['active', 'not_started'].includes(schedule.status)) return null;
  if (schedule.livemode !== sub.livemode || idOf(schedule.subscription) !== sub.id || idOf(schedule.customer) !== idOf(sub.customer)) throw new Error('Scheduled class change could not be verified. ' + billingContact);
  const details = decode(schedule);
  const target = schedule.phases.find(phase => phase.start_date === details.effectiveAt);
  if (!target || target.items.length !== 1 || idOf(target.items[0].price) !== schedule.metadata.newPriceId || target.items[0].quantity !== Number(schedule.metadata.newQuantity)) throw new Error('The scheduled class price has changed. ' + billingContact);
  return { schedule, details };
}

export async function reconcileClassCancellation(stripe: Stripe, schedule: Stripe.SubscriptionSchedule) {
  const m = schedule.metadata ?? {};
  if (m.kind !== kind) return;
  if (m.state === 'applied') {
    if (schedule.status === 'active') await stripe.subscriptionSchedules.release(schedule.id, {}, { idempotencyKey: 'class-drop-release-' + schedule.id });
    return;
  }
  const details = decode(schedule);
  const subscriptionId = idOf(schedule.subscription) ?? idOf(schedule.released_subscription);
  if (!subscriptionId) return;
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  if (sub.livemode !== schedule.livemode || idOf(sub.customer) !== idOf(schedule.customer)) throw new Error('Class change subscription mismatch');
  const phaseStarted = (schedule.current_phase?.start_date ?? 0) >= details.effectiveAt || schedule.status === 'completed' || schedule.status === 'released' && (schedule.released_at ?? 0) >= details.effectiveAt;
  // An early release is an undo, not a reason to remove the student.
  if (!phaseStarted) return;
  const item = sub.items.data[0];
  if (sub.items.data.length !== 1 || item.price.id !== m.newPriceId || (item.quantity ?? 1) !== Number(m.newQuantity)) throw new Error('Scheduled class reduction requires reconciliation');
  const { data: booking, error } = await supabaseAdmin.from('Bookings').select('id,status,cancelReason').eq('id', details.bookingId)
    .eq('accountId', m.accountId).eq('childId', m.childId).eq('classId', details.classId).eq('stripeSubscriptionId', sub.id).eq('bookingType', m.programme).maybeSingle();
  if (error || !booking) throw new Error('Scheduled class booking could not be verified');
  if (ENROLLED_BOOKING_STATUSES.some(status => status === booking.status)) {
    const { data: updated, error: updateError } = await supabaseAdmin.from('Bookings').update({ status: 'cancelled', autoRenew: false,
      cancelledAt: new Date(details.effectiveAt * 1000).toISOString(), updatedAt: new Date().toISOString(), cancelReason: 'scheduled class cancellation ' + schedule.id })
      .eq('id', details.bookingId).eq('stripeSubscriptionId', sub.id).eq('accountId', m.accountId).eq('childId', m.childId).eq('classId', details.classId).eq('bookingType', m.programme).in('status', [...ENROLLED_BOOKING_STATUSES]).select('id');
    if (updateError) throw new Error(updateError.message);
    if (updated?.length !== 1) throw new Error('The class booking changed during cancellation reconciliation');
  }
  revalidateTag('class-schedules', { expire: 0 });
  await stripe.subscriptionSchedules.update(schedule.id, { metadata: { state: 'applied' } }, { idempotencyKey: 'class-drop-applied-' + schedule.id });
  if (schedule.status === 'active') await stripe.subscriptionSchedules.release(schedule.id, {}, { idempotencyKey: 'class-drop-release-' + schedule.id });
}

export async function processClassCancellationEvent(event: Stripe.Event) {
  const isSubscription = event.type === 'customer.subscription.updated';
  const isSchedule = event.type.startsWith('subscription_schedule.');
  if (!isSubscription && !isSchedule) return;
  const source = event.data.object as Stripe.Subscription | Stripe.SubscriptionSchedule;
  if (isSchedule && source.metadata?.kind !== kind) return;
  const scheduleId = isSchedule ? source.id : idOf((source as Stripe.Subscription).schedule) ?? source.metadata?.classCancellationScheduleId;
  if (!scheduleId) return;
  let programme = source.metadata?.programme ?? source.metadata?.bookingType;
  if (!['competition', 'recreational'].includes(programme ?? '') && isSubscription) {
    const { data, error } = await supabaseAdmin.from('Bookings').select('bookingType').eq('stripeSubscriptionId', source.id).limit(1).maybeSingle();
    if (error) throw new Error('Unable to identify scheduled class change');
    programme = data?.bookingType;
  }
  if (!['competition', 'recreational'].includes(programme ?? '')) throw new Error('Class change programme missing');
  const prefix = `${event.livemode ? 'LIVE' : 'TEST'}_${programme === 'competition' ? 'COMP' : 'REC'}`;
  const key = process.env[`${prefix}_STRIPE_SECRET_KEY`]?.trim();
  if (!key?.startsWith(event.livemode ? 'sk_live_' : 'sk_test_')) throw new Error('Class change billing configuration missing');
  const stripe = new Stripe(key, { apiVersion: '2026-01-28.clover' });
  // Always fetch current state: delayed or out-of-order events cannot undo a newer decision.
  const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
  if (schedule.livemode !== event.livemode) throw new Error('Class change mode mismatch');
  await reconcileClassCancellation(stripe, schedule);
}
