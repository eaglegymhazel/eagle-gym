// Local-only relay for genuine Stripe TEST events belonging to the designated
// account/child. It never fetches or changes live Stripe objects. Re-signing the
// events retrieved with a test key allows local webhook development without a
// public tunnel or changes to the hosted webhook configuration.
require('@next/env').loadEnvConfig(process.cwd());
const Stripe = require('stripe');
const { createClient } = require('@supabase/supabase-js');
const assert = require('node:assert/strict');
const EMAIL = 'violetspawn@gmail.com';
const unwrap = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const programme = process.argv.includes('--recreational') ? 'recreational' : 'competition';
  const prefix = programme === 'recreational' ? 'TEST_REC' : 'TEST_COMP';
  const key = process.env[`${prefix}_STRIPE_SECRET_KEY`]?.trim();
  const secret = process.env[`${prefix}_STRIPE_WEBHOOK_SECRET`]?.trim();
  assert(key?.startsWith('sk_test_') && secret, 'Test billing configuration is required');
  const url = new URL('/api/stripe/webhook', process.env.APP_URL || 'http://localhost:3000');
  assert(['localhost', '127.0.0.1'].includes(url.hostname), 'Refusing to forward events to a hosted site');
  const stripe = new Stripe(key, { apiVersion: '2026-01-28.clover' });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const account = unwrap(await db.from('Accounts').select('id').eq('email', EMAIL).single());
  const requestedChild = process.argv.find(arg => arg.startsWith("--child="))?.slice(8) ?? "15bcc53a-dd63-48fa-bde5-8873816516a2";
  assert(["15bcc53a-dd63-48fa-bde5-8873816516a2", "f353c7be-b5c8-4b13-9c67-cec106031939"].includes(requestedChild), "Only explicitly authorized test children may be relayed");
  const child = unwrap(await db.from("Children").select("id,firstName,lastName").eq("accountId", account.id).eq("id", requestedChild).single());
  const completed = new Set();
  const start = Math.floor(Date.now() / 1000) - 300;
  console.log("Test event relay ready for violetspawn@gmail.com / " + child.firstName + " " + child.lastName + " -> localhost");
  do {
    try {
      const bookings = unwrap(await db.from('Bookings').select('stripeSubscriptionId,stripeCustomerId').eq('accountId', account.id).eq('childId', child.id).eq('bookingType',programme));
      const ids = new Set(bookings.map(b => b.stripeSubscriptionId).filter(Boolean));
      const customers = new Set(bookings.map(b => b.stripeCustomerId).filter(Boolean));
      const events = [];
      for await (const event of stripe.events.list({ created: { gte: start }, limit: 100, types: ['checkout.session.completed','checkout.session.expired','invoice.paid','invoice.payment_failed','customer.subscription.deleted','customer.subscription.updated','subscription_schedule.updated','subscription_schedule.released','subscription_schedule.completed'] })) {
        if (!completed.has(event.id)) events.push(event);
      }
      events.sort((a, b) => a.created - b.created);
      for (const event of events) {
        assert.equal(event.livemode, false);
        const obj = event.data.object;
        const customerId = typeof obj.customer === 'string' ? obj.customer : obj.customer?.id;
        const details = obj.parent?.type === 'subscription_details' ? obj.parent.subscription_details : null;
        const subId = event.type.startsWith('customer.subscription.') ? obj.id : event.type.startsWith('invoice.') ? (typeof details?.subscription === 'string' ? details.subscription : details?.subscription?.id) : obj.metadata?.subscriptionId || (typeof obj.subscription === 'string' ? obj.subscription : obj.subscription?.id) || (typeof obj.released_subscription === 'string' ? obj.released_subscription : obj.released_subscription?.id);
        let newBooking = false;
        if (['checkout.session.completed', 'checkout.session.expired'].includes(event.type) && obj.metadata?.bookingType === programme && obj.metadata.accountId === account.id && obj.metadata.childId === child.id) {
          const group = unwrap(await db.from('ClassBookingGroups').select('id').eq('id', obj.metadata.bookingGroupId).eq('accountId', account.id).eq('childId', child.id).eq('bookingType', programme).eq('stripeCheckoutSessionId', obj.id).maybeSingle());
          newBooking = !!group;
        }
        if (!newBooking && (!ids.has(subId) || !customers.has(customerId))) continue;
        if (event.type === 'checkout.session.completed' && !newBooking && (obj.metadata?.bookingType !== 'subscription-card-update' || obj.metadata?.accountId !== account.id)) continue;
        if (event.type !== "checkout.session.expired") {
          const subscription = await stripe.subscriptions.retrieve(subId);
          assert.equal(subscription.livemode, false);
          assert.equal(subscription.metadata.accountId, account.id);
          assert.equal(subscription.metadata.childId, child.id);
        }
        const payload = JSON.stringify(event);
        const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
        const response = await fetch(url, { method: 'POST', headers: { 'Content-Type':'application/json', 'stripe-signature': signature }, body: payload, signal: AbortSignal.timeout(60000) });
        if (!response.ok) throw new Error(`Local webhook returned ${response.status} for ${event.type}; event retained for retry`);
        completed.add(event.id);
        console.log('Delivered', event.type, event.id);
      }
    } catch (error) { console.error('Relay will retry:', error.message); }
    if (process.argv.includes('--once')) break;
    await sleep(5000);
  } while (true);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
