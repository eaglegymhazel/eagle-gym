"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, CalendarDays, Clock3, LoaderCircle, LockKeyhole, Trash2, UserRound } from "lucide-react";
import { formatClassTimeRange } from "@/lib/classDisplay";
import BookingProgress from "./BookingProgress";
import TermsAcceptance from "./TermsAcceptance";
import styles from "./bookingReview.module.css";

type ClassItem = { firstClassAt?: number; id: string; label: string; weekday: string; startTime: string; endTime: string; durationMinutes: number | null; availability: string; unavailable: boolean; lowAvailability: boolean };
type PriceLine = { label: string; detail?: string; amount: number };
export type BookingAddition = {
  currentHours?: number; newHours?: number;
  existingClasses: { label: string; detail?: string }[]; currentMonthly: number | null; dueNow: number | null; renewalDate: string | null; currency?: string; error?: string; loading: boolean; onRefresh: () => void; requiresTerms: boolean;
};
type Props = {
  addition?: BookingAddition;
  programme: "competition" | "recreational"; childName: string; backHref: string;
  items: ClassItem[]; monthlyTotal: number | null; priceLines: PriceLine[];
  totalHours: number; errors: string[]; checkoutError: string | null;
  accepted: boolean; onAccept: () => void; onRemove: (id: string) => void;
  onContinue: () => void; submitting: boolean; canContinue: boolean;
};
const money = (amount: number, currency = "GBP") => new Intl.NumberFormat("en-GB", { style: "currency", currency: currency.toUpperCase() }).format(amount);
const hours = (minutes: number) => Number((minutes / 60).toFixed(2)) + (minutes === 60 ? " hour" : " hours");

