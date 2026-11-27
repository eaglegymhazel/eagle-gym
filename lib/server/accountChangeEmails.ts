import 'server-only';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { after } from 'next/server';
import { supabaseAdmin } from '@/lib/admin';
import { customerClassLabel } from '@/lib/classDisplay';
import { renderAccountChangeEmail, type AccountChangeEmail } from './accountChangeEmailTemplate';

type Proof = { subscriptionId: string; customerId: string; childId: string; operationId: string; groupId?: string; scheduleId?: string; effectiveAt?: number; sessionId?: string; paymentMethodId?: string; sessionCreatedAt?: number };
type Message = { from: string; to: string[]; subject: string; text: string; html: string };
type Row = { id: string; accountId: string; livemode: boolean; programme: 'competition' | 'recreational'; kind: AccountChangeEmail['kind']; proof: Proof; message: Message; createdAt: string; firstSendAt: string | null; attempts: number };
type Prepare = Omit<AccountChangeEmail, 'childName' | 'classes'> & {
  id: string; accountId: string; livemode: boolean; proof: Proof;
  classes?: string[];
  selections?: { classId: string; bookedDurationMinutes?: number }[];
};

// Explicit release switch. Sandbox activity cannot contact arbitrary customers.
export function accountChangeEmailsEnabled(live: boolean, email: string) {
  if (process.env.ACCOUNT_CHANGE_EMAILS_ENABLED !== 'true') return false;
  return live ? process.env.NODE_ENV === 'production' : !!process.env.ACCOUNT_CHANGE_EMAIL_TEST_RECIPIENT?.trim() && email.toLowerCase() === process.env.ACCOUNT_CHANGE_EMAIL_TEST_RECIPIENT.trim().toLowerCase();
}

/** Persist BEFORE the billing mutation. Delivery verifies its successful outcome.
 * A crash, timeout or missed webhook cannot lose the notification intent.
 * A declined/rejected payment cannot pass the delivery verification. */
