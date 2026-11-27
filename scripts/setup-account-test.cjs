// Explicit, idempotent fixture for the one user-authorized account and child.
// Dry-run by default. Run with --apply to create the test subscription/bookings.
require('@next/env').loadEnvConfig(process.cwd());
const Stripe = require('stripe');
const { createClient } = require('@supabase/supabase-js');
const assert = require('node:assert/strict');
const EMAIL = 'violetspawn@gmail.com';
const FIXTURE = 'eagle-account-feature-test-v1';
const selections = [
  { classId: '73ffd1be-c3b9-4d58-8f7e-8eecbcd2fa57', bookedDurationMinutes: 180 },
  { classId: 'd3bafa67-eee8-4a42-9188-0f36710b96b0', bookedDurationMinutes: 120 },
];
const unwrap = result => { if (result.error) throw new Error(result.error.message); return result.data; };
const testObject = object => { assert.equal(object.livemode, false, 'Refusing a live Stripe object'); return object; };

async function main() {
  const key = process.env.TEST_COMP_STRIPE_SECRET_KEY?.trim();
  assert(key?.startsWith('sk_test_'), 'A Stripe TEST competition key is required');
  const stripe = new Stripe(key, { apiVersion: '2026-01-28.clover' });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const account = unwrap(await db.from('Accounts').select('id,email').eq('email', EMAIL).single());
  const child = unwrap(await db.from('Children').select('id,accountId,firstName,lastName,isArchived,competitionEligible')
    .eq('accountId', account.id).eq('firstName', 'StripeTest').eq('lastName', 'Stripe').single());
  assert.equal(account.email, EMAIL);
  assert.equal(child.accountId, account.id);
  assert(!child.isArchived && child.competitionEligible);
  const scope = async () => {
    const current = unwrap(await db.from('Children').select('id,accountId,firstName,lastName,isArchived').eq('id', child.id).eq('accountId', account.id).single());
    assert.equal(current.firstName, 'StripeTest'); assert.equal(current.lastName, 'Stripe'); assert(!current.isArchived);
  };
  const bookings = unwrap(await db.from('Bookings').select('id,classId,status,stripeSubscriptionId,stripeCustomerId').eq('accountId', account.id).eq('childId', child.id).eq('status', 'active'));
  if (bookings.length) {
    assert.equal(bookings.length, 2, 'Existing bookings need manual review; no changes made');
    const sub = testObject(await stripe.subscriptions.retrieve(bookings[0].stripeSubscriptionId));
    assert.equal(sub.metadata.fixture, FIXTURE);
    assert(bookings.every(b => b.stripeSubscriptionId === sub.id && selections.some(s => s.classId === b.classId)));
    console.log(JSON.stringify({ ready: true, alreadyConfigured: true, hours: 5, subscriptionStatus: sub.status, livemode: sub.livemode }));
    return;
  }
  const classes = unwrap(await db.from('Classes').select('id,className,durationMinutes,isCompetitionClass').in('id', selections.map(s => s.classId)));
  assert.equal(classes.length, 2);
  assert(classes.every(c => c.isCompetitionClass && selections.some(s => s.classId === c.id && s.bookedDurationMinutes === c.durationMinutes)));
  const tiers = unwrap(await db.from('CompetitionPricing').select('hoursPerWeek,monthlyPrice').in('hoursPerWeek', [5, 8, 10]));
  const prices = [];
  for await (const p of stripe.prices.list({ active: true, type: 'recurring', limit: 100 })) {
    testObject(p);
    if (p.metadata.bookingType === 'competition' && p.metadata.pricingYear === '26/27') prices.push(p);
  }
  for (const hours of [5, 8, 10]) {
    const candidates = prices.filter(p => Number(p.metadata.hoursPerWeek) === hours);
    assert.equal(candidates.length, 1, 'Ambiguous/missing current-season test pricing');
    assert.equal(candidates[0].unit_amount, Math.round(Number(tiers.find(t => Number(t.hoursPerWeek) === hours)?.monthlyPrice) * 100));
    assert.equal(candidates[0].currency, 'gbp'); assert.equal(candidates[0].recurring.interval, 'month');
  }
  const price = prices.find(p => Number(p.metadata.hoursPerWeek) === 5);
  console.log(JSON.stringify({ plan: { email: EMAIL, child: 'StripeTest Stripe', classes: classes.map(c => c.className), hours: 5, monthlyAmountPence: price.unit_amount, stripeTestOnly: true }, apply: process.argv.includes('--apply') }));
  if (!process.argv.includes('--apply')) return;
  await scope();
  const customers = await stripe.customers.list({ email: EMAIL, limit: 100 });
  let customer = customers.data.find(c => c.metadata.fixture === FIXTURE && c.metadata.accountId === account.id && c.metadata.childId === child.id);
  if (!customer) customer = testObject(await stripe.customers.create({ email: EMAIL, name: 'StripeTest Stripe account testing', metadata: { fixture: FIXTURE, accountId: account.id, childId: child.id } }, { idempotencyKey: FIXTURE + '-customer' }));
  testObject(customer);
  assert.equal(customer.email, EMAIL); assert.equal(customer.metadata.childId, child.id);
  const existing = await stripe.subscriptions.list({ customer: customer.id, status: 'all', limit: 100 });
  const candidates = existing.data.filter(s => s.metadata.fixture === FIXTURE && !['canceled','incomplete_expired'].includes(s.status));
  assert(candidates.length <= 1, 'More than one fixture subscription; refusing changes');
  let sub = candidates[0];
  let groupId = sub?.metadata.bookingGroupId;
  if (!sub) {
    const suppliedHold = process.argv.find(arg => arg.startsWith('--hold='))?.slice(7);
    const pending = unwrap(await db.from('ClassBookingGroups').select('id').eq('accountId', account.id).eq('childId', child.id).eq('status', 'pending'));
    assert(suppliedHold && pending.length === 1 && pending[0].id === suppliedHold, 'Prepare a scoped, capacity-checked fixture hold via SQL first and pass --hold=<id>');
    const items = unwrap(await db.from('ClassBookingGroupItems').select('classId,bookedDurationMinutes').eq('bookingGroupId', suppliedHold).eq('childId', child.id).eq('status', 'pending'));
    assert.equal(items.length, selections.length);
    assert(items.every(i => selections.some(s => s.classId === i.classId && s.bookedDurationMinutes === i.bookedDurationMinutes)));
    await scope();
    groupId = suppliedHold;
    await scope();
    unwrap(await db.from('ClassBookingGroups').update({ holdExpiresAt: 'infinity', stripeCustomerId: customer.id }).eq('id', groupId).eq('accountId', account.id).eq('childId', child.id));
    const method = testObject(await stripe.paymentMethods.attach('pm_card_visa', { customer: customer.id }, { idempotencyKey: FIXTURE + '-card' }));
    await scope(); testObject(customer); testObject(price);
    sub = testObject(await stripe.subscriptions.create({ customer: customer.id, items: [{ price: price.id }], default_payment_method: method.id,
      payment_behavior: 'error_if_incomplete', metadata: { fixture: FIXTURE, accountId: account.id, childId: child.id, bookingGroupId: groupId, bookingType: 'competition', totalHours: '5' }, expand: ['latest_invoice'] }, { idempotencyKey: FIXTURE + '-subscription' }));
  }
  testObject(sub); assert.equal(sub.status, 'active'); assert.equal(sub.metadata.accountId, account.id); assert.equal(sub.metadata.childId, child.id);
  const invoice = testObject(typeof sub.latest_invoice === 'string' ? await stripe.invoices.retrieve(sub.latest_invoice) : sub.latest_invoice);
  assert.equal(invoice.status, 'paid');
  const group = unwrap(await db.from('ClassBookingGroups').select('id,accountId,childId').eq('id', groupId).eq('accountId', account.id).eq('childId', child.id).single());
  assert.equal(group.childId, child.id);
  await scope();
  unwrap(await db.from('ClassBookingGroups').update({ stripeSubscriptionId: sub.id, stripeCustomerId: customer.id }).eq('id', groupId).eq('accountId', account.id).eq('childId', child.id));
  await scope();
  unwrap(await db.rpc('finalize_competition_addition', { p_group_id: groupId, p_subscription_id: sub.id, p_customer_id: customer.id }));
  console.log(JSON.stringify({ ready: true, livemode: sub.livemode, hours: 5, monthlyAmountPence: price.unit_amount, subscriptionStatus: sub.status, invoiceStatus: invoice.status, accountUrl: 'http://localhost:3000/account?tab=bookings&view=billing' }));
}
main().catch(error => { console.error('Setup stopped; existing records retained:', error.message); process.exitCode = 1; });
