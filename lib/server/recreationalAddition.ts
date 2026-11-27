import { bookingAge, eligibleBookingAge } from "@/lib/bookingAge";
import 'server-only';
import { classAdditionProration } from '@/lib/classAdditionProration';
import { previewClassAdditionInvoice } from './classAdditionInvoice';
import { supabaseAdmin } from '@/lib/admin';
import { ownedSubscription, cancellationPreview, billingContact } from './subscriptionManagement';
import { recreationalPrice, recreationalTier } from './recreationalStripePricing';
import { customerClassLabel } from '@/lib/classDisplay';
import { isDisplayClass } from '@/lib/recreationalClassPricing';

export async function recreationalAddition(accountId: string, childId: unknown, classIds: unknown, prorationDate = Math.floor(Date.now() / 1000)) {
  if (typeof childId !== 'string' || !Array.isArray(classIds) || !classIds.length || classIds.some(id => typeof id !== 'string' || !id.trim()) || new Set(classIds).size !== classIds.length) throw new Error('Choose distinct additional classes.');
  const selectedIds = [...classIds as string[]].sort();
  const { data: child, error: childError } = await supabaseAdmin.from('Children').select('id,dateOfBirth,isArchived').eq('accountId', accountId).eq('id', childId).maybeSingle();
  if (childError || !child || child.isArchived || !child.dateOfBirth) throw new Error('Child not found for this account.');
  const { data: bookings, error } = await supabaseAdmin.from('Bookings').select('id,classId,stripeSubscriptionId,stripeCustomerId').eq('accountId', accountId).eq('childId', childId).eq('bookingType', 'recreational').eq('status', 'active');
  const ids = new Set(bookings?.map(b => b.stripeSubscriptionId));
  if (error || !bookings?.length || ids.size !== 1 || ids.has(null)) throw new Error('The existing recreational classes must be linked to one subscription before adding classes. ' + billingContact);
  if (selectedIds.some(id => bookings.some(b => b.classId === id))) throw new Error('A selected class is already booked for this child.');
  const owned = await ownedSubscription(accountId, bookings[0].id);
  const { stripe, subscription } = owned;
  if (subscription.cancel_at || subscription.cancel_at_period_end) throw new Error('This subscription is scheduled to end. Go to Billing in your account and choose Reactivate subscription before adding another class.');
  if (subscription.metadata.pendingBookingGroupId) throw new Error('Please wait until your existing class change is complete before adding another class. ' + billingContact);
  await cancellationPreview(stripe, subscription);
  const { data: linked, error: linkedError } = await supabaseAdmin.from('Bookings').select('childId').eq('stripeSubscriptionId', subscription.id).eq('status', 'active');
  if (linkedError || linked?.some(b => b.childId !== childId)) throw new Error('This subscription covers more than one child. ' + billingContact);
  const item = subscription.items.data[0];
  if ((item.quantity ?? 1) !== bookings.length) throw new Error('The subscription quantity does not match the booked classes. ' + billingContact);
  const { data: classes, error: classesError } = await supabaseAdmin.from('Classes').select('id,className,weekday,startTime,endTime,durationMinutes,isCompetitionClass,ageMin,ageMax,price').in('id', [...selectedIds, ...bookings.map(b => b.classId)]);
  if (classesError || classes?.length !== selectedIds.length + bookings.length) throw new Error('Some class information is unavailable. ' + billingContact);
  const age = bookingAge(child.dateOfBirth);
  for (const cls of classes) {
    if (cls.isCompetitionClass !== false || !Number.isFinite(cls.durationMinutes) || cls.durationMinutes <= 0) throw new Error('A selected class is unavailable.');
    if (selectedIds.includes(cls.id) && (!eligibleBookingAge(age, Number(cls.ageMin ?? 0), Number(cls.ageMax ?? 100)))) throw new Error('A selected class is not suitable for this child’s age.');
    const price = await recreationalPrice(recreationalTier({ minAge: cls.ageMin, maxAge: cls.ageMax }, isDisplayClass({ id: cls.id, name: cls.className, weekday: cls.weekday, startTime: cls.startTime, endTime: cls.endTime })), Number(cls.price));
    if (!price || price.id !== item.price.id) throw new Error('These classes use different prices or the current subscription uses older pricing. Please contact the club to arrange one combined subscription.');
  }
  if (prorationDate < item.current_period_start || prorationDate >= item.current_period_end) throw new Error('The billing period has changed. Refresh the price preview.');
  const quantity = bookings.length + selectedIds.length;
  if (item.price.unit_amount == null) throw new Error("The monthly price is unavailable.");
  const schedules = selectedIds.map(id => { const cls = classes.find(row => row.id === id)!; return { classId: id, weekday: cls.weekday, startTime: cls.startTime, endTime: cls.endTime, weight: 1 }; });
  const joining = classAdditionProration(schedules, item.price.unit_amount * selectedIds.length, item.current_period_start, item.current_period_end, prorationDate);
  const nowJoining = classAdditionProration(schedules, item.price.unit_amount * selectedIds.length, item.current_period_start, item.current_period_end, Math.floor(Date.now() / 1000));
  if (JSON.stringify(joining) !== JSON.stringify(nowJoining)) throw new Error("A class start time has passed. Please review the updated booking before confirming.");
  const invoice = await previewClassAdditionInvoice(stripe, subscription, [{ id: item.id, quantity }], prorationDate, joining.amount);
  const label = (id: string) => customerClassLabel(classes.find(cls => cls.id === id)!);
  const fingerprint = JSON.stringify({ bookings: [...bookings].sort((a, b) => a.id.localeCompare(b.id)), classes: [...classes].sort((a, b) => a.id.localeCompare(b.id)), quantity: item.quantity, price: item.price.id, end: item.current_period_end, joining, due: invoice.amount });
  return { ...owned, childId, classIds: selectedIds, allClassIds: [...bookings.map(b => b.classId), ...selectedIds].sort(), quantity, invoiceItems: invoice.invoiceItems, fingerprint,
    preview: { existingClasses: bookings.map(b => label(b.classId)), addedClasses: selectedIds.map(label), currentCount: bookings.length, newCount: quantity,
      unitAmount: item.price.unit_amount, currentMonthlyAmount: item.price.unit_amount * bookings.length, newMonthlyAmount: item.price.unit_amount * quantity,
      proratedAmount: invoice.amount, sessions: joining.sessions, prorationMethod: "four-classes", currency: invoice.currency, currentPeriodEnd: item.current_period_end, prorationDate } };
}
