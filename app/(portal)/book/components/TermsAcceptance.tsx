"use client";

import { useState } from "react";
import AccountDialog from "@/components/AccountDialog";
import dialogStyles from "@/components/subscriptionManagement.module.css";
import { CalendarDays } from "lucide-react";

type TermsSection = {
  title: string;
  body: string;
  tone?: "default" | "warning";
};

type TermsAcceptanceProps = {
  accepted: boolean;
  onAccept: () => void;
  title?: string;
  intro?: string;
  warningText?: string | null;
  sections?: TermsSection[];
  acceptLabel?: string;
};

const defaultSections: TermsSection[] = [
  {
    title: "Membership and payments",
    body:
      "Monthly fees are spread across the full year, including holiday breaks, to keep payments simple and consistent. Payments continue during holiday periods.",
  },
  {
    title: "Annual fee review",
    body:
      "An annual club fee review takes place each May. Fees may increase at that time to reflect rising operational and running costs.",
    tone: "warning",
  },
  {
    title: "Gym Holiday Dates",
    body:
      "The gym is closed and there are no classes on these dates: 2025/2026 winter break Dec 23 - Jan 4, spring break Apr 6 - Apr 19, summer break Jun 29 - Aug 10. 2026/2027 winter break Dec 21 - Jan 4, spring break Apr 5 - Apr 18, summer break Jun 27 - Aug 8.",
  },
];

const gymHolidayDates = [
  {
    year: "2026/2027",
    breaks: [
      { name: "Spring holiday", dates: "5 Apr - 18 Apr" },
      { name: "Summer holiday", dates: "27 Jun - 8 Aug" },
      { name: "Winter holiday", dates: "21 Dec - 4 Jan" },
    ],
  },
];

