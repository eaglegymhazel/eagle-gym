import 'server-only';
import { classAdditionProration } from '@/lib/classAdditionProration';
import { previewClassAdditionInvoice } from './classAdditionInvoice';
import { supabaseAdmin } from '@/lib/admin';
import { getCompetitionBookingDraftById } from './competitionBookingDrafts';
import { getCompetitionBookingSnapshot } from './competitionBookingSnapshot';
import { getCompetitionPricing } from './classes';
import { getCompetitionStripePriceId } from './competitionStripePricing';
import { ownedSubscription, billingContact, cancellationPreview } from './subscriptionManagement';

export async function competitionAddition(accountId: string, draftId: string, prorationDate = Math.floor(Date.now() / 1000)) {
  const draft = await getCompetitionBookingDraftById({ draftId, accountId });
  if (!draft?.selections.length || new Set(draft.selections.map(s => s.classId)).size !== draft.selections.length) throw new Error('Select distinct additional classes.');
  const { data: child, error: childError } = await supabaseAdmin.from('Children').select('id,competitionEligible,isArchived').eq('id', draft.childId).eq('accountId', accountId).maybeSingle();
  if (childError || !child || child.isArchived || !child.competitionEligible) throw new Error('This child is not eligible for competition bookings. ' + billingContact);
  const [bookings, pricing, classesResult, bookingResult] = await Promise.all([
    getCompetitionBookingSnapshot({ accountId, childId: draft.childId }), getCompetitionPricing(),
    supabaseAdmin.from('Classes').select('id,isCompetitionClass,durationMinutes,weekday,startTime,endTime').in('id', draft.selections.map(s => s.classId)),
    supabaseAdmin.from('Bookings').select('id').eq('accountId', accountId).eq('childId', draft.childId).eq('bookingType', 'competition').eq('status', 'active').limit(1),
  ]);
  const ids = new Set(bookings.map(b => b.stripeSubscriptionId));
  if (!bookings.length || ids.size !== 1 || ids.has(null) || bookings.some(b => b.durationMinutes <= 0 || !Number.isInteger(b.durationMinutes)) || bookingResult.error || !bookingResult.data?.[0]) throw new Error('The existing bookings cannot be matched to one subscription. ' + billingContact);
  if (classesResult.error || classesResult.data?.length !== draft.selections.length) throw new Error('Selected classes are unavailable.');
  for (const selection of draft.selections) {
    const cls = classesResult.data.find(c => c.id === selection.classId);
    const duration = Number(cls?.durationMinutes);
    if (!cls?.isCompetitionClass || !Number.isInteger(selection.bookedDurationMinutes) || selection.bookedDurationMinutes <= 0 ||
      !(duration === 180 ? [120, 180] : [duration]).includes(selection.bookedDurationMinutes) || bookings.some(b => b.classId === selection.classId)) throw new Error('A selected class is invalid or already booked.');
  }
  const owned = await ownedSubscription(accountId, bookingResult.data[0].id);
  const { stripe, subscription } = owned;
  if (!ids.has(subscription.id) || subscription.cancel_at || subscription.cancel_at_period_end || subscription.metadata.pendingBookingGroupId) throw new Error('A cancellation or class change is already scheduled. ' + billingContact);
  const { data: linked, error: linkedError } = await supabaseAdmin.from('Bookings').select('childId').eq('stripeSubscriptionId', subscription.id).eq('status', 'active');
  if (linkedError || linked?.some(b => b.childId !== draft.childId)) throw new Error('This subscription covers more than one child. ' + billingContact);
  // This also validates paid fixed monthly billing, balance, tax and discounts.
  await cancellationPreview(stripe, subscription);
  const item = subscription.items.data[0];
  if ((item.quantity ?? 1) !== 1) throw new Error('This subscription needs a billing review. ' + billingContact);
  const currentHours = bookings.reduce((sum, b) => sum + b.durationMinutes, 0) / 60;
  const selectedHours = draft.selections.reduce((sum, s) => sum + s.bookedDurationMinutes, 0) / 60;
  const newTotalHours = currentHours + selectedHours;
  const currentTiers = pricing.filter(p => Number(p.hoursPerWeek) === currentHours);
  const newTiers = pricing.filter(p => Number(p.hoursPerWeek) === newTotalHours);
  if (currentTiers.length !== 1 || newTiers.length !== 1) throw new Error('Current season pricing is unavailable for these hours. ' + billingContact);
  const [currentPriceId, newPriceId] = await Promise.all([getCompetitionStripePriceId({ stripe, pricingRow: currentTiers[0] }), getCompetitionStripePriceId({ stripe, pricingRow: newTiers[0] })]);
  if (!currentPriceId) throw new Error('The current monthly price could not be verified for this season. ' + billingContact);
  if (item.price.id !== currentPriceId) throw new Error('The current subscription does not match the configured season pricing. ' + billingContact);
  if (!newPriceId) throw new Error(`The monthly price for ${newTotalHours} hours per week is not available yet. Your existing subscription has not changed. ` + billingContact);
  if (newPriceId === currentPriceId) throw new Error('The additional classes could not be matched to an updated monthly price. ' + billingContact);
  if (prorationDate < item.current_period_start || prorationDate >= item.current_period_end) throw new Error('Your billing period has changed. Refresh this preview.');
  const target = await stripe.prices.retrieve(newPriceId);
  if (item.price.unit_amount == null || target.unit_amount == null) throw new Error("The monthly price is unavailable.");
  const increase = target.unit_amount - item.price.unit_amount;
  const schedules = draft.selections.map(selection => {
    const cls = classesResult.data!.find(row => row.id === selection.classId)!;
    return { classId: selection.classId, weekday: cls.weekday, startTime: cls.startTime, endTime: cls.endTime, weight: selection.bookedDurationMinutes };
  });
  const joining = classAdditionProration(schedules, increase, item.current_period_start, item.current_period_end, prorationDate);
  const nowJoining = classAdditionProration(schedules, increase, item.current_period_start, item.current_period_end, Math.floor(Date.now() / 1000));
  if (JSON.stringify(joining) !== JSON.stringify(nowJoining)) throw new Error("A class start time has passed. Please review the updated booking before confirming.");
  const preview = await previewClassAdditionInvoice(stripe, subscription, [{ id: item.id, price: newPriceId }], prorationDate, joining.amount);
  const fingerprint = JSON.stringify({ selections: draft.selections, bookings: [...bookings].sort((a, b) => a.classId.localeCompare(b.classId)), price: item.price.id, periodEnd: item.current_period_end, target: newPriceId, joining, due: preview.amount });
  return { ...owned, draft, newPriceId, invoiceItems: preview.invoiceItems, fingerprint, preview: { currentHours, selectedHours, newTotalHours, currentMonthlyAmount: item.price.unit_amount,
    newMonthlyAmount: target.unit_amount, proratedAmount: preview.amount, sessions: joining.sessions, prorationMethod: "four-classes", currency: preview.currency, currentPeriodEnd: item.current_period_end, prorationDate } };
}
