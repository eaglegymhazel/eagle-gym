"use client";

import { useState } from "react";
import { Copy } from "lucide-react";

const audiences = [
  { value: "all", label: "All Customers" },
  { value: "competition", label: "Competition Only" },
  { value: "recreational", label: "Recreational Only" },
] as const;

export default function ContactListsPanel() {
  const [selectedAudience, setSelectedAudience] = useState<(typeof audiences)[number]>(audiences[0]);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<{ emailList: string; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);

  async function copyEmailList() {
    if (!result) return;
    setCopyMessage(null);
    try {
      await navigator.clipboard.writeText(result.emailList);
      setCopyMessage("Email list copied.");
    } catch {
      setCopyMessage("Unable to copy automatically. Select the list and copy it manually.");
    }
  }

  async function generate(audience: (typeof audiences)[number]) {
    setSelectedAudience(audience);
    setIsLoading(true);
    setError(null);
    setResult(null);
    setCopyMessage(null);
    try {
      const response = await fetch(`/api/admin/contact-lists?audience=${audience.value}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Unable to generate the email list.");
      setResult(payload);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to generate the email list.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="space-y-4" aria-busy={isLoading}>
      <p className="text-sm leading-6 text-[#6f6384]">
        Generate a comma-separated list of account email addresses for active accounts. Each email address will only appear once.
        {" "}Accounts with active competition and recreational bookings appear in both filtered lists.
      </p>
      <div className="flex flex-wrap gap-3">
      {audiences.map((audience) => (
      <button
        key={audience.value}
        type="button"
        onClick={() => generate(audience)}
        disabled={isLoading}
        className="rounded-xl bg-[#6e2ac0] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#5c23a1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6e2ac0]/40 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
      >
        {audience.label}
      </button>
      ))}
      </div>
      <div role="status" aria-live="polite" className="text-sm text-[#6f6384]">
        {isLoading ? "Generating email list…" : null}
        {result ? (result.count === 0 ? "No email addresses found for active accounts." : `${result.count} unique email ${result.count === 1 ? "address" : "addresses"}. Use Copy to copy the entire list.`) : null}
      </div>
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      {result && result.count > 0 ? (
        <div>
          <label htmlFor="active-account-email-list" className="mb-2 block text-sm font-semibold text-[#2a203c]">{selectedAudience.label} email list</label>
          <textarea
            id="active-account-email-list"
            readOnly
            value={result.emailList}
            onFocus={(event) => event.currentTarget.select()}
            onClick={(event) => event.currentTarget.select()}
            rows={8}
            className="w-full rounded-xl border border-[#e6e0ee] p-3 text-sm text-[#2a203c] focus:outline-none focus:ring-2 focus:ring-[#6e2ac0]/40"
          />
          <button
            type="button"
            onClick={copyEmailList}
            className="mt-3 inline-flex items-center gap-2 rounded-xl border border-[#e6e0ee] px-4 py-2 text-sm font-semibold text-[#6e2ac0] transition hover:bg-[#faf7ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6e2ac0]/40 focus-visible:ring-offset-2"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy
          </button>
          <p role="status" aria-live="polite" className="mt-2 text-sm text-[#6f6384]">
            {copyMessage}
          </p>
        </div>
      ) : null}
    </div>
  );
}