function GymHolidaySchedule() {
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-[#2E2A33]">
        The gym is closed and no classes take place during these dates.
      </p>
      <div>
        {gymHolidayDates.map((holidayYear) => (
          <div
            key={holidayYear.year}
            className="overflow-hidden rounded-xl border border-[#ded2ef] bg-white"
          >
            <div className="flex items-center gap-2 bg-[#f1eafb] px-3.5 py-2.5 text-[#522497]">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              <p className="text-sm font-black">Membership year {holidayYear.year}</p>
            </div>
            <dl className="divide-y divide-[#eee7f6] px-3.5">
              {holidayYear.breaks.map((holiday) => (
                <div
                  key={holiday.name}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <dt className="text-xs font-semibold text-[#5c506c]">
                    {holiday.name}
                  </dt>
                  <dd className="text-right text-sm font-black text-[#2a0c4f]">
                    {holiday.dates}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MembershipPolicyContent({ warningText = "At least 30 days' notice is required to end a membership. Your membership ends after the full paid monthly period that covers this notice. Your child's place remains booked and they can continue attending until the membership ends.", sections = defaultSections, presentation = 'modal' }: { warningText?: string | null; sections?: TermsSection[]; presentation?: 'modal' | 'page' }) {
  if (presentation === 'page') return (
    <div className="px-5 py-6 sm:px-8 sm:py-8">
      {warningText && <section aria-labelledby="notice-period-heading" className="rounded-2xl border border-[#dfd2ee] bg-[#f6f1fb] p-5 sm:p-6">
        <div className="mb-3 flex items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e9ddf5] text-[#704197]"><CalendarDays size={20} aria-hidden="true" /></span><h2 id="notice-period-heading" className="text-lg font-semibold tracking-tight text-[#392747]">Your notice period</h2></div>
        <p className="text-sm leading-7 text-[#594568]">{warningText}</p>
      </section>}
      <div className="mt-3 divide-y divide-[#eee7f4]">
        {sections.map(section => <section key={section.title} className="py-6 sm:py-7">
          <h2 className="mb-3 text-base font-semibold tracking-tight text-[#392747]">{section.title === 'Gym Holiday Dates' ? 'Holiday dates' : section.title}</h2>
          {sections === defaultSections && section.title === 'Gym Holiday Dates' ? <GymHolidaySchedule /> : <p className="whitespace-pre-line text-sm leading-7 text-[#655470]">{section.body}</p>}
        </section>)}
      </div>
    </div>
  );
  return (
            <div className="space-y-6 px-5 py-5 sm:px-7 sm:py-6">
              {warningText ? (
                <p className="rounded-2xl border border-[#f3d3da] bg-[#fff4f6] px-4 py-3 text-center text-sm font-semibold text-[#8b1f35]">
                  {warningText}
                </p>
              ) : null}

              {sections.map((section) => {
                const warning = section.tone === "warning";
                return (
                  <section
                    key={section.title}
                    className={[
                      "space-y-3 rounded-2xl px-4 py-4",
                      warning
                        ? "border border-[#efe1bf] bg-[#fff9e8]"
                        : "border border-[#ece3f7] bg-[#faf8fd]",
                    ].join(" ")}
                  >
                    <h4
                      className={[
                        "text-base font-black tracking-tight",
                        warning ? "text-[#5f4710]" : "text-[#1f1a25]",
                      ].join(" ")}
                    >
                      {section.title}
                    </h4>
                    {sections === defaultSections &&
                    section.title === "Gym Holiday Dates" ? (
                      <GymHolidaySchedule />
                    ) : (
                      <p
                        className={[
                          "whitespace-pre-line text-sm leading-relaxed",
                          warning ? "text-[#6e5110]" : "text-[#2E2A33]",
                        ].join(" ")}
                      >
                        {section.body}
                      </p>
                    )}
                  </section>
                );
              })}
            </div>
  );
}

export default function TermsAcceptance({
  accepted,
  onAccept,
  title = "Subscription Cancellation Policy",
  intro = "Please review the key membership terms below before confirming your booking.",
  warningText =
    "At least 30 days' notice is required to end a membership. Your membership ends after the full paid monthly period that covers this notice. Your child's place remains booked and they can continue attending until the membership ends.",
  sections = defaultSections,
  acceptLabel = "I agree to the terms",
}: TermsAcceptanceProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <div className="px-0.5 pt-1 text-xs text-[#4f4265]">
        <p>
          By booking, you agree to our{" "}
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="cursor-pointer font-semibold text-[#6c35c3] underline underline-offset-2 hover:text-[#5b2ca7]"
          >
            terms and conditions
          </button>
          .
        </p>
        <label
          className="mt-2 inline-flex cursor-not-allowed items-center gap-2 text-sm text-[#2E2A33]"
          title="To agree, open terms and click 'I accept'."
        >
          <input
            type="checkbox"
            checked={accepted}
            readOnly
            disabled
            className="h-4 w-4 cursor-not-allowed rounded border border-[#cfbfeb] text-[#6c35c3] disabled:opacity-100"
          />
          <span>{acceptLabel}</span>
        </label>
        {!accepted ? (
          <p className="mt-1 text-[11px] text-[#6a5a86]">
            Open the terms and click <span className="font-semibold">I accept terms</span> to
            continue.
          </p>
        ) : null}
      </div>

      <AccountDialog open={isOpen} onOpenChange={setIsOpen} title={title} description={intro} className={dialogStyles.termsDialog}>
        <MembershipPolicyContent warningText={warningText} sections={sections} />
            <div className="border-t border-[#ece3f7] px-5 py-4 sm:px-7">
              <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full border border-[#d7c9ef] bg-white px-5 text-sm font-semibold text-[#5f4a82] transition hover:bg-[#faf6ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6c35c3]/30"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  onAccept();
                  setIsOpen(false);
                }}
                className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#6c35c3] px-6 text-sm font-semibold text-white shadow-[0_12px_24px_-12px_rgba(69,34,124,0.78)] transition hover:bg-[#5b2ca7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6c35c3]/35"
              >
                I accept terms
              </button>
              </div>
            </div>
      </AccountDialog>
    </>
  );
}
