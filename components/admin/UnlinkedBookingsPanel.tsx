'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, ExternalLink, Link2, RefreshCw, ShieldCheck } from 'lucide-react';
import AccountDialog from '@/components/AccountDialog';
import { formatClassTimeRange } from '@/lib/classDisplay';
import type { UnlinkedBooking, LinkSubscriptionOption, LinkSubscriptionPreview, LinkSubscriptionItem } from '@/lib/adminUnlinkedBookings';
import styles from './unlinkedBookings.module.css';

function price(item: LinkSubscriptionItem) {
  if (item.amount == null) return 'Variable price';
  const amount = new Intl.NumberFormat('en-GB', { style: 'currency', currency: item.currency }).format(item.amount * item.quantity / 100);
  return `${amount}${item.interval ? ` / ${item.intervalCount && item.intervalCount > 1 ? item.intervalCount + ' ' : ''}${item.interval}` : ''}`;
}
function statusLabel(status: string) {
  return ({ active: 'Active', trialing: 'Trial', past_due: 'Payment overdue', unpaid: 'Unpaid' } as Record<string, string>)[status] ?? status;
}
const programmeLabel = (programme: string) => programme === 'competition' ? 'Competition' : 'Recreational';
async function linkRequest(body: object, signal?: AbortSignal) {
  const response = await fetch('/api/admin/link-stripe-subscription', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Unable to check this subscription. Please try again.');
  return result;
}

export default function UnlinkedBookingsPanel() {
  const [rows, setRows] = useState<UnlinkedBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [programme, setProgramme] = useState('all');
  const [success, setSuccess] = useState('');
  const [selected, setSelected] = useState<UnlinkedBooking | null>(null);
  const [options, setOptions] = useState<LinkSubscriptionOption[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState('');
  const [subscriptionId, setSubscriptionId] = useState('');
  const [manual, setManual] = useState(false);
  const [preview, setPreview] = useState<LinkSubscriptionPreview | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setLoadError('');
    try {
      const response = await fetch('/api/admin/unlinked-bookings', { cache: 'no-store', signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Unable to load unlinked bookings.');
      if (!signal?.aborted) setRows(result.rows ?? []);
    } catch (error) {
      if (!signal?.aborted) setLoadError(error instanceof Error ? error.message : 'Unable to load bookings.');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load]);
  useEffect(() => {
    setOptions([]); setOptionsError(''); setSubscriptionId(''); setManual(false); setPreview(null); setReviewed(false); setError('');
    if (!selected) return;
    const controller = new AbortController(); setOptionsLoading(true);
    void linkRequest({ bookingId: selected.id, action: 'list', includeLinked: true }, controller.signal).then(result => {
      if (!controller.signal.aborted) setOptions(result.subscriptions ?? []);
    }).catch(error => { if (!controller.signal.aborted) setOptionsError(error instanceof Error ? error.message : 'Unable to load subscriptions.'); })
      .finally(() => { if (!controller.signal.aborted) setOptionsLoading(false); });
    return () => controller.abort();
  }, [selected]);
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter(row => (programme === 'all' || row.programme === programme) &&
      [row.student, row.parent, row.email, row.className].some(value => value.toLowerCase().includes(query)));
  }, [rows, search, programme]);
  async function submit(confirm: boolean) {
    if (!selected || busy || !subscriptionId.trim() || confirm && !reviewed) return;
    setBusy(true); setError('');
    try {
      const result = await linkRequest({ bookingId: selected.id, subscriptionId: subscriptionId.trim(), confirm, billingReviewed: confirm && reviewed });
      if (confirm) {
        setRows(current => current.filter(row => row.id !== selected.id));
        setSuccess(`${selected.student}’s ${selected.className} booking is now linked. Payments and billing dates are unchanged.`);
        setSelected(null);
      } else { setPreview(result.preview); setReviewed(false); }
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to link this booking.'); }
    finally { setBusy(false); }
  }
  return <section className={styles.panel} aria-labelledby="unlinked-bookings-title">
    <header className={styles.intro}><span className={styles.icon}><Link2 size={23} aria-hidden="true" /></span><div><h2 id="unlinked-bookings-title">Unlinked bookings</h2><p>Connect existing class bookings to the Stripe subscriptions that cover them.</p></div></header>
    <div className={styles.notice}><ShieldCheck size={19} aria-hidden="true" /><div><strong>A missing link does not mean a missing payment.</strong><p>Review the student, classes and billing before linking. This tool updates booking records only; it does not create subscriptions or increase payments.</p></div></div>
    {success && <div role="status" className={styles.success}><CheckCircle2 size={19} aria-hidden="true" /><span>{success}</span><button className={styles.dismiss} onClick={() => setSuccess('')} aria-label="Dismiss success message">×</button></div>}
    <div className={styles.filters}>
      <label>Search bookings<input type="search" placeholder="Student, parent, email or class" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>Programme<select value={programme} onChange={event => setProgramme(event.target.value)}><option value="all">All programmes</option><option value="competition">Competition</option><option value="recreational">Recreational</option></select></label>
      <button className={styles.button} disabled={loading} onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" />{loading ? 'Loading…' : 'Refresh'}</button>
    </div>
    {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
    <div className={styles.results}><strong>{loading ? 'Checking bookings…' : `${visible.length} unlinked booking${visible.length === 1 ? '' : 's'}`}</strong><span>Stripe is checked when you review a booking.</span></div>
    {!loading && !loadError && !visible.length ? <div className={styles.empty}><CheckCircle2 size={25} aria-hidden="true" /><h3>{rows.length ? 'No matching bookings' : 'No unlinked bookings'}</h3><p>{rows.length ? 'Try another search or programme.' : 'Every enrolled booking has a subscription link recorded.'}</p></div> : visible.length > 0 && <div className={styles.tableWrap}><table className={styles.table}><caption className={styles.srOnly}>Enrolled class bookings without a Stripe subscription link</caption><thead><tr><th scope="col">Student & parent</th><th scope="col">Unlinked class</th><th scope="col">Other linked classes</th><th scope="col"><span className={styles.srOnly}>Actions</span></th></tr></thead><tbody>{visible.map(row => <tr key={row.id}>
      <td data-label="Student & parent">{row.childId ? <Link className={styles.student} href={`/admin/students/${encodeURIComponent(row.childId)}`}>{row.student}<ExternalLink size={12} aria-hidden="true" /></Link> : <strong>{row.student}</strong>}<span className={styles.secondary}>{row.parent}</span><span className={styles.email}>{row.email || 'Email not recorded'}</span></td>
      <td data-label="Unlinked class"><span className={`${styles.badge} ${row.programme === 'recreational' ? styles.recreational : ''}`}>{programmeLabel(row.programme)}</span><strong className={styles.className}>{row.className}</strong></td>
      <td data-label="Other linked classes">{row.existingClasses.length ? <ul className={styles.linkedClasses}>{row.existingClasses.map((cls, index) => <li key={index}>{cls.name}{cls.programme !== row.programme && <span className={styles.secondary}>{programmeLabel(cls.programme ?? '')}</span>}</li>)}</ul> : <span className={styles.secondary}>No other linked classes</span>}</td>
      <td className={styles.actionCell}><button className={`${styles.button} ${styles.primary}`} disabled={!row.childId} onClick={() => { setSuccess(''); setSelected(row); }}><Link2 size={14} aria-hidden="true" />Review & link</button></td>
    </tr>)}</tbody></table></div>}
    <AccountDialog open={!!selected} onOpenChange={open => { if (!open && !busy) setSelected(null); }} busy={busy} className={styles.linkDialog}
      title={preview ? 'Review subscription link' : 'Find the right subscription'} description={preview ? 'Confirm that the subscription covers this student and class before saving.' : 'Choose an existing subscription from this parent’s account, including one already covering their other classes.'}>
      {selected && <>
        <div className={styles.bookingContext}><span className={styles.badge}>{programmeLabel(selected.programme)}</span><h3>{selected.student}</h3><strong>{selected.className}</strong><span>{selected.weekday} · {formatClassTimeRange(selected.startTime, selected.endTime)}</span></div>
        {!preview ? <>
          {optionsLoading && <p role="status" className={styles.loading}>Checking this parent’s live Stripe subscriptions…</p>}
          {optionsError && <p role="alert" className={styles.error}>{optionsError}</p>}
          {!optionsLoading && !optionsError && !options.length && <div className={styles.warning}><AlertTriangle size={18} aria-hidden="true" /><p>No eligible subscription was found for this parent. Check Stripe or use a subscription ID below. Do not create a replacement subscription until you have checked their existing billing.</p></div>}
          {!manual && options.length > 0 && <fieldset className={styles.options} disabled={busy}><legend>Select a subscription</legend>{options.map(option => <label key={option.id} className={styles.option} data-selected={subscriptionId === option.id} data-conflict={option.studentMatch === 'conflict'}>
            <input type="radio" name="unlinked-subscription" value={option.id} checked={subscriptionId === option.id} disabled={option.studentMatch === 'conflict'} onChange={() => { setSubscriptionId(option.id); setError(''); }} />
            <span className={styles.optionBody}><span className={styles.optionHeading}><strong>{option.studentName || option.customerName || 'Parent’s subscription'}</strong><span className={styles.status} data-warning={['past_due', 'unpaid'].includes(option.status)}>{statusLabel(option.status)}</span></span>
              <span className={styles.secondary}>{option.studentMatch === 'verified' ? 'Student identified in Stripe' : option.studentMatch === 'conflict' ? 'Different student — cannot link' : 'Student needs manual verification'}{option.cancelAtPeriodEnd ? ' · Scheduled to end' : ''}</span>
              {option.items.map((item, index) => <strong className={styles.optionPrice} key={index}>{price(item)}</strong>)}
              {option.linkedBookings.length > 0 && <span className={styles.coverage}><strong>Already linked classes</strong>{option.linkedBookings.map((label, index) => <span key={index}>{label}</span>)}</span>}
              <span className={styles.reference}>{option.id}</span>
            </span>
          </label>)}</fieldset>}
          {!optionsLoading && <button type="button" className={styles.textButton} onClick={() => { setManual(value => !value); setSubscriptionId(''); setError(''); }}>{manual ? 'Choose from available subscriptions' : 'Enter a Stripe subscription ID instead'}</button>}
          {manual && <label className={styles.manualLabel}>Stripe subscription ID<input value={subscriptionId} onChange={event => setSubscriptionId(event.target.value)} placeholder="sub_…" autoComplete="off" spellCheck={false} /></label>}
        </> : <>
          <div className={styles.reviewBox}><div className={styles.optionHeading}><h3>Subscription details</h3><span className={styles.status} data-warning={['past_due', 'unpaid'].includes(preview.status)}>{statusLabel(preview.status)}</span></div><dl className={styles.details}>
            <div><dt>Stripe customer</dt><dd>{preview.customerName || 'Name not set'}<span>{preview.customerEmail}</span></dd></div>
            <div><dt>Student in Stripe</dt><dd>{preview.studentName || 'Not recorded — verify manually'}</dd></div>
            <div><dt>Recurring payment</dt><dd>{preview.items.length ? preview.items.map((item, index) => <span key={index}>{price(item)}</span>) : 'Amount not available — verify in Stripe'}</dd></div>
          </dl>{preview.linkedBookings.length > 0 && <div className={styles.coverage}><strong>Already linked classes</strong>{preview.linkedBookings.map((label, index) => <span key={index}>{label}</span>)}</div>}
          <a className={styles.stripeLink} href={`https://dashboard.stripe.com/subscriptions/${encodeURIComponent(preview.subscriptionId)}`} target="_blank" rel="noreferrer">View subscription in Stripe<ExternalLink size={13} aria-hidden="true" /></a></div>
          {!!preview.warnings?.length && <div className={styles.warning}><AlertTriangle size={18} aria-hidden="true" /><ul>{preview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></div>}
          <div className={styles.notice}><ShieldCheck size={19} aria-hidden="true" /><div><strong>Linking does not change billing.</strong><p>Check that the payment covers all the linked classes or competition hours. If it does not, resolve the billing separately before linking. When this subscription ends, its linked bookings will end with it.</p></div></div>
          <label className={styles.confirm}><input type="checkbox" checked={reviewed} disabled={busy} onChange={event => setReviewed(event.target.checked)} /><span>I have checked the student and class are covered by this subscription. I understand payments will stay the same.</span></label>
        </>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <footer className={styles.dialogActions}><button className={styles.button} disabled={busy} onClick={() => { if (preview) { setPreview(null); setReviewed(false); setError(''); } else setSelected(null); }}>{preview ? <><ArrowLeft size={14} aria-hidden="true" />Back</> : 'Cancel'}</button><button className={`${styles.button} ${styles.primary}`} disabled={busy || optionsLoading || !subscriptionId.trim() || !!preview && !reviewed} onClick={() => void submit(!!preview)}>{busy ? 'Checking…' : preview ? <><Link2 size={15} aria-hidden="true" />Confirm link</> : <>Review link<ArrowRight size={15} aria-hidden="true" /></>}</button></footer>
      </>}
    </AccountDialog>
  </section>;
}
