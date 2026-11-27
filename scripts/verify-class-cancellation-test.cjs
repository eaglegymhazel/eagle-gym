// Scoped integration check for the existing authorized test account only.
// Default: read-only preview. --prepare-prices creates missing TEST competition
// prices; --exercise schedules and then undoes one class cancellation, without
// changing the current price, billing date, invoice or booked places.
require('@next/env').loadEnvConfig(process.cwd());
const assert = require('node:assert/strict');
const Stripe = require('stripe');
const { createClient } = require('@supabase/supabase-js');
const { createServerClient } = require('@supabase/ssr');
const ACCOUNT = 'a1fb68e0-1b7f-4531-ac07-3bee2da1e42d';
const CHILD = '15bcc53a-dd63-48fa-bde5-8873816516a2';
const EMAIL = 'violetspawn@gmail.com';
const unwrap = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const stable = sub => ({ price: sub.items.data[0].price.id, quantity: sub.items.data[0].quantity, anchor: sub.billing_cycle_anchor,
  start: sub.items.data[0].current_period_start, end: sub.items.data[0].current_period_end, invoice: sub.latest_invoice, status: sub.status });

async function main() {
  const key = process.env.TEST_COMP_STRIPE_SECRET_KEY?.trim();
  assert(key?.startsWith('sk_test_'), 'A TEST competition key is required');
  const stripe = new Stripe(key, { apiVersion: '2026-01-28.clover' });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const account = unwrap(await db.from('Accounts').select('id,email').eq('id', ACCOUNT).single());
  assert.equal(account.email, EMAIL);
  const child = unwrap(await db.from('Children').select('id,firstName,lastName').eq('id', CHILD).eq('accountId', ACCOUNT).single());
  assert.equal(child.firstName, 'StripeTest'); assert.equal(child.lastName, 'Stripe');
  const bookings = unwrap(await db.from('Bookings').select('id,classId,status,stripeSubscriptionId,stripeCustomerId,bookedDurationMinutes,Classes(weekday)').eq('accountId', ACCOUNT).eq('childId', CHILD).eq('bookingType', 'competition').eq('status', 'active'));
  assert.equal(bookings.length, 2);
  const selected = bookings.find(b => b.Classes?.weekday === 'Monday');
  assert(selected && selected.bookedDurationMinutes === 180);
  assert(bookings.every(b => b.stripeSubscriptionId === selected.stripeSubscriptionId));
  const before = await stripe.subscriptions.retrieve(selected.stripeSubscriptionId);
  assert(!before.livemode); assert.equal(before.metadata.accountId, ACCOUNT); assert.equal(before.metadata.childId, CHILD);
  assert.equal(before.customer, selected.stripeCustomerId);
  assert.equal(before.status, 'active'); assert(!before.cancel_at && !before.cancel_at_period_end && !before.schedule);
  assert(!before.metadata.pendingBookingGroupId);
  if (process.argv.includes('--prepare-prices')) {
    const rows = unwrap(await db.from('CompetitionPricing').select('hoursPerWeek,monthlyPrice').in('hoursPerWeek', [2, 3]));
    const year = before.items.data[0].price.metadata.pricingYear;
    assert(year);
    const productId = typeof before.items.data[0].price.product === 'string' ? before.items.data[0].price.product : before.items.data[0].price.product.id;
    assert(!(await stripe.products.retrieve(productId)).livemode);
    for (const row of rows) {
      const matches = [];
      for await (const price of stripe.prices.list({ active: true, type: 'recurring', limit: 100 })) {
        assert(!price.livemode);
        if (price.metadata.bookingType === 'competition' && price.metadata.pricingYear === year && Number(price.metadata.hoursPerWeek) === Number(row.hoursPerWeek)) matches.push(price);
      }
      assert(matches.length <= 1, 'Ambiguous test pricing');
      if (!matches.length) await stripe.prices.create({ product: productId, currency: 'gbp', unit_amount: Math.round(Number(row.monthlyPrice) * 100), recurring: { interval: 'month' }, nickname: row.hoursPerWeek + ' hours ' + year + ' test',
        metadata: { bookingType: 'competition', hoursPerWeek: String(row.hoursPerWeek), pricingYear: year, fixture: 'eagle-class-cancellation-test-v1', accountId: ACCOUNT, childId: CHILD } }, { idempotencyKey: 'eagle-class-drop-price-' + year + '-' + row.hoursPerWeek });
    }
  }
  const origin = new URL(process.env.APP_URL || 'http://localhost:3000');
  assert(['localhost', '127.0.0.1'].includes(origin.hostname), 'Only localhost can be checked');
  const link = unwrap(await db.auth.admin.generateLink({ type: 'magiclink', email: EMAIL }));
  const jar = new Map();
  const auth = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: cookies => cookies.forEach(c => jar.set(c.name, c.value)) } });
  unwrap(await auth.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' }));
  const headers = () => ({ 'Content-Type': 'application/json', Origin: origin.origin, Cookie: [...jar].map(([name, value]) => name + '=' + value).join('; ') });
  const api = async body => {
    const response = await fetch(new URL('/api/account/class-cancellations', origin), { method: 'POST', headers: headers(), body: JSON.stringify(body) });
    const data = await response.json();
    assert(response.ok, data.error || 'Class cancellation request failed');
    return data;
  };
  const billing = async (suffix = '') => {
    const response = await fetch(new URL('/api/account/subscriptions' + suffix, origin), { headers: headers() });
    const data = await response.json(); assert(response.ok, data.error); return data.subscriptions;
  };
  try {
    const { preview } = await api({ action: 'preview', bookingId: selected.id });
    assert.equal(preview.remainingHours, 2); assert.equal(preview.currentMonthlyAmount, 12020); assert.equal(preview.newMonthlyAmount, 7035);
    assert(preview.effectiveAt >= preview.requestedAt + 30 * 86400);
    assert.equal(preview.remainingClasses.length, 1);
    console.log(JSON.stringify({ testOnly: true, previewVerified: true, currentMonthlyAmount: preview.currentMonthlyAmount, newMonthlyAmount: preview.newMonthlyAmount, remainingHours: preview.remainingHours }));
    if (process.argv.includes('--exercise')) {
      await api({ action: 'cancel', bookingId: selected.id, previewToken: preview.previewToken });
      const scheduled = await stripe.subscriptions.retrieve(before.id);
      assert(!scheduled.livemode); assert(scheduled.schedule); assert(!scheduled.cancel_at && !scheduled.cancel_at_period_end);
      assert.deepEqual(stable(scheduled), stable(before));
      const schedule = await stripe.subscriptionSchedules.retrieve(typeof scheduled.schedule === 'string' ? scheduled.schedule : scheduled.schedule.id);
      assert.equal(schedule.metadata.bookingId, selected.id); assert.equal(schedule.metadata.childId, CHILD);
      assert.equal(schedule.phases[1].start_date, preview.effectiveAt); assert.equal(schedule.phases[1].items[0].quantity, 1);
      const visible = (await billing()).find(sub => sub.classBookings?.some(b => b.bookingId === selected.id));
      assert.equal(visible.classCancellation.bookingId, selected.id); assert.equal(visible.classBookings.length, 2);
      assert.equal(visible.classCancellation.newMonthlyAmount, 7035); assert.equal(visible.monthlyAmount, 12020); assert.equal(visible.cancellation, null);
      const status = (await billing('?view=booking-status')).find(sub => sub.subscriptionId === before.id);
      assert.equal(status.cancellationScheduled, false); assert.equal(status.classCancellation.classId, selected.classId);
      const remaining = unwrap(await db.from('Bookings').select('id,status').eq('accountId', ACCOUNT).eq('childId', CHILD).eq('stripeSubscriptionId', before.id));
      assert(remaining.every(b => b.status === 'active'));
      await api({ action: 'undo', bookingId: selected.id });
      const restored = await stripe.subscriptions.retrieve(before.id);
      assert(!restored.schedule); assert.deepEqual(stable(restored), stable(before));
      assert.equal((await stripe.subscriptionSchedules.retrieve(schedule.id)).status, 'released');
      assert(!(await billing('?view=booking-status')).find(sub => sub.subscriptionId === before.id).classCancellation);
      console.log(JSON.stringify({ testOnly: true, schedulingVerified: true, undoVerified: true, currentPriceBillingDateAndInvoiceUnchanged: true, bookingsRetained: true }));
    }
    if (process.argv.includes('--phase-check')) {
      // Separate, tagged Stripe-only fixture: never replaces the user's bookings
      // or subscription. Confirms actual time-driven phase pricing in the sandbox.
      const clock = await stripe.testHelpers.testClocks.create({ frozen_time: Math.floor(Date.now() / 1000), name: 'Eagle class reduction phase check' });
      const customer = await stripe.customers.create({ test_clock: clock.id, name: 'Class reduction verification', metadata: { accountId: ACCOUNT, childId: CHILD, fixture: 'class-reduction-phase-check' } });
      const method = await stripe.paymentMethods.attach('pm_card_visa', { customer: customer.id });
      const fixture = await stripe.subscriptions.create({ customer: customer.id, default_payment_method: method.id, items: [{ price: before.items.data[0].price.id }], metadata: { fixture: 'class-reduction-phase-check' } });
      assert(!fixture.livemode); assert.equal(fixture.status, 'active');
      try {
        let target;
        for await (const price of stripe.prices.list({ active: true, type: 'recurring', limit: 100 })) if (price.metadata.bookingType === 'competition' && Number(price.metadata.hoursPerWeek) === 2 && price.unit_amount === 7035 && price.metadata.pricingYear === before.items.data[0].price.metadata.pricingYear) { assert(!target); target = price; }
        assert(target && !target.livemode);
        const phase = await stripe.subscriptionSchedules.create({ from_subscription: fixture.id });
        const boundary = fixture.items.data[0].current_period_end;
        await stripe.subscriptionSchedules.update(phase.id, { end_behavior: 'release', proration_behavior: 'none', metadata: { fixture: 'class-reduction-phase-check' }, phases: [
          { start_date: phase.current_phase.start_date, end_date: boundary, items: [{ price: fixture.items.data[0].price.id, quantity: 1 }], proration_behavior: 'none', billing_cycle_anchor: 'automatic' },
          { start_date: boundary, duration: { interval: 'month', interval_count: 1 }, items: [{ price: target.id, quantity: 1 }], proration_behavior: 'none', billing_cycle_anchor: 'automatic' },
        ] });
        await stripe.testHelpers.testClocks.advance(clock.id, { frozen_time: boundary + 60 });
        for (let count = 0; count < 60; count++) { const current = await stripe.testHelpers.testClocks.retrieve(clock.id); if (current.status === 'ready') break; await new Promise(resolve => setTimeout(resolve, 1000)); }
        const changed = await stripe.subscriptions.retrieve(fixture.id, { expand: ['latest_invoice'] });
        assert.equal(changed.items.data[0].price.id, target.id); assert.equal(changed.status, 'active'); assert(!changed.cancel_at);
        assert.equal(changed.billing_cycle_anchor, fixture.billing_cycle_anchor);
        assert.equal(changed.latest_invoice.amount_due, 7035);
        console.log(JSON.stringify({ testOnly: true, actualPhaseTransitionVerified: true, lowerRenewalInvoice: changed.latest_invoice.amount_due, originalBillingAnchorRetained: true }));
      } finally { await stripe.subscriptions.cancel(fixture.id, { invoice_now: false, prorate: false }); }
    }
  } finally { await auth.auth.signOut({ scope: 'local' }); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