export async function prepareAccountChangeEmail(input: Prepare) {
  if (process.env.ACCOUNT_CHANGE_EMAILS_ENABLED !== 'true') return;
  const { data: account, error: accountError } = await supabaseAdmin.from('Accounts').select('email').eq('id', input.accountId).maybeSingle();
  if (accountError || !account?.email) throw new Error('We could not prepare your confirmation email. Please try again.');
  if (!accountChangeEmailsEnabled(input.livemode, account.email)) return;
  const from = process.env.BOOKING_FROM_EMAIL?.trim() || process.env.CONTACT_FROM_EMAIL?.trim();
  const origin = process.env.APP_URL?.trim();
  if (!from || !process.env.RESEND_API_KEY?.trim() || !origin || !/^https?:\/\//.test(origin)) throw new Error('Confirmation emails are not configured. Please contact the club.');
  const { data: child, error: childError } = await supabaseAdmin.from('Children').select('firstName,lastName').eq('id', input.proof.childId).eq('accountId', input.accountId).maybeSingle();
  if (childError || !child) throw new Error('We could not prepare your booking confirmation. Please try again.');
  let classes = input.classes;
  if (!classes) {
    if (input.selections) {
      const { data, error } = await supabaseAdmin.from('Classes').select('id,className,weekday,startTime,endTime').in('id', input.selections.map(s => s.classId));
      if (error || data?.length !== input.selections.length) throw new Error('Unable to confirm your selected classes.');
      classes = input.selections.map(s => customerClassLabel({ ...data.find(c => c.id === s.classId)!, bookedDurationMinutes: s.bookedDurationMinutes }));
    } else {
      const { data, error } = await supabaseAdmin.from('Bookings').select('bookedDurationMinutes,Classes(className,weekday,startTime,endTime)').eq('accountId', input.accountId).eq('childId', input.proof.childId).eq('stripeSubscriptionId', input.proof.subscriptionId).eq('status', 'active');
      if (error || !data?.length) throw new Error('Unable to confirm the classes on your subscription.');
      classes = data.map(b => customerClassLabel({ ...(Array.isArray(b.Classes) ? b.Classes[0] : b.Classes), bookedDurationMinutes: b.bookedDurationMinutes }));
    }
  }
  const content = renderAccountChangeEmail({ ...input, classes, childName: `${child.firstName ?? ''} ${child.lastName ?? ''}`.trim() }, origin.replace(/\/+$/, '') + '/account?tab=bookings&view=billing');
  const { error } = await supabaseAdmin.from('AccountChangeEmails').upsert({ id: input.id, accountId: input.accountId, livemode: input.livemode, programme: input.programme, kind: input.kind, proof: input.proof, message: { from, to: [account.email], ...content } }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new Error('We could not save your confirmation email. Please try again.');
  after(async () => { try { await deliverAccountChangeEmail(input.id); } catch { console.error('[account-change-email] Delivery deferred', { id: input.id }); } });
}

const idOf = (v: string | { id: string } | null) => typeof v === 'string' ? v : v?.id;
export async function prepareSubscriptionCardEmail(input: { stripe: Stripe; session: Stripe.Checkout.Session; subscription: Stripe.Subscription; accountId: string; childId: string; customerId: string; methodId: string; token: string }) {
  // Only new setup sessions opt in; old webhook replays cannot backfill notices.
  if (process.env.ACCOUNT_CHANGE_EMAILS_ENABLED !== 'true' || input.session.metadata?.emailConfirmation !== 'true') return;
  const programme = input.session.metadata?.programme;
  if (programme !== 'competition' && programme !== 'recreational') throw new Error('Card confirmation programme unavailable');
  const method = await input.stripe.paymentMethods.retrieve(input.methodId);
  if (method.livemode !== input.session.livemode || idOf(method.customer) !== input.customerId || method.type !== 'card' || !method.card) throw new Error('Card confirmation ownership mismatch');
  await prepareAccountChangeEmail({ id: input.token, accountId: input.accountId, livemode: input.session.livemode, programme, kind: 'card-updated', classes: [], currency: input.subscription.currency,
    card: { brand: method.card.display_brand || method.card.brand, last4: method.card.last4 },
    proof: { subscriptionId: input.subscription.id, customerId: input.customerId, childId: input.childId, operationId: input.token, sessionId: input.session.id, paymentMethodId: input.methodId, sessionCreatedAt: input.session.created } });
}

export async function verifyAccountChange(row: Row, stripe: Stripe): Promise<'confirmed' | 'waiting' | 'superseded'> {
  const sub = await stripe.subscriptions.retrieve(row.proof.subscriptionId);
  if (sub.livemode !== row.livemode || idOf(sub.customer) !== row.proof.customerId) throw new Error('Notification subscription identity mismatch');
  if (row.kind === 'card-updated') {
    if (sub.metadata.cardUpdateSession !== row.proof.sessionId) return Number(sub.metadata.cardUpdatedAt || 0) >= row.proof.sessionCreatedAt! ? 'superseded' : 'waiting';
    return idOf(sub.default_payment_method) === row.proof.paymentMethodId ? 'confirmed' : 'superseded';
  }
  if (row.kind === 'classes-added') {
    const { data, error } = await supabaseAdmin.from('ClassBookingGroups').select('status,accountId,childId,stripeSubscriptionId,stripeCustomerId').eq('id', row.proof.groupId).maybeSingle();
    if (error || !data || data.accountId !== row.accountId || data.childId !== row.proof.childId || data.stripeSubscriptionId !== sub.id || data.stripeCustomerId !== row.proof.customerId) throw new Error('Notification booking identity mismatch');
    return data.status === 'paid' ? 'confirmed' : ['failed', 'cancelled', 'expired'].includes(data.status) ? 'superseded' : 'waiting';
  }
  if (row.kind === 'class-cancelled' || row.kind === 'class-restored') {
    const scheduleId = row.proof.scheduleId ?? idOf(sub.schedule) ?? sub.metadata.classCancellationScheduleId;
    if (!scheduleId) return 'waiting';
    const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
    if (schedule.livemode !== row.livemode || idOf(schedule.customer) !== row.proof.customerId || (idOf(schedule.subscription) ?? idOf(schedule.released_subscription)) !== sub.id || schedule.metadata?.accountId !== row.accountId || schedule.metadata?.childId !== row.proof.childId) throw new Error('Notification schedule identity mismatch');
    const undone = schedule.status === 'released' && !!schedule.released_at && schedule.released_at < row.proof.effectiveAt!;
    if (row.kind === 'class-restored') return undone ? 'confirmed' : 'waiting';
    if (undone || schedule.status === 'canceled') return 'superseded';
    return schedule.metadata?.emailOperation === row.proof.operationId && schedule.phases.some(p => p.start_date === row.proof.effectiveAt) ? 'confirmed' : 'waiting';
  }
  if (sub.metadata.emailOperation !== row.proof.operationId) return sub.metadata.emailOperation ? 'superseded' : 'waiting';
  if (sub.metadata.accountId !== row.accountId) throw new Error('Notification account identity mismatch');
  if (row.kind === 'subscription-cancelled') return sub.cancel_at === row.proof.effectiveAt && sub.metadata.customerCancellation === 'true' ? 'confirmed' : 'superseded';
  return !sub.cancel_at && !sub.cancel_at_period_end && sub.status === 'active' ? 'confirmed' : 'superseded';
}

export async function deliverAccountChangeEmail(id: string) {
  if (process.env.ACCOUNT_CHANGE_EMAILS_ENABLED !== 'true') return;
  const token = randomUUID();
  const { data, error } = await supabaseAdmin.rpc('claim_account_change_email', { p_id: id, p_token: token });
  if (error) throw new Error('Unable to claim confirmation email');
  const row = data?.[0] as Row | undefined;
  if (!row) return;
  const save = async (values: Record<string, unknown>) => {
    const { error } = await supabaseAdmin.from('AccountChangeEmails').update({ ...values, lockedUntil: null, lockToken: null }).eq('id', id).eq('lockToken', token);
    if (error) throw new Error('Unable to save email delivery status');
  };
  try {
    if (!accountChangeEmailsEnabled(row.livemode, row.message.to[0])) { await save({ nextAttemptAt: new Date(Date.now() + 300000).toISOString() }); return; }
    // Provider keys expire after 24h. Never blindly retry an ambiguous send
    // beyond that window; surface it for review instead of risking duplicates.
    if ((row.firstSendAt && Date.now() - Date.parse(row.firstSendAt) > 23 * 3600000) || Date.now() - Date.parse(row.createdAt) > 7 * 86400000) {
      await save({ status: 'review', lastError: 'Delivery requires review; automatic retry window ended.' }); return;
    }
    const key = (row.livemode ? row.programme === 'competition' ? process.env.LIVE_COMP_STRIPE_SECRET_KEY : process.env.LIVE_REC_STRIPE_SECRET_KEY : row.programme === 'competition' ? process.env.TEST_COMP_STRIPE_SECRET_KEY : process.env.TEST_REC_STRIPE_SECRET_KEY)?.trim();
    if (!key?.startsWith(row.livemode ? 'sk_live_' : 'sk_test_')) throw new Error('Notification Stripe mode configuration unavailable');
    const verified = await verifyAccountChange(row, new Stripe(key, { apiVersion: '2026-01-28.clover', timeout: 15000, maxNetworkRetries: 0 }));
    if (verified !== 'confirmed') {
      await save(verified === 'superseded' ? { status: 'superseded' } : { nextAttemptAt: new Date(Date.now() + 300000).toISOString() }); return;
    }
    if (!process.env.RESEND_API_KEY?.trim()) throw new Error('Notification email transport unavailable');
    const { error: attemptError } = await supabaseAdmin.from('AccountChangeEmails').update({ firstSendAt: row.firstSendAt ?? new Date().toISOString(), attempts: row.attempts + 1 }).eq('id', id).eq('lockToken', token);
    if (attemptError) throw new Error('Unable to record email delivery attempt');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`, 'Content-Type': 'application/json', 'Idempotency-Key': 'account-change/' + id },
      body: JSON.stringify(row.message),
    });
    if (!response.ok) throw new Error('Email provider returned HTTP ' + response.status);
    const sent = await response.json();
    if (typeof sent.id !== 'string') throw new Error('Email provider confirmation missing');
    await save({ status: 'sent', sentAt: new Date().toISOString(), providerId: sent.id, lastError: null });
  } catch (error) {
    await save({ lastError: error instanceof Error ? error.message : 'Email delivery failed', nextAttemptAt: new Date(Date.now() + Math.min(3600, 60 * 2 ** Math.min(row.attempts, 6)) * 1000).toISOString() });
    throw error;
  }
}
