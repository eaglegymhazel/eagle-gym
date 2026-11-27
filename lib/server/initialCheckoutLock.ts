import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/admin";
import { releaseBillingOperation } from "./subscriptionManagement";

// A child/programme lock spans the complete initial-checkout request, including
// active-booking checks and session creation. Subscription locks cannot serve
// this purpose because the first subscription does not exist yet.
export async function claimInitialCheckout(accountId: string, childId: string, programme: "competition" | "recreational") {
  const id = "initial-checkout:" + programme + ":" + childId;
  const token = randomUUID();
  const { error } = await supabaseAdmin.from("BillingOperationLocks").insert({ subscription_id: id, account_id: accountId, token, active: true });
  if (error) {
    if (error.code !== "23505") throw new Error("Unable to reserve checkout. Please try again.");
    const { data, error: updateError } = await supabaseAdmin.from("BillingOperationLocks").update({ token, active: true, updated_at: new Date().toISOString() })
      .eq("subscription_id", id).eq("account_id", accountId).eq("active", false).select("subscription_id");
    if (updateError || data?.length !== 1) throw new Error("A checkout is already being prepared or checked for this child. Please return to your existing checkout or contact the club.");
  }
  return { id, token };
}

export async function releaseInitialCheckout(lock: { id: string; token: string }) {
  await releaseBillingOperation(lock.id, lock.token);
}
