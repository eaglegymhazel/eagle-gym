import 'server-only';
import Stripe from 'stripe';
import { cache } from 'react';
import { DISPLAY_CLASS_STRIPE_PRICE_ID, DISPLAY_CLASS_MONTHLY_PRICE, isDisplayClass } from '@/lib/recreationalClassPricing';
import type { RecreationalClassRow } from './classes';

export function recreationalStripe() {
  const mode = process.env.NODE_ENV === 'production' ? 'LIVE' : 'TEST';
  const key = process.env[`${mode}_REC_STRIPE_SECRET_KEY`]?.trim();
  if (!key?.startsWith(mode === 'TEST' ? 'sk_test_' : 'sk_live_')) throw new Error('Recreational billing is unavailable. Please contact the club.');
  return new Stripe(key, { apiVersion: '2026-01-28.clover' });
}

export const recreationalPrice = cache(async (tier: 'standard' | 'preschool' | 'display', fallbackMonthlyAmount: number): Promise<Stripe.Price | null> => {
  const production = process.env.NODE_ENV === 'production';
  const mode = production ? 'LIVE' : 'TEST';
  const stripe = recreationalStripe();
  const configured = process.env[`${mode}_REC_STRIPE_${tier.toUpperCase()}_PRICE_ID`]?.trim()
    || (tier === 'standard' && !production ? process.env.TEST_REC_STRIPE_PRICE_ID?.trim() : null)
    || (tier === 'display' && production ? DISPLAY_CLASS_STRIPE_PRICE_ID : null);
  const valid = (price: Stripe.Price) => price.livemode === production && price.active && price.currency === 'gbp' && price.unit_amount != null && price.billing_scheme === 'per_unit' && price.recurring?.interval === 'month' && price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed';
  if (configured) {
    const price = await stripe.prices.retrieve(configured);
    return valid(price) ? price : null;
  }
  // Missing production configuration must never silently choose another price.
  if (production || !Number.isFinite(fallbackMonthlyAmount) || fallbackMonthlyAmount <= 0) return null;
  const matches: Stripe.Price[] = [];
  for await (const price of stripe.prices.list({ active: true, type: 'recurring', limit: 100 })) {
    if (valid(price) && price.unit_amount === Math.round(fallbackMonthlyAmount * 100)) matches.push(price);
  }
  return matches.length === 1 ? matches[0] : null;
});

export function recreationalTier(row: { minAge: number | string | null; maxAge: number | string | null }, display: boolean) {
  return display ? 'display' : Number(row.minAge) === 1.5 && Number(row.maxAge) === 3 ? 'preschool' : 'standard';
}

export async function recreationalDisplayPrices(rows: RecreationalClassRow[]) {
  return new Map(await Promise.all(rows.map(async row => {
    const display = isDisplayClass(row);
    try {
      const price = await recreationalPrice(recreationalTier(row, display), display ? DISPLAY_CLASS_MONTHLY_PRICE : Number(row.price));
      return [row.id, price?.unit_amount != null ? price.unit_amount / 100 : null] as const;
    } catch { return [row.id, null] as const; }
  })));
}
