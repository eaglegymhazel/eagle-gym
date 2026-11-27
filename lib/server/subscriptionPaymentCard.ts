import 'server-only';
import type Stripe from 'stripe';

type CardSummary = { brand: string; last4: string; expiryMonth: number; expiryYear: number };
export type SubscriptionPaymentCard = { status: 'card'; card: CardSummary } | { status: 'none' | 'other' | 'unavailable' };

// Follow Stripe's billing default precedence rather than showing an arbitrary saved card.
export async function subscriptionPaymentCard(stripe: Stripe, subscription: Stripe.Subscription): Promise<SubscriptionPaymentCard> {
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
  const paymentMethod = async (value: string | Stripe.PaymentMethod): Promise<SubscriptionPaymentCard> => {
    const method = typeof value === 'string' ? await stripe.paymentMethods.retrieve(value) : value;
    const owner = typeof method.customer === 'string' ? method.customer : method.customer?.id;
    if (owner !== customerId) return { status: 'unavailable' };
    if (method.type !== 'card' || !method.card) return { status: 'other' };
    return { status: 'card', card: { brand: method.card.display_brand || method.card.brand, last4: method.card.last4, expiryMonth: method.card.exp_month, expiryYear: method.card.exp_year } };
  };
  const source = async (value: NonNullable<Stripe.Subscription['default_source']>): Promise<SubscriptionPaymentCard> => {
    const saved = typeof value === 'string' ? await stripe.customers.retrieveSource(customerId, value) : value;
    if ('deleted' in saved && saved.deleted) return { status: 'unavailable' };
    const card = saved.object === 'card' ? saved : saved.object === 'source' && saved.type === 'card' ? saved.card : null;
    if (!card?.last4 || !card.exp_month || !card.exp_year) return { status: 'other' };
    return { status: 'card', card: { brand: card.brand ?? 'Card', last4: card.last4, expiryMonth: card.exp_month, expiryYear: card.exp_year } };
  };
  try {
    if (subscription.default_payment_method) return await paymentMethod(subscription.default_payment_method);
    if (subscription.default_source) return await source(subscription.default_source);
    const customer = await stripe.customers.retrieve(customerId);
    if (customer.deleted) return { status: 'unavailable' };
    if (customer.invoice_settings.default_payment_method) return await paymentMethod(customer.invoice_settings.default_payment_method);
    if (customer.default_source) return await source(customer.default_source);
    return { status: 'none' };
  } catch { return { status: 'unavailable' }; }
}
