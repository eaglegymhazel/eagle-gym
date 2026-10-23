import "server-only";

import { supabaseAdmin } from "@/lib/admin";

const PAGE_SIZE = 1000;
const CHUNK_SIZE = 250;

export type ContactListAudience = "all" | "competition" | "recreational";

export async function generateActiveAccountEmailList(audience: ContactListAudience = "all") {
  const childIds = new Set<string>();
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabaseAdmin
      .from("Bookings")
      .select("id,childId")
      .eq("status", "active");
    if (audience !== "all") query = query.eq("bookingType", audience);
    const { data, error } = await query
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      if (row.childId != null) childIds.add(String(row.childId));
    }
    if ((data ?? []).length < PAGE_SIZE) break;
  }

  const accountIds = new Set<string>();
  const children = [...childIds];
  for (let index = 0; index < children.length; index += CHUNK_SIZE) {
    const { data, error } = await supabaseAdmin
      .from("Children")
      .select("id,accountId")
      .in("id", children.slice(index, index + CHUNK_SIZE));
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      if (row.accountId != null) accountIds.add(String(row.accountId));
    }
  }

  const emails = new Map<string, string>();
  const accounts = [...accountIds];
  for (let index = 0; index < accounts.length; index += CHUNK_SIZE) {
    const { data, error } = await supabaseAdmin
      .from("Accounts")
      .select("id,email")
      .in("id", accounts.slice(index, index + CHUNK_SIZE));
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      const email = row.email?.trim();
      if (email) emails.set(email.toLowerCase(), email);
    }
  }

  const sortedEmails = [...emails.values()].sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase(), "en")
  );
  return { emailList: sortedEmails.join(", "), count: sortedEmails.length };
}
