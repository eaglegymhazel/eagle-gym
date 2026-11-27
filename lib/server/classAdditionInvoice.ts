import "server-only";
import type Stripe from "stripe";

// Keep Stripe's atomic subscription update / error_if_incomplete behavior.
// Offset its native time-based proration so the invoice equals the club's
// four-occurrence amount, without altering the recurring price or anchor.
export async function previewClassAdditionInvoice(stripe: Stripe, subscription: Stripe.Subscription, items: Stripe.InvoiceCreatePreviewParams.SubscriptionDetails.Item[], at: number, amount: number) {
  const details: Stripe.InvoiceCreatePreviewParams.SubscriptionDetails = { items, proration_behavior: "always_invoice", proration_date: at };
  const native = await stripe.invoices.createPreview({ subscription: subscription.id, subscription_details: details });
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(native.total) || native.lines.has_more || native.amount_due < 0 || native.currency !== subscription.currency ||
      native.starting_balance != null && native.starting_balance !== 0) throw new Error("The payment needs a billing review.");
  // Stripe floors amount_due at zero for a credit invoice. Offset the signed
  // invoice total, including a negative native proration, rather than that floor.
  // This matters after a plan reduction without proration in the same period.
  const adjustment = amount - native.total;
  const invoice = adjustment === 0 ? native : await stripe.invoices.createPreview({
    subscription: subscription.id, subscription_details: details,
    invoice_items: [{ amount: adjustment, currency: native.currency, description: "Four-class joining adjustment" }],
  });
  if (invoice.lines.has_more || invoice.amount_due !== amount || invoice.total !== amount ||
      invoice.ending_balance != null && invoice.ending_balance !== 0) throw new Error("The class joining payment could not be verified.");
  const product = subscription.items.data[0].price.product;
  const invoiceItems: Stripe.SubscriptionUpdateParams.AddInvoiceItem[] = adjustment === 0 ? [] : [{
    price_data: { currency: invoice.currency, product: typeof product === "string" ? product : product.id, unit_amount: adjustment },
    quantity: 1, metadata: { purpose: "four-class-joining-adjustment" },
    period: { start: { type: "timestamp", timestamp: at }, end: { type: "timestamp", timestamp: subscription.items.data[0].current_period_end } },
  }];
  return { invoiceItems, amount: invoice.amount_due, currency: invoice.currency };
}
