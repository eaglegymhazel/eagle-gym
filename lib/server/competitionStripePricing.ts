import 'server-only';
import Stripe from 'stripe';
import type { CompetitionPricingRow } from '@/lib/server/classes';
const now = new Date();
const seasonStart = now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
export const CURRENT_COMPETITION_PRICE_YEAR = process.env.COMPETITION_PRICING_YEAR?.trim() || [seasonStart, seasonStart + 1].map(year => String(year).slice(-2)).join('/');
export function getCompetitionStripeSecretKey(): string | null {
  const production = process.env.NODE_ENV === 'production';
  const key = (production ? process.env.LIVE_COMP_STRIPE_SECRET_KEY : process.env.TEST_COMP_STRIPE_SECRET_KEY)?.trim();
  return key && key.startsWith(production ? 'sk_live_' : 'sk_test_') ? key : null;
}
export async function getCompetitionStripePriceId({ stripe, pricingRow }: { stripe: Stripe; pricingRow: CompetitionPricingRow }): Promise<string | null> {
  const hours = Number(pricingRow.hoursPerWeek);
  const monthly = Number(pricingRow.monthlyPrice);
  if (!Number.isFinite(hours) || hours <= 0 || !Number.isFinite(monthly) || monthly <= 0) return null;
  const valid = (price: Stripe.Price) => price.active && price.currency === 'gbp' && price.recurring?.interval === 'month' && price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed' && price.unit_amount === Math.round(monthly * 100) && (price.metadata.pricingYear === CURRENT_COMPETITION_PRICE_YEAR || price.nickname?.includes(CURRENT_COMPETITION_PRICE_YEAR) === true);
  if (process.env.NODE_ENV === 'production') {
    const id = pricingRow.stripePriceId?.trim();
    if (!id) return null;
    const price = await stripe.prices.retrieve(id);
    return price.livemode && valid(price) ? price.id : null;
  }
  // Preconfigured test prices only: previews must never create Stripe objects or
  // need a live key. Reject ambiguous or obsolete prices.
  const matches: Stripe.Price[] = [];
  for await (const price of stripe.prices.list({ active: true, type: 'recurring', limit: 100 })) {
    if (!price.livemode && valid(price) && Number(price.metadata.hoursPerWeek) === hours && price.metadata.bookingType === 'competition') matches.push(price);
  }
  return matches.length === 1 ? matches[0].id : null;
}
