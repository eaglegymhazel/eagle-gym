'use client';
import styles from '@/app/(portal)/(protected)/account/account.module.css';
import programmeStyles from './programmeCards.module.css';
import { formatClassTimeRange } from '@/lib/classDisplay';
import type { AccountSubscriptionStatus } from '@/lib/accountSubscriptionStatus';
import { nextBookedClass } from '@/lib/nextBookedClass';
import { CalendarDays, Plus } from 'lucide-react';
import OutstandingPaymentNotice from './OutstandingPaymentNotice';

const date = (value: number) => new Date(value * 1000).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric' });

type ClassItem = { classId?: string | null; weekday: string | null; startTime: string | null; endTime: string | null; durationMinutes: number | null; stripeSubscriptionId?: string | null };
export default function AccountClassBookingCard({ programme, childName, bookings, addClassHref, additionNotice, onViewBilling, subscriptions = [] }: {
  programme: 'competition' | 'recreational'; childName: string; bookings: ClassItem[]; addClassHref?: string; additionNotice?: 'ending' | 'checking' | 'unavailable' | 'class-change'; onViewBilling: () => void; subscriptions?: AccountSubscriptionStatus[];
}) {
  const cancellations = subscriptions.filter(sub => sub.cancellationScheduled);
  const active = subscriptions.filter(sub => !sub.cancellationScheduled && sub.subscriptionStatus === 'active');
  const nextClass = nextBookedClass(bookings, subscriptions);
  const totalHours = Number((bookings.reduce((sum, b) => sum + (b.durationMinutes ?? 0), 0) / 60).toFixed(2));
  return <article className={`${styles.accountBookingCard} ${styles.competitionBookingGroup} ${programmeStyles.programmeCard}`} data-programme={programme}>
    <details className={styles.bookingClassDisclosure}>
    <summary className={`${styles.competitionBookingSummary} ${programmeStyles.bookingHeader}`}>
      <div className={styles.competitionBookingIdentity}>
        <div className={styles.bookingProgrammeLine}><span className={styles.competitionBookingEyebrow}>{programme === 'competition' ? 'Competition' : 'Recreational'}</span>{cancellations.length > 0 ? <span className={styles.bookingEndingBadge}>Cancellation scheduled</span> : active.length > 0 && active.length === subscriptions.length && <span className={styles.bookingActiveBadge}>Active</span>}</div>
        <h3 className={styles.competitionBookingName}>{childName}</h3>
        {subscriptions.some(sub => sub.classCancellation) && <span className={styles.bookingEndingBadge}>Class cancellation scheduled</span>}
      </div>
      <div className={styles.nextBookedClass}>
        <CalendarDays size={19} aria-hidden="true" />
        <div><span>Next class</span>{nextClass ? <><strong>{new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long' }).format(nextClass.startsAt)}</strong><span>{formatClassTimeRange(nextClass.booking.startTime, nextClass.booking.endTime)}</span></> : <strong>No upcoming class scheduled</strong>}</div>
      </div>
      {active.map(sub => <div key={sub.subscriptionId} className={styles.bookingEndingSummary}>
        <div><span className={styles.bookingEndingLabel}>Next payment</span><strong>{sub.nextPayment ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: sub.currency }).format(sub.nextPayment.amount / 100) : 'Check Billing for payment details'}</strong></div>
        <div><span className={styles.bookingEndingLabel}>Due date</span><strong>{sub.nextPayment ? date(sub.nextPayment.date) : 'Check Billing for your payment date'}</strong></div>
      </div>)}
      <div className={styles.competitionBookingStats}>
        <span className={styles.competitionBookingStat}><strong>{bookings.length}</strong><small>{bookings.length === 1 ? 'class' : 'classes'}</small></span>
        <span className={styles.competitionBookingStat}><strong>{totalHours}h</strong><small>per week</small></span>
      </div>
      {cancellations.map((c, index) => {
        const finalPayment = c.payments?.[c.payments.length - 1];
        return <div key={c.subscriptionId} className={styles.bookingEndingSummary}>
          {cancellations.length > 1 && <span className={styles.bookingEndingLabel}>Ending subscription {index + 1}</span>}
          <div><span className={styles.bookingEndingLabel}>Final payment</span><strong>{finalPayment ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: c.currency }).format(finalPayment.amount / 100) : c.payments === null ? 'Check Billing for payment details' : 'No further payments'}</strong>{finalPayment && <span>Due {date(finalPayment.date)}</span>}</div>
          <div><span className={styles.bookingEndingLabel}>Subscription ends</span><strong>{c.subscriptionEndsAt ? date(c.subscriptionEndsAt) : 'Check Billing for your end date'}</strong><span>{cancellations.length > 1 ? 'For this subscription' : 'Your cancellation is scheduled'}</span></div>
        </div>;
      })}
      {subscriptions.filter(sub => sub.classCancellation).map(sub => <div key={'class-drop-' + sub.subscriptionId} className={styles.bookingEndingSummary}><div><span className={styles.bookingEndingLabel}>One class ends</span><strong>{date(sub.classCancellation!.effectiveAt)}</strong><span>Your remaining classes continue</span></div><div><span className={styles.bookingEndingLabel}>New monthly price</span><strong>{new Intl.NumberFormat('en-GB', { style: 'currency', currency: sub.currency }).format(sub.classCancellation!.newMonthlyAmount / 100)}</strong><span>From {date(sub.classCancellation!.effectiveAt)}</span></div></div>)}
      <span className={styles.competitionBookingExpand}><span>View classes</span><span aria-hidden="true" className={styles.competitionBookingChevron} /></span>
    </summary>
    <div className={styles.competitionBookingContents}>
      <div className={styles.competitionBookingClassList}>
        {bookings.map((booking, index) => <div key={index} className={styles.competitionBookingClass}>
          <strong>{booking.weekday ?? 'Class'}</strong><span>{formatClassTimeRange(booking.startTime, booking.endTime)}</span>
          <span>{booking.durationMinutes != null ? `${Number((booking.durationMinutes / 60).toFixed(2))} ${booking.durationMinutes === 60 ? 'hour' : 'hours'}` : 'Duration unavailable'}</span>
          {subscriptions.map(sub => sub.classCancellation).filter(change => change?.classId === booking.classId).map(change => change && <small className={styles.classBookingEnding} key={change.bookingId}>Ending {date(change.effectiveAt)}</small>)}
        </div>)}
      </div>
    </div>
    </details>
    <OutstandingPaymentNotice statuses={subscriptions.map(sub => sub.subscriptionStatus)} />
    {(additionNotice || addClassHref) && <div className={styles.bookingClassActions}>
      {additionNotice ? <div className={styles.bookingAdditionNotice} role="status"><p>{additionNotice === 'ending' ? 'Reactivate your subscription to add another class.' : additionNotice === 'class-change' ? 'A class cancellation is scheduled. Manage this change in Billing before adding another class.' : additionNotice === 'checking' ? 'Checking your subscription...' : 'Check your subscription in Billing before adding another class.'}</p>{additionNotice !== 'checking' && <button type="button" onClick={onViewBilling}>{additionNotice === 'ending' ? 'Go to Billing to reactivate' : 'View billing'}</button>}</div> : addClassHref && <a className={styles.addCompetitionClassButton} href={addClassHref}><Plus size={16} aria-hidden="true" />Add {programme === 'competition' ? 'competition' : 'recreational'} class</a>}
    </div>}
  </article>;
}
