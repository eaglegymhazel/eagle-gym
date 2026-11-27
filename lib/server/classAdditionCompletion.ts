import 'server-only';
import Stripe from 'stripe';
import { revalidateTag } from 'next/cache';
import { supabaseAdmin } from '@/lib/admin';
import { releaseBillingOperation } from './subscriptionManagement';

export async function finalizeCompetitionSubscriptionAddition(invoice: Stripe.Invoice, paid: boolean) {
  // A failed payment must never invalidate a hold that a later successful
  // invoice retry can still fulfill. Only paid subscription-change invoices act.
  if (!paid || invoice.status !== 'paid' || invoice.billing_reason !== 'subscription_update') return;
  const details = invoice.parent?.type === 'subscription_details' ? invoice.parent.subscription_details : null;
  const metadata = details?.metadata ?? {};
  const groupId = metadata.pendingBookingGroupId?.trim();
  const priceId = metadata.pendingBookingPrice;
  const token = metadata.pendingBookingLock;
  const subscriptionId = typeof details?.subscription === 'string' ? details.subscription : details?.subscription?.id;
  const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
  if (!groupId || metadata.pendingBookingType !== 'competition' || !subscriptionId || !customerId || !priceId || !token) return;
  const secret = (invoice.livemode ? process.env.LIVE_COMP_STRIPE_SECRET_KEY : process.env.TEST_COMP_STRIPE_SECRET_KEY)?.trim();
  if (!secret || !secret.startsWith(invoice.livemode ? 'sk_live_' : 'sk_test_')) throw new Error('Competition reconciliation configuration unavailable');
  const client = new Stripe(secret, { apiVersion: '2026-01-28.clover' });
  const { data: group, error: groupError } = await supabaseAdmin.from('ClassBookingGroups').select('status,stripeSubscriptionId,stripeCustomerId').eq('id', groupId).maybeSingle();
  if (groupError || !group || group.stripeSubscriptionId !== subscriptionId || group.stripeCustomerId !== customerId) throw new Error('Competition hold context unavailable');
  const sub = await client.subscriptions.retrieve(subscriptionId);
  if (group.status === 'paid') {
    // A previous attempt may have committed bookings but failed while clearing
    // metadata. Finish that cleanup without requiring an old price to remain.
    if (sub.metadata.pendingBookingGroupId === groupId) await client.subscriptions.update(subscriptionId, {
      metadata: { pendingBookingAmount: '', pendingBookingGroupId: '', pendingBookingType: '', pendingBookingPrice: '', pendingBookingLock: '' },
    }, { idempotencyKey: 'complete-competition-add-' + groupId });
    await releaseBillingOperation(subscriptionId, token);
    return;
  }
  if (metadata.pendingBookingAmount !== undefined && (Number(metadata.pendingBookingAmount) !== invoice.amount_due)) throw new Error("Paid class addition amount does not match the confirmed quote");
  if (sub.status !== 'active' || sub.items.data.length !== 1 || sub.items.data[0].price.id !== priceId || sub.livemode !== invoice.livemode || (typeof sub.customer === 'string' ? sub.customer : sub.customer.id) !== customerId) throw new Error('Paid competition change needs reconciliation');
  const { error } = await supabaseAdmin.rpc('finalize_competition_addition', { p_group_id: groupId, p_subscription_id: subscriptionId, p_customer_id: customerId });
  if (error) throw new Error(error.message);
  revalidateTag('class-schedules', { expire: 0 });
  if (sub.metadata.pendingBookingGroupId === groupId) {
    await client.subscriptions.update(subscriptionId, { metadata: { pendingBookingAmount: '', pendingBookingGroupId: '', pendingBookingType: '', pendingBookingPrice: '', pendingBookingLock: '' } }, { idempotencyKey: 'complete-competition-add-' + groupId });
  }
  await releaseBillingOperation(subscriptionId, token);
}

export async function finalizeRecreationalSubscriptionAddition(invoice: Stripe.Invoice, paid: boolean) {
  // A failed payment must never invalidate a hold that a later successful
  // invoice retry can still fulfill. Only paid subscription-change invoices act.
  if (!paid || invoice.status !== 'paid' || invoice.billing_reason !== 'subscription_update') return;
  const details = invoice.parent?.type === 'subscription_details' ? invoice.parent.subscription_details : null;
  const metadata = details?.metadata ?? {};
  const groupId = metadata.pendingBookingGroupId?.trim();
  const priceId = metadata.pendingBookingPrice;
  const token = metadata.pendingBookingLock;
  const subscriptionId = typeof details?.subscription === 'string' ? details.subscription : details?.subscription?.id;
  const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
  if (!groupId || metadata.pendingBookingType !== 'recreational' || !subscriptionId || !customerId || !priceId || !token) return;
  const secret = (invoice.livemode ? process.env.LIVE_REC_STRIPE_SECRET_KEY : process.env.TEST_REC_STRIPE_SECRET_KEY)?.trim();
  if (!secret || !secret.startsWith(invoice.livemode ? 'sk_live_' : 'sk_test_')) throw new Error('Recreational reconciliation configuration unavailable');
  const client = new Stripe(secret, { apiVersion: '2026-01-28.clover' });
  const { data: group, error: groupError } = await supabaseAdmin.from('ClassBookingGroups').select('status,stripeSubscriptionId,stripeCustomerId').eq('id', groupId).maybeSingle();
  if (groupError || !group || group.stripeSubscriptionId !== subscriptionId || group.stripeCustomerId !== customerId) throw new Error('Recreational hold context unavailable');
  const sub = await client.subscriptions.retrieve(subscriptionId);
  if (group.status === 'paid') {
    // A previous attempt may have committed bookings but failed while clearing
    // metadata. Finish that cleanup without requiring an old price to remain.
    if (sub.metadata.pendingBookingGroupId === groupId) await client.subscriptions.update(subscriptionId, {
      metadata: { pendingBookingAmount: '', pendingBookingGroupId: '', pendingBookingType: '', pendingBookingPrice: '', pendingBookingQuantity: '', pendingBookingLock: '' },
    }, { idempotencyKey: 'complete-recreational-add-' + groupId });
    await releaseBillingOperation(subscriptionId, token);
    return;
  }
  if (metadata.pendingBookingAmount !== undefined && (Number(metadata.pendingBookingAmount) !== invoice.amount_due)) throw new Error("Paid class addition amount does not match the confirmed quote");
  if (sub.status !== 'active' || sub.items.data.length !== 1 || sub.items.data[0].price.id !== priceId || sub.items.data[0].quantity !== Number(metadata.pendingBookingQuantity) || sub.livemode !== invoice.livemode || (typeof sub.customer === 'string' ? sub.customer : sub.customer.id) !== customerId) throw new Error('Paid recreational change needs reconciliation');
  const { error } = await supabaseAdmin.rpc('finalize_recreational_addition', { p_group_id: groupId, p_subscription_id: subscriptionId, p_customer_id: customerId });
  if (error) throw new Error(error.message);
  revalidateTag('class-schedules', { expire: 0 });
  if (sub.metadata.pendingBookingGroupId === groupId) {
    await client.subscriptions.update(subscriptionId, { metadata: { pendingBookingAmount: '', pendingBookingGroupId: '', pendingBookingType: '', pendingBookingPrice: '', pendingBookingQuantity: '', pendingBookingLock: '' } }, { idempotencyKey: 'complete-recreational-add-' + groupId });
  }
  await releaseBillingOperation(subscriptionId, token);
}
