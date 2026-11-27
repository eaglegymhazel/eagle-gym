/*
 * Copy CompetitionPricing amounts into the competition Stripe TEST catalogue.
 * Read-only by default; --apply creates only missing matching recurring prices.
 * Never reads live Stripe or writes database price IDs / existing subscriptions.
 */
require("@next/env").loadEnvConfig(process.cwd());
const assert = require("node:assert/strict");
const Stripe = require("stripe");
const { createClient } = require("@supabase/supabase-js");
const ACCOUNT = "a1fb68e0-1b7f-4531-ac07-3bee2da1e42d";
const CHILD = "15bcc53a-dd63-48fa-bde5-8873816516a2";
const unwrap = result => { if (result.error) throw new Error(result.error.message); return result.data; };
async function main() {
  const key = process.env.TEST_COMP_STRIPE_SECRET_KEY?.trim();
  assert(key?.startsWith("sk_test_"), "TEST competition key required");
  const stripe = new Stripe(key, { apiVersion: "2026-01-28.clover" });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const now = new Date();
  const start = now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const year = process.env.COMPETITION_PRICING_YEAR?.trim() || [start, start + 1].map(value => String(value).slice(-2)).join("/");
  const rows = unwrap(await db.from("CompetitionPricing").select("hoursPerWeek,monthlyPrice").order("hoursPerWeek"));
  const tiers = rows.filter(row => Number(row.hoursPerWeek) > 0 && Number(row.monthlyPrice) > 0).map(row => ({ hours: Number(row.hoursPerWeek), pence: Math.round(Number(row.monthlyPrice) * 100) }));
  assert(tiers.length > 0);
  assert.equal(new Set(tiers.map(tier => tier.hours)).size, tiers.length, "Duplicate table tiers");
  for (const tier of tiers) assert(Number.isFinite(tier.hours) && Number.isSafeInteger(tier.pence) && tier.pence > 0, "Invalid pricing tier");
  const bookings = unwrap(await db.from("Bookings").select("stripeSubscriptionId").eq("accountId", ACCOUNT).eq("childId", CHILD).eq("bookingType", "competition").eq("status", "active"));
  const ids = new Set(bookings.map(row => row.stripeSubscriptionId));
  assert.equal(ids.size, 1); assert(!ids.has(null)); assert(bookings.length);
  const before = await stripe.subscriptions.retrieve(bookings[0].stripeSubscriptionId);
  assert(!before.livemode); assert.equal(before.metadata.accountId, ACCOUNT); assert.equal(before.metadata.childId, CHILD);
  const stable = sub => ({ items: sub.items.data.map(item => ({ id: item.id, price: item.price.id, quantity: item.quantity, start: item.current_period_start, end: item.current_period_end })), anchor: sub.billing_cycle_anchor, invoice: sub.latest_invoice, cancelAt: sub.cancel_at, cancelAtPeriodEnd: sub.cancel_at_period_end, status: sub.status, schedule: sub.schedule });
  const reference = before.items.data[0].price;
  assert.equal(reference.metadata.pricingYear, year, "Test subscription season differs from configured season");
  const product = await stripe.products.retrieve(typeof reference.product === "string" ? reference.product : reference.product.id);
  assert(!product.livemode); assert(!product.deleted);
  const list = async () => {
    const prices = [];
    for await (const price of stripe.prices.list({ active: true, type: "recurring", limit: 100 })) { assert(!price.livemode); prices.push(price); }
    return prices;
  };
  let prices = await list();
  // Match the application's strict resolver, including season and amount.
  const matches = (tier, catalogue) => catalogue.filter(price => price.currency === "gbp" && price.unit_amount === tier.pence &&
    price.recurring?.interval === "month" && price.recurring.interval_count === 1 && price.recurring.usage_type === "licensed" &&
    price.metadata.bookingType === "competition" && Number(price.metadata.hoursPerWeek) === tier.hours &&
    (price.metadata.pricingYear === year || price.nickname?.includes(year)));
  const missing = tiers.filter(tier => {
    const found = matches(tier, prices);
    assert(found.length <= 1, "Ambiguous test prices for " + tier.hours + " hours");
    return found.length === 0;
  });
  console.log(JSON.stringify({ mode: "TEST only", season: year, configuredTiers: tiers.length, alreadyMatched: tiers.length - missing.length, missing: missing.map(tier => ({ hours: tier.hours, monthlyGBP: tier.pence / 100 })), skippedNonBillableRows: rows.length - tiers.length }));
  if (!process.argv.includes("--apply")) return;
  for (const tier of missing) {
    const price = await stripe.prices.create({
      product: product.id, currency: "gbp", unit_amount: tier.pence, recurring: { interval: "month" },
      nickname: "Competition " + tier.hours + " hours " + year + " (test)",
      metadata: { bookingType: "competition", hoursPerWeek: String(tier.hours), pricingYear: year, fixture: "eagle-pricing-table-sync-v1", source: "CompetitionPricing" },
    }, { idempotencyKey: "eagle-test-competition-tier-" + year + "-" + tier.hours + "-" + tier.pence });
    assert(!price.livemode); assert.equal(price.unit_amount, tier.pence);
  }
  prices = await list();
  for (const tier of tiers) assert.equal(matches(tier, prices).length, 1, "Missing or ambiguous verified tier " + tier.hours);
  const after = await stripe.subscriptions.retrieve(before.id); assert(!after.livemode); assert.deepEqual(stable(after), stable(before));
  console.log(JSON.stringify({ verified: true, created: missing.length, matchingTiers: tiers.length, fourteenHoursGBP: tiers.find(tier => tier.hours === 14)?.pence / 100, existingSubscriptionUnchanged: true }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
