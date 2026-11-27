import "server-only";
import type Stripe from "stripe";
import { supabaseAdmin } from "@/lib/admin";
import { revalidateTag } from "next/cache";

// Only a signed Stripe expiry event (or a verified expired session on resume)
// may free an unpaid checkout's capacity. A late paid webhook must retain its
// reservation, even if another customer starts a checkout after its time limit.
export async function expireClassCheckout(session: Stripe.Checkout.Session) {
  if (session.status !== "expired" || session.mode !== "subscription" ||
      !["competition", "recreational"].includes(session.metadata?.bookingType ?? "")) return;
  const { bookingGroupId, accountId, childId, bookingType } = session.metadata ?? {};
  const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
  if (!bookingGroupId || !accountId || !childId || !customerId) throw new Error("Expired checkout context missing");
  const { data: group, error } = await supabaseAdmin.from("ClassBookingGroups")
    .select("id,status").eq("id", bookingGroupId).eq("accountId", accountId).eq("childId", childId)
    .eq("bookingType", bookingType).eq("stripeCheckoutSessionId", session.id).eq("stripeCustomerId", customerId).maybeSingle();
  if (error) throw new Error("Unable to verify expired checkout");
  if (!group || group.status !== "pending") return;
  const now = new Date().toISOString();
  const { error: itemError } = await supabaseAdmin.from("ClassBookingGroupItems").update({ status: "expired", updated_at: now }).eq("bookingGroupId", group.id).eq("status", "pending");
  if (itemError) throw new Error("Unable to release expired checkout places");
  const { error: groupError } = await supabaseAdmin.from("ClassBookingGroups").update({ status: "expired", updated_at: now }).eq("id", group.id).eq("status", "pending");
  if (groupError) throw new Error("Unable to expire checkout");
  revalidateTag("class-schedules", { expire: 0 });
}
