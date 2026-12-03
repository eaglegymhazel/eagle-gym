'use client';
import { CANCELLATION_POLICY_HEADING, CANCELLATION_POLICY_PARAGRAPHS } from '@/lib/membershipPolicy';
import { useCallback, useEffect, useRef, useState } from 'react';
import ChildBookingSections from './ChildBookingSections';
import AccountDialog from './AccountDialog';
import OutstandingPaymentNotice from './OutstandingPaymentNotice';
import { useAccountBillingCache } from './AccountBillingCache';
import type { SubscriptionPaymentCard } from '@/lib/server/subscriptionPaymentCard';
import type { ClassCancellationDetails, ClassCancellationPreview } from '@/lib/classCancellationTypes';
import styles from './subscriptionManagement.module.css';
import programmeStyles from './programmeCards.module.css';
import { CalendarDays, CreditCard, ChevronDown, CheckCircle2 } from 'lucide-react';

type Cancellation = { requestedAt: number; effectiveAt: number; lastAccessAt: number; payments: { date: number; amount: number }[]; currency: string; scheduled: boolean; subscriptionStatus: string };
type BookingClass = { bookingId: string; classId: string; label: string };
type Subscription = { paymentCard?: SubscriptionPaymentCard; bookingId: string; programme: string; students: string[]; children?: { id: string; name: string }[]; classes: string[]; classBookings?: BookingClass[]; classCancellation?: ClassCancellationDetails | null; hours: number; cancellation?: Cancellation | null; cancellationError?: string | null; error?: string; previewToken?: string | null; canWithdraw?: boolean; currency?: string; subscriptionStatus?: string; monthlyAmount?: number | null; nextRenewal?: number | null; lastPayment?: { amount: number; date: number | null } | null; pendingChange?: boolean };
const date = (timestamp: number) => new Date(timestamp * 1000).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric' });
const cardBrand = (brand: string) => ({ visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', american_express: 'American Express', discover: 'Discover', diners: 'Diners Club', jcb: 'JCB', unionpay: 'UnionPay' }[brand.toLowerCase()] ?? brand.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase()));
const money = (amount: number, currency: string) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amount / 100);
type BillingSnapshot = { subscriptions: Subscription[]; cardState: string | null };
function billingUrl() {
  const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  const verification = new URLSearchParams();
  for (const key of ['booking', 'session']) { const value = params.get(key); if (value) verification.set(key, value); }
  return '/api/account/subscriptions?' + verification;
}

function CancellationSummary({ cancellation: c }: { cancellation: Cancellation }) {
  return <dl className={styles.summary}>
    <div><dt>Request date</dt><dd>{date(c.requestedAt)}</dd></div>
    {c.payments.length ? c.payments.map((p, i) => <div key={p.date}><dt>{i === c.payments.length - 1 ? 'Final payment' : 'Remaining payment'}</dt><dd>{money(p.amount, c.currency)} on {date(p.date)}</dd></div>) : <div><dt>Remaining payments</dt><dd>None — your final period is already paid</dd></div>}
    <div><dt>Subscription ends</dt><dd>{date(c.effectiveAt)}</dd></div>
  </dl>;
}

function SubscriptionClassIdentity({ subscription: sub }: { subscription: Subscription }) {
  return <section className={styles.cancellationIdentity} data-programme={sub.programme}>
      <p>{sub.programme === 'competition' ? 'Competition gymnastics class' : 'Recreational gymnastics class'}</p>
      <h3>{sub.students.join(', ')}</h3>
      <ul>{sub.classes.map((cls, i) => <li key={i}>{cls}</li>)}</ul>
    </section>;
}

function KeepSubscriptionReview({ subscription: sub }: { subscription: Subscription }) {
  return <div className={styles.cancellationReview}>
    <SubscriptionClassIdentity subscription={sub} />
    <section className={styles.keepSubscriptionPrice}>
      <span className={styles.paymentCardIcon}><CreditCard size={21} aria-hidden="true" /></span>
      <div><h3>Your monthly payment</h3>{sub.monthlyAmount != null && sub.currency ? <p>{money(sub.monthlyAmount, sub.currency)}<span> / month</span></p> : <p className={styles.keepPriceUnavailable}>Your usual monthly payments will continue.</p>}</div>
    </section>
    <div className={styles.keepSubscriptionNotice}><CheckCircle2 size={21} aria-hidden="true" /><div><h3>Your child’s place stays booked</h3><p>The scheduled cancellation will be removed. All classes listed above and your usual monthly payments will continue.</p></div></div>
  </div>;
}

function CancellationReview({ subscription: sub }: { subscription: Subscription }) {
  const c = sub.cancellation;
  if (!c) return null;
  return <div className={styles.cancellationReview}>
    <SubscriptionClassIdentity subscription={sub} />
    <div className={styles.cancellationOverview}>
      <section className={styles.cancellationEnd}>
        <div><h3>Subscription ends</h3><p>{date(c.effectiveAt)}</p></div>
      </section>
      <section className={styles.cancellationPayments} aria-label="Remaining payments">
        {c.payments.length ? <dl>{c.payments.map((payment, i) => <div key={`${payment.date}-${i}`}><dt><strong>{i === c.payments.length - 1 ? 'Final payment' : 'Remaining payment'}</strong><span>{date(payment.date)}</span></dt><dd>{money(payment.amount, c.currency)}</dd></div>)}</dl> : <><h3>No further payments</h3><p>Your final period is already paid.</p></>}
      </section>
    </div>
    <div className={styles.cancellationExplanation}><CheckCircle2 size={18} aria-hidden="true" /><div><h3>Classes continue until your end date</h3><p>Your child can continue attending until the end date above. All classes listed here will then end, with no further renewals.</p></div></div>
    <aside className={styles.cancellationAgreement} aria-label="Cancellation terms agreed when booking">
      <h3>{CANCELLATION_POLICY_HEADING}</h3>
      {CANCELLATION_POLICY_PARAGRAPHS.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      <a href="/cancellation-policy" target="_blank" rel="noopener noreferrer">Read the cancellation policy <span>(opens in a new tab)</span></a>
    </aside>
  </div>;
}

function ClassCancellationReview({ preview: p, subscription: sub }: { preview: ClassCancellationPreview; subscription: Subscription }) {
  return <div className={styles.cancellationReview}>
    <section className={styles.cancellationIdentity} data-programme={sub.programme}><p>{sub.programme === 'competition' ? 'Competition gymnastics class' : 'Recreational gymnastics class'}</p><h3>{sub.students.join(', ')}</h3><ul><li><strong>Class ending:</strong> {p.classLabel}</li></ul></section>
    <div className={styles.cancellationOverview}><section className={styles.cancellationEnd}><div><h3>Class ends</h3><p>{date(p.effectiveAt)}</p></div></section><section className={styles.cancellationPayments}><h3>New monthly price</h3><p className={styles.classNewMonthlyPrice}>{money(p.newMonthlyAmount, p.currency)}<span> / month</span></p><p className={styles.classNewMonthlyDate}>From {date(p.effectiveAt)}</p></section></div>
    <section className={styles.classContinuing}><h3>Classes continuing</h3><ul>{p.remainingClasses.map((label, i) => <li key={i}>{label}</li>)}</ul><p>Your subscription and billing date stay the same.</p></section>
    <section className={styles.cancellationPayments}><h3>Payments before this class ends</h3>{p.payments.length ? <dl>{p.payments.map((payment, i) => <div key={i}><dt><strong>{i === p.payments.length - 1 ? 'Last payment at your current price' : 'Monthly payment'}</strong><span>{date(payment.date)}</span></dt><dd>{money(payment.amount, p.currency)}</dd></div>)}</dl> : <p>Your current period is already paid.</p>}</section>
    <aside className={styles.cancellationAgreement}><h3>{CANCELLATION_POLICY_HEADING}</h3><p>This class stays booked until the date above. Your current monthly price continues until then, before reducing to cover your remaining classes.</p>{CANCELLATION_POLICY_PARAGRAPHS.map(paragraph => <p key={paragraph}>{paragraph}</p>)}<a href="/cancellation-policy" target="_blank" rel="noopener noreferrer">Read the cancellation policy <span>(opens in a new tab)</span></a></aside>
  </div>;
}

export default function SubscriptionManagement({ groupByChild = false }: { groupByChild?: boolean }) {
  const { read, peek, invalidate, recordChange, version, loadedAt } = useAccountBillingCache();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>(() => peek<BillingSnapshot>(billingUrl())?.subscriptions ?? []);
  const [loading, setLoading] = useState(() => !peek(billingUrl()));
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Subscription | null>(null);
  const [classReview, setClassReview] = useState<{ subscription: Subscription; booking: BookingClass; preview: ClassCancellationPreview | null; undo: boolean } | null>(null);
  const [action, setAction] = useState<'cancel' | 'withdraw'>('cancel');
  const cardConfirmation = useRef<{ sessionId: string; request: Promise<string> } | null>(null);
  const load = useCallback(async () => {
    setLoading(!peek(billingUrl())); setError(''); setMessage('');
    try {
      const returnUrl = new URL(window.location.href);
      const sessionId = returnUrl.searchParams.get('session');
      const bookingId = returnUrl.searchParams.get('booking');
      let returnedCardState: string | null = null;
      if (returnUrl.searchParams.get('card') === 'returned' && sessionId && bookingId) {
        if (cardConfirmation.current?.sessionId !== sessionId) {
          const request = (async () => {
            const response = await fetch('/api/account/subscriptions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'confirm-card', bookingId, sessionId }) });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Unable to confirm your card update.');
            return result.cardState as string;
          })();
          cardConfirmation.current = { sessionId, request };
        }
        try { returnedCardState = await cardConfirmation.current.request; }
        catch (error) { cardConfirmation.current = null; throw error; }
        if (returnedCardState === 'saved' || returnedCardState === 'superseded') {
          const currentUrl = new URL(window.location.href);
          if (currentUrl.searchParams.get('session') === sessionId) {
            for (const key of ['card', 'booking', 'session']) currentUrl.searchParams.delete(key);
            window.history.replaceState(window.history.state, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
            recordChange();
          }
        } else cardConfirmation.current = null;
      }
      const data = await read<BillingSnapshot>(billingUrl());
      setSubscriptions(data.subscriptions);
      const cardState = returnedCardState ?? data.cardState;
      if (cardState === 'saved') setMessage('Your new payment card is saved for this subscription.');
      else if (cardState === 'superseded') setMessage('A newer payment card is already in use. Your current card details are shown below.');
      else if (cardState === 'processing') setMessage('Your card was submitted securely. The update is still processing. Refresh these details shortly to confirm it has been saved.');
      else if (cardState) setError('We could not confirm your card update. Please try again or contact Eaglegym1@gmail.com.');
      return data;
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load subscriptions.'); }
    finally { setLoading(false); }
  }, [read, peek, recordChange]);
  useEffect(() => { void load(); }, [load, version]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('card') === 'cancelled') {
      setMessage('Card update cancelled. Your existing payment card is unchanged.');
      // Consume the return notice without navigating or removing the active account tab.
      const url = new URL(window.location.href);
      url.searchParams.delete('card');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    if (params.get("upgrade") === "processing") {
      setMessage("Your class change has been submitted. The paid classes will appear when payment processing is complete. Please refresh your account shortly.");
      const url = new URL(window.location.href); url.searchParams.delete("upgrade");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
  }, []);
  async function reviewCancellation(sub: Subscription) {
    setError('');
    setAction('cancel');
    // Cancellation confirmations are signed for five minutes. Refresh on this
    // explicit action when necessary, rather than polling while customers browse.
    if (Date.now() - loadedAt(billingUrl()) < 4 * 60000) { setSelected(sub); return; }
    setBusy(true);
    try {
      invalidate();
      const fresh = await load();
      const current = fresh?.subscriptions.find(item => item.bookingId === sub.bookingId);
      if (!current?.cancellation || current.cancellation.scheduled) throw new Error('Your subscription details have changed. Please review the updated billing details.');
      setSelected(current);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to refresh your cancellation details.'); }
    finally { setBusy(false); }
  }
  async function submit(sub: Subscription, operation: 'cancel' | 'withdraw' | 'card') {
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/account/subscriptions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId: sub.bookingId, action: operation, previewToken: sub.previewToken }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (data.url) { window.location.assign(data.url); return; }
      setSelected(null);
      recordChange();
      await load();
      // Show confirmation only for this action, after the refreshed card is loaded.
      setMessage(operation === 'cancel' ? 'Your cancellation is scheduled. Class access continues until the end date shown below, subject to successful payment.' : 'Your subscription has been reactivated. Your classes and monthly payments will continue.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to complete this change. Please try again.'); }
    finally { setBusy(false); }
  }
  async function reviewClass(sub: Subscription, booking: BookingClass) {
    if (sub.classCancellation?.bookingId === booking.bookingId) { setError(''); setClassReview({ subscription: sub, booking, preview: null, undo: true }); return; }
    if (sub.classBookings?.length === 1) { await reviewCancellation(sub); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/account/class-cancellations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'preview', bookingId: booking.bookingId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setClassReview({ subscription: sub, booking, preview: data.preview, undo: false });
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to review this class cancellation.'); }
    finally { setBusy(false); }
  }
  async function submitClass() {
    if (!classReview || busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/account/class-cancellations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: classReview.undo ? 'undo' : 'cancel', bookingId: classReview.booking.bookingId, ...(classReview.preview ? { previewToken: classReview.preview.previewToken } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const undo = classReview.undo;
      setClassReview(null); recordChange(); await load();
      setMessage(undo ? 'Your class cancellation has been removed. Your classes and monthly payments will continue.' : 'Your class cancellation is scheduled. Your remaining classes will continue at the reduced monthly price shown below.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to update this class booking.'); }
    finally { setBusy(false); }
  }
  return <section className={styles.panel} aria-label="Manage subscriptions">
    <div className={styles.subscriptionIntro}><div><h3 className={styles.title}>Your subscriptions</h3><p className={styles.intro}>View your payments and manage your payment card.</p></div><button type="button" className={styles.button} disabled={loading || busy} onClick={invalidate}>{loading ? 'Refreshing...' : 'Refresh details'}</button></div>
    {message && <p role="status" className={styles.success}>{message}</p>}
    {error && !selected && !classReview && <p role="alert" className={styles.error}>{error} <button className={styles.button} onClick={invalidate}>Refresh details</button></p>}
    {loading ? <p role="status">Loading subscription details…</p> : !error && !subscriptions.length ? <p>No active subscriptions are linked to your account.</p> : null}
    {!loading && <ChildBookingSections enabled={groupByChild} unit="subscription" entries={subscriptions.map(sub => ({ key: sub.bookingId, childId: sub.children?.length ? sub.children.map(child => child.id).sort().join(":") : "unmapped-" + sub.bookingId, childName: sub.students.join(", ") || "Child", count: 1, programme: sub.programme, content: <article key={sub.bookingId} className={`${styles.card} ${styles.billingCard} ${programmeStyles.programmeCard}`} data-programme={sub.programme}>
      <header className={`${styles.billingHeader} ${programmeStyles.billingHeader}`}>
        <div><p className={`${styles.programme} ${programmeStyles.programmeLabel}`}>{sub.programme === 'competition' ? 'Competition' : 'Recreational'}</p><h4 className={styles.studentName}>{sub.students.join(', ')}</h4></div>
        {sub.subscriptionStatus && <span className={`${styles.statusBadge} ${sub.subscriptionStatus === 'active' && !sub.cancellation?.scheduled ? styles.statusActive : ''}`}>{sub.subscriptionStatus === 'active' && !sub.cancellation?.scheduled && <CheckCircle2 size={14} aria-hidden="true" />}{sub.cancellation?.scheduled ? 'Ending' : sub.subscriptionStatus.replaceAll('_', ' ')}</span>}
      </header>
      <OutstandingPaymentNotice statuses={[sub.subscriptionStatus]} />
      {sub.currency && <div className={styles.paymentOverview}>
        <div><p className={styles.overviewLabel}>Monthly price</p>{sub.monthlyAmount != null ? <p className={styles.monthlyPrice}>{money(sub.monthlyAmount, sub.currency)}<span> / month</span></p> : <p className={styles.unavailablePrice}>Contact the club for pricing</p>}</div>
        <div className={styles.nextPayment}><CalendarDays size={20} aria-hidden="true" /><div><p className={styles.overviewLabel}>{sub.cancellation?.scheduled ? 'Final payment' : 'Next renewal'}</p><p className={styles.paymentDate}>{sub.cancellation?.scheduled ? sub.cancellation.payments.length ? date(sub.cancellation.payments[sub.cancellation.payments.length - 1].date) : 'No further payments' : sub.nextRenewal ? date(sub.nextRenewal) : 'Date unavailable'}</p></div></div>
      </div>}
      {sub.lastPayment && sub.currency && <p className={styles.lastPayment}>Last payment: <strong>{money(sub.lastPayment.amount, sub.currency)}</strong>{sub.lastPayment.date ? ` paid on ${date(sub.lastPayment.date)}` : ' paid'}</p>}
      <details className={styles.coveredClasses}><summary><span>{sub.classes.length} {sub.classes.length === 1 ? 'class' : 'classes'}<span className={styles.coverageSeparator} aria-hidden="true"> · </span>{Number(sub.hours.toFixed(2))} {sub.hours === 1 ? 'hour' : 'hours'} per week</span><span className={styles.coverageAction}>View classes <ChevronDown size={16} aria-hidden="true" /></span></summary><ul className={styles.classes}>{sub.classBookings?.length ? sub.classBookings.map(booking => {
        const ending = sub.classCancellation?.bookingId === booking.bookingId;
        return <li key={booking.bookingId} className={styles.billingClassRow}><div><span>{booking.label}</span>{ending && <strong className={styles.classEndingLabel}>Ending {date(sub.classCancellation!.effectiveAt)}</strong>}</div>{!sub.error && !sub.cancellation?.scheduled && !sub.pendingChange && (ending ? sub.classCancellation!.effectiveAt > Date.now() / 1000 && <button type="button" className={styles.classAction} disabled={busy} onClick={() => void reviewClass(sub, booking)}>Keep this class</button> : !sub.classCancellation && <button type="button" className={styles.classAction} disabled={busy || !sub.cancellation} onClick={() => void reviewClass(sub, booking)}>Cancel this class</button>)}</li>;
      }) : sub.classes.map((cls, i) => <li key={i}>{cls}</li>)}</ul></details>
      {sub.classCancellation && <div className={styles.classReductionNotice}><CalendarDays size={18} aria-hidden="true" /><div><strong>One class ends on {date(sub.classCancellation.effectiveAt)}</strong><p>Your monthly price reduces to {money(sub.classCancellation.newMonthlyAmount, sub.classCancellation.currency)} from that date. Your remaining classes continue.</p><p>To cancel all classes or make another class change, first choose Keep this class above to undo the scheduled cancellation.</p></div></div>}
      {sub.pendingChange && <p role="status" className={styles.success}>Your class change is being processed. Please refresh shortly, or contact the club if it does not complete.</p>}
      {sub.error && <p role="alert" className={styles.error}>{sub.error}</p>}
      {sub.cancellation?.scheduled && <><p className={styles.success}>Cancellation scheduled</p><CancellationSummary cancellation={sub.cancellation} /></>}
      {sub.cancellationError && <p className={styles.intro}>{sub.cancellationError}</p>}
      {!sub.error && <div className={styles.paymentCard}>
        <span className={styles.paymentCardIcon}><CreditCard size={22} aria-hidden="true" /></span>
        <div><p className={styles.paymentCardLabel}>Payment card</p>{sub.paymentCard?.status === 'card' ? <><p className={styles.paymentCardName}>{cardBrand(sub.paymentCard.card.brand)} ending in {sub.paymentCard.card.last4}</p><p className={styles.paymentCardExpiry}>Expires {String(sub.paymentCard.card.expiryMonth).padStart(2, '0')}/{sub.paymentCard.card.expiryYear}</p></> : <p className={styles.paymentCardFallback}>{sub.paymentCard?.status === 'none' ? 'No default payment card is set.' : sub.paymentCard?.status === 'other' ? 'This subscription uses a different payment method.' : 'Card details are temporarily unavailable. Refresh to try again.'}</p>}</div>
        <button className={`${styles.button} ${styles.cardButton} ${styles.paymentCardAction}`} disabled={busy} onClick={() => void submit(sub, 'card')}>Update payment card</button>
      </div>}
      {!sub.error && (sub.cancellation && !sub.cancellation.scheduled || sub.canWithdraw) && <div className={styles.billingActions}>
        {sub.cancellation && !sub.cancellation.scheduled && <button className={styles.cancelLink} disabled={busy} onClick={() => void reviewCancellation(sub)}>Cancel subscription</button>}
        {sub.canWithdraw && <button className={styles.button} disabled={busy} onClick={() => { setError(''); setAction('withdraw'); setSelected(sub); }}>Reactivate subscription</button>}
      </div>}
    </article> }))} />}
    <AccountDialog className={styles.cancellationDialog} busy={busy} open={!!classReview} onOpenChange={open => { if (!busy && !open) { setClassReview(null); setError(''); } }} title={classReview?.undo ? 'Keep this class?' : 'Review class cancellation'} description={classReview?.undo ? 'Remove the scheduled cancellation and keep your current classes and monthly price.' : 'Check the class end date and your new monthly price before confirming.'}>
      {classReview?.preview && <ClassCancellationReview preview={classReview.preview} subscription={classReview.subscription} />}
      {classReview?.undo && <div className={styles.cancellationReview}><section className={styles.cancellationIdentity} data-programme={classReview.subscription.programme}><p>{classReview.subscription.students.join(', ')}</p><h3>{classReview.booking.label}</h3></section><div className={styles.keepSubscriptionNotice}><CheckCircle2 size={21} aria-hidden="true" /><div><h3>This class will stay booked</h3><p>All your current classes will continue. Your monthly price will stay at {money(classReview.subscription.classCancellation!.currentMonthlyAmount, classReview.subscription.classCancellation!.currency)}.</p></div></div></div>}
      {error && classReview && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.cancellationActions}><button type="button" className={styles.button} disabled={busy} onClick={() => { setClassReview(null); setError(''); }}>Go back</button><button type="button" className={styles.button + ' ' + styles.primary} disabled={busy} onClick={() => void submitClass()}>{busy ? 'Saving...' : classReview?.undo ? 'Keep this class' : 'Confirm class cancellation'}</button></div>
    </AccountDialog>
    <AccountDialog className={styles.cancellationDialog} busy={busy} open={!!selected} onOpenChange={open => { if (!busy && !open) { setSelected(null); setError(''); } }} title={action === 'cancel' ? 'Review your cancellation' : 'Reactivate your subscription?'} description={action === 'cancel' ? 'Check your final payment and end date before confirming.' : 'Remove the scheduled cancellation and continue your classes and monthly payments.'}>
      {action === 'withdraw' && selected && <KeepSubscriptionReview subscription={selected} />}
      {action === 'cancel' && selected?.cancellation && <CancellationReview subscription={selected} />}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.cancellationActions}><button className={styles.button} disabled={busy} onClick={() => setSelected(null)}>{action === 'cancel' ? 'Keep my classes' : 'Go back'}</button><button className={`${styles.button} ${styles.primary}`} disabled={busy} onClick={() => selected && void submit(selected, action)}>{busy ? 'Saving…' : action === 'cancel' ? 'Confirm cancellation' : 'Reactivate subscription'}</button></div>
    </AccountDialog>
  </section>;
}