export default function BookingReview({ programme, childName, backHref, items, monthlyTotal, priceLines, totalHours, errors, checkoutError, accepted, onAccept, onRemove, onContinue, submitting, canContinue, addition }: Props) {
  const currency = addition?.currency ?? "GBP";
  const placeholder = (date = false) => <span aria-hidden="true" className={`${styles.priceSkeleton} ${date ? styles.dateSkeleton : ''}`} />;
  const amount = (value: number | null) => value == null ? addition?.loading ? placeholder() : "Unavailable" : money(value, currency);
  const needsTerms = !addition || addition.requiresTerms;
  return <section className={styles.page} data-programme={programme}>
    <div className={styles.container}>
      <Link href={backHref} className={styles.back}><ArrowLeft size={16} aria-hidden="true" />Back to class selection</Link>
      <header className={styles.header}>
        <div><p className={styles.eyebrow}>{programme === "competition" ? "Competition gymnastics" : "Recreational gymnastics"}</p><h1>{addition ? "Review your added classes" : "Review your booking"}</h1><p className={styles.intro}>{addition ? "Check your additional classes, the amount due now and your new monthly payment." : "Check your weekly classes and monthly price before continuing to payment."}</p></div>
        <div className={styles.child}><span><UserRound size={21} aria-hidden="true" /></span><div><small>Booking for</small><strong>{childName || "Your child"}</strong></div></div>
      </header>
      <BookingProgress step={3} />
      {addition?.loading && <span role="status" className={styles.srOnly}>Loading your subscription prices.</span>}
      {(errors.length > 0 || checkoutError) && <div className={styles.error} role="alert"><strong>Before you continue</strong><ul>{errors.map(error => <li key={error}>{error}</li>)}{checkoutError && <li>{checkoutError}</li>}</ul></div>}
      <div className={styles.layout}>
        <section aria-labelledby="selected-classes-heading" className={styles.classes}>
          {addition && <section className={styles.existing} aria-labelledby="existing-classes-heading"><div className={styles.sectionHeading}><h2 id="existing-classes-heading">Your current classes</h2><span>Staying booked</span></div>{addition.existingClasses.length ? <ul>{addition.existingClasses.map((item,index) => <li key={index}><CalendarDays size={17} aria-hidden="true" /><div><strong>{item.label}</strong>{item.detail && <span>{item.detail}</span>}</div></li>)}</ul> : <p>{addition.loading ? "Loading your current classes..." : "Your existing classes stay booked."}</p>}</section>}
          <div className={styles.sectionHeading}><h2 id="selected-classes-heading">{addition ? "Classes you are adding" : "Your weekly classes"}</h2><span>{items.length} {items.length === 1 ? "class" : "classes"} selected</span></div>
          {items.length === 0 && <div className={styles.empty}><CalendarDays size={25} aria-hidden="true" /><h3>No classes selected</h3><p>Return to class selection to choose your weekly classes.</p><Link href={backHref}>Choose classes<ArrowRight size={16} aria-hidden="true" /></Link></div>}
          {items.map(item => <article key={item.id} className={styles.classCard}>
            <div className={styles.classMain}><span className={styles.calendar}><CalendarDays size={23} aria-hidden="true" /></span><div><p className={styles.classLabel}>{item.label}</p><h3>{item.weekday}</h3><p className={styles.time}>{formatClassTimeRange(item.startTime, item.endTime) || "Time to be confirmed"}</p>{item.firstClassAt != null && <div className={styles.nextClass}><CalendarDays size={17} aria-hidden="true" /><div><span>Next class</span><strong><time dateTime={new Date(item.firstClassAt * 1000).toISOString()}>{new Date(item.firstClassAt * 1000).toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long", year: "numeric" })}</time></strong><small>{formatClassTimeRange(item.startTime, item.endTime)}</small></div></div>}</div><button type="button" className={styles.remove} onClick={() => onRemove(item.id)} disabled={submitting} aria-label={"Remove " + item.weekday + " " + item.label}><Trash2 size={15} aria-hidden="true" /><span>Remove</span></button></div>
            <div className={styles.classMeta}><span><Clock3 size={15} aria-hidden="true" />{item.durationMinutes && item.durationMinutes > 0 ? hours(item.durationMinutes) : "Duration to be confirmed"}</span><span className={styles.availability} data-tone={item.unavailable ? "unavailable" : item.lowAvailability ? "low" : "available"}>{item.availability}</span></div>
          </article>)}
          <p className={styles.editHint}>Need a different day or time? <Link href={backHref}>Change your class selection</Link></p>
        </section>
        <aside className={styles.summary} aria-labelledby="booking-summary-heading" aria-busy={!!addition?.loading || submitting}>
          <div className={styles.summaryHeading}><h2 id="booking-summary-heading">{addition ? "Your updated subscription" : "Your booking summary"}</h2><p>{programme === "competition" ? "Competition" : "Recreational"} gymnastics</p></div>
          <div className={styles.total}><span>{addition ? "New monthly total" : "Total per month"}</span><p><strong>{amount(monthlyTotal)}</strong>{monthlyTotal != null && <span>/ month</span>}</p><small>{addition ? "Adding " : ""}{items.length} {items.length === 1 ? "class" : "classes"} · {Number(totalHours.toFixed(2))} {totalHours === 1 ? "hour" : "hours"} per week{addition ? " added" : ""}</small></div>
          <div className={styles.summaryBody}>
            {priceLines.length > 0 && <dl className={styles.breakdown}>{priceLines.map((line,index) => <div key={index}><dt>{line.label}{line.detail && <small>{line.detail}</small>}</dt><dd>{money(line.amount, currency)}</dd></div>)}</dl>}
            {addition && <div className={styles.changeDetails}>
              <dl className={styles.comparison} aria-label="Subscription changes">
                {addition.currentHours != null && <div><dt>Current weekly hours</dt><dd>{addition.currentHours} hours</dd></div>}
                {addition.newHours != null && <div><dt>New weekly hours</dt><dd>{addition.newHours} hours</dd></div>}
                <div><dt>Current monthly price</dt><dd>{amount(addition.currentMonthly)}</dd></div>
              </dl>
              <dl><div className={styles.dueNow}><dt>Due now<small>One-off payment until your next billing date</small></dt><dd>{amount(addition.dueNow)}</dd></div><div><dt>Next payment<small>Your billing date stays the same</small></dt><dd>{addition.renewalDate ?? (addition.loading ? placeholder(true) : "Unavailable")}</dd></div></dl>
              <p className={styles.prorationExplanation}>This one-off payment covers your additional classes until your next billing date. After that, your new monthly price applies.</p>
              <details className={styles.calculationDetails}><summary>How is this calculated?</summary><p>We use a four-week basis for the initial payment. Each weekly class date remaining before your next billing date represents a quarter of the additional monthly cost, up to the full monthly amount.</p></details>
              {addition.error && <p className={styles.previewError} role="alert">{addition.error}</p>}
              {addition.error && <button type="button" className={styles.refresh} onClick={addition.onRefresh} disabled={submitting || addition.loading}>Try again</button>}
            </div>}
            {needsTerms && <div className={styles.terms}><h3>Before you book</h3><TermsAcceptance accepted={accepted} onAccept={onAccept} /></div>}
            <button type="button" className={styles.continue} onClick={onContinue} aria-busy={submitting} disabled={!canContinue || (needsTerms && !accepted) || submitting || monthlyTotal == null || (!!addition && addition.dueNow == null)}>{submitting ? addition ? 'Confirming your classes…' : 'Continuing…' : addition ? addition.dueNow == null ? "Add classes" : addition.dueNow === 0 ? "Confirm and add classes" : "Pay " + money(addition.dueNow, currency) + " and add classes" : "Continue to payment"}{submitting ? <LoaderCircle size={18} className={styles.spin} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}</button>
            {submitting && addition ? <div role="status" aria-live="polite" className={styles.processingNotice}><strong>We’re confirming your booking</strong><p>{addition.dueNow != null && addition.dueNow > 0 ? 'We’re checking your classes and processing payment using your saved card. ' : 'We’re checking and saving your additional classes. '}Please keep this page open. You’ll see a confirmation when it’s finished.</p></div> : <p className={styles.secure}><LockKeyhole size={14} aria-hidden="true" />{addition && addition.dueNow != null && addition.dueNow > 0 ? 'Payment uses the card saved on your subscription' : 'Payment handled securely by Stripe'}</p>}
          </div>
        </aside>
      </div>
    </div>
  </section>;
}
