import 'server-only';
import Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/admin';
import { claimBillingOperation, releaseBillingOperation } from './subscriptionManagement';
import { pendingClassCancellation } from './classCancellation';
import { prepareSubscriptionCardEmail } from './accountChangeEmails';

async function applySubscriptionCardUpdate(session: Stripe.Checkout.Session) {
  const programme = session.metadata?.programme;
  if (session.metadata?.bookingType !== 'subscription-card-update' || session.mode !== 'setup' || session.status !== 'complete' || !['competition', 'recreational'].includes(programme ?? '')) throw new Error('Invalid card setup session');
  const secret = process.env[`${session.livemode ? 'LIVE' : 'TEST'}_${programme === 'competition' ? 'COMP' : 'REC'}_STRIPE_SECRET_KEY`]?.trim();
  if (!secret || !secret.startsWith(session.livemode ? 'sk_live_' : 'sk_test_')) throw new Error('Card setup billing configuration unavailable');
  const client = new Stripe(secret, { apiVersion: '2026-01-28.clover' });
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
  const subscriptionId = session.metadata?.subscriptionId;
  const accountId = session.metadata?.accountId;
  if (!customerId || !subscriptionId || !accountId) throw new Error('Card setup context missing');
  const { data: rows, error } = await supabaseAdmin.from('Bookings').select('id,accountId,childId,stripeCustomerId,bookingType')
    .eq('stripeSubscriptionId', subscriptionId).eq('status', 'active');
  if (error || !rows?.length || rows.some(row => row.accountId !== accountId || row.stripeCustomerId !== customerId || row.bookingType !== programme)) throw new Error('Card setup ownership mismatch');
  const sub = await client.subscriptions.retrieve(subscriptionId);
  if ((typeof sub.customer === 'string' ? sub.customer : sub.customer.id) !== customerId || sub.livemode !== session.livemode) throw new Error('Card setup subscription mismatch');
  const setupId = typeof session.setup_intent === 'string' ? session.setup_intent : session.setup_intent?.id;
  if (!setupId) throw new Error('Card setup incomplete');
  const setup = await client.setupIntents.retrieve(setupId);
  const method = typeof setup.payment_method === 'string' ? setup.payment_method : setup.payment_method?.id;
  if (setup.status !== 'succeeded' || setup.livemode !== session.livemode || !method || (typeof setup.customer === 'string' ? setup.customer : setup.customer?.id) !== customerId) throw new Error('Card setup not successful');
  const token = session.metadata?.operationToken;
  if (!token) throw new Error('Card setup operation missing');
  const completedState = (subscription: Stripe.Subscription) => {
    if (subscription.metadata.cardUpdateSession === session.id) {
      const currentMethod = typeof subscription.default_payment_method === 'string' ? subscription.default_payment_method : subscription.default_payment_method?.id;
      return currentMethod === method ? 'saved' as const : 'superseded' as const;
    }
    return Number(subscription.metadata.cardUpdatedAt || 0) >= session.created ? 'superseded' as const : null;
  };
  const alreadyComplete = completedState(sub);
  if (alreadyComplete) {
    await releaseBillingOperation(subscriptionId, token);
    return alreadyComplete;
  }
  await claimBillingOperation(accountId, subscriptionId, token);
  let mutationStarted = false;
  try {
    // Re-read after locking, so old retries cannot race a newer card update.
    const latest = await client.subscriptions.retrieve(subscriptionId);
    const latestState = completedState(latest);
    if (latestState) {
      await releaseBillingOperation(subscriptionId, token);
      return latestState;
    }
    const classChange = await pendingClassCancellation(client, latest);
    await prepareSubscriptionCardEmail({ stripe: client, session, subscription: latest, accountId, childId: rows[0].childId, customerId, methodId: method, token });
    mutationStarted = true;
    if (classChange) await client.subscriptionSchedules.update(classChange.schedule.id, { default_settings: { default_payment_method: method } }, { idempotencyKey: `class-card-update-${session.id}` });
    await client.subscriptions.update(subscriptionId, { default_payment_method: method,
      metadata: { cardUpdatedAt: String(session.created), cardUpdateSession: session.id } }, { idempotencyKey: `card-update-${session.id}` });
    await releaseBillingOperation(subscriptionId, token);
    return 'saved' as const;
  } catch (error) {
    if (!mutationStarted) await releaseBillingOperation(subscriptionId, token).catch(() => {});
    throw error;
  }
}


// Concurrent return-page and webhook calls share one in-flight operation in this
// process. Stripe idempotency keys and the database lock protect other instances.
const inFlight = new Map<string, ReturnType<typeof applySubscriptionCardUpdate>>();
export async function updateSubscriptionCard(session: Stripe.Checkout.Session) {
  const existing = inFlight.get(session.id);
  if (existing) return existing;
  const request = applySubscriptionCardUpdate(session);
  inFlight.set(session.id, request);
  try { return await request; }
  finally { if (inFlight.get(session.id) === request) inFlight.delete(session.id); }
}
