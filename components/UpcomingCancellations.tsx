'use client';
import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, RefreshCw, TriangleAlert, ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { formatClassTimeRange } from '@/lib/classDisplay';
import styles from './upcomingCancellations.module.css';

type Row = { key: string; programme: string; requestedAt: number | null; effectiveAt: number; currency: string; cancellationScope?: 'class' | 'subscription'; newMonthlyAmount?: number | null; paymentReview: boolean; subscriptionStatus: string; payments: { date: number; amount: number }[] | null; bookings: { childId: string | null; parent: string; student: string; className: string; weekday: string; startTime: string | null; endTime: string | null; hours: number }[] };
const date = (n: number) => new Date(n * 1000).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric' });
const hours = (n: number) => `${Number(n.toFixed(2))} ${n === 1 ? 'hour' : 'hours'}`;
export default function UpcomingCancellations() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [programme, setProgramme] = useState('all');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/staff/cancellations', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setRows(data.rows);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load cancellations.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, 60000);
    return () => { clearInterval(id); };
  }, [load]);
  const filtered = rows.filter(row => (programme === 'all' || row.programme === programme) &&
    row.bookings.some(b => `${b.parent} ${b.student} ${b.className}`.toLowerCase().includes(query.toLowerCase().trim())));
  return <section className={styles.panel} aria-label="Upcoming cancellations">
    <header className={styles.intro}><span className={styles.icon}><CalendarClock size={24} aria-hidden="true" /></span><div><h2>Upcoming cancellations</h2><p>Track customer notice periods, final payments and when bookings end.</p></div></header>
    <div className={styles.filters}>
      <label>Search cancellations<input placeholder="Parent, student or class" value={query} onChange={e => setQuery(e.target.value)} type="search" /></label>
      <label>Programme<select value={programme} onChange={e => setProgramme(e.target.value)}><option value="all">All programmes</option><option value="competition">Competition</option><option value="recreational">Recreational</option></select></label>
      <button className={styles.button} onClick={() => void load()} disabled={loading}><RefreshCw size={16} aria-hidden="true" />{loading ? 'Refreshing...' : 'Refresh'}</button>
    </div>
    <div className={styles.listMeta}><p role="status">{loading ? 'Loading cancellations...' : `${filtered.length} ${filtered.length === 1 ? 'cancellation' : 'cancellations'}`}</p><span>Earliest end date first. Refreshes every minute.</span></div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {!loading && !error && !filtered.length && <div className={styles.empty}><CheckCircle2 size={28} aria-hidden="true" /><h3>{rows.length ? 'No matching cancellations' : 'No upcoming cancellations'}</h3><p>{rows.length ? 'Try another name or change the programme filter.' : 'Customer cancellations will appear here during their notice period.'}</p></div>}
    {!error && filtered.length > 0 && <div className={styles.tableWrap}><table className={styles.table}>
      <caption className={styles.srOnly}>Upcoming cancellations, ordered by booking end date</caption>
      <thead><tr><th scope="col">Student &amp; classes</th><th scope="col">Requested</th><th scope="col">Final payment</th><th scope="col">Booking ends</th></tr></thead>
      <tbody>{filtered.map(row => {
        const students = [...new Map(row.bookings.map(b => [b.childId ?? b.student, b])).values()];
        const finalPayment = row.payments?.[row.payments.length - 1];
        const money = (amount: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: row.currency }).format(amount / 100);
        return <tr key={row.key} data-programme={row.programme}>
          <td className={styles.studentCell} data-label="Student & classes">
            <div className={styles.studentHeading}>
            <div className={styles.studentNames}>{students.map(student => student.childId ? <Link key={student.childId} href={'/admin/students/' + encodeURIComponent(student.childId)}>{student.student || 'View student'}<ArrowUpRight size={14} aria-hidden="true" /></Link> : <strong key={student.student}>{student.student || 'Student not recorded'}</strong>)}</div>
            <span className={styles.programme}>{row.programme === 'competition' ? 'Competition' : 'Recreational'}</span>
            </div>
            <p className={styles.parent}>Parent: {[...new Set(row.bookings.map(b => b.parent))].join(', ') || 'Not recorded'}</p>
            {row.cancellationScope === 'class' && <p className={styles.parent}>One class ending; subscription continues</p>}
            <ul className={styles.classList}>{row.bookings.map((b, i) => <li key={i}><strong>{b.className}</strong><span>{b.weekday || 'Day not recorded'} &middot; {formatClassTimeRange(b.startTime, b.endTime)} &middot; {hours(b.hours)}{students.length > 1 ? ' - ' + b.student : ''}</span></li>)}</ul>
          </td>
          <td data-label="Requested"><span className={styles.dateValue}>{row.requestedAt ? date(row.requestedAt) : 'Not recorded'}</span></td>
          <td data-label="Final payment">{finalPayment ? <><strong className={styles.amount}>{money(finalPayment.amount)}</strong><span className={styles.paymentDate}>{date(finalPayment.date)}</span></> : <span className={styles.dateValue}>{row.payments === null ? 'Unable to confirm' : 'No further payments'}</span>}
            {row.payments && row.payments.length > 1 && <details className={styles.otherPayments}><summary>View all {row.payments.length} payments</summary><ul>{row.payments.map((payment, i) => <li key={i}>{money(payment.amount)} on {date(payment.date)}</li>)}</ul></details>}
            {row.paymentReview && <span className={styles.reviewFlag}><TriangleAlert size={14} aria-hidden="true" />Billing review needed<span>Status: {row.subscriptionStatus.replaceAll('_', ' ')}</span></span>}
          </td>
          <td data-label="Booking ends"><strong className={styles.endDate}>{date(row.effectiveAt)}</strong>{row.cancellationScope === 'class' && row.newMonthlyAmount != null && <span className={styles.paymentDate}>Then {money(row.newMonthlyAmount)} / month for remaining classes</span>}</td>
        </tr>;
      })}</tbody>
    </table></div>}

  </section>;
}
