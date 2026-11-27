'use client';
import { useEffect, useRef, useState } from 'react';
import { CalendarDays, CheckCircle2, CircleAlert, LoaderCircle, X } from 'lucide-react';
import { useAccountBillingCache } from './AccountBillingCache';
import type { ClassAdditionReceipt } from '@/lib/classAdditionReceipt';
import styles from './accountAdditionConfirmation.module.css';

export default function AccountAdditionConfirmation({ onCompleted, onViewBilling }: { onCompleted: () => Promise<void>; onViewBilling: () => void }) {
  const { invalidate, changeVersion } = useAccountBillingCache();
  const originalChangeVersion = useRef(changeVersion);
  const id = useRef<string | null>(null);
  const notified = useRef(false);
  const wasProcessing = useRef(false);
  const dismissed = useRef(false);
  const [receipt, setReceipt] = useState<ClassAdditionReceipt | null>(null);
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    // A later successful change supersedes this receipt's schedule and prices.
    // Ordinary refreshes and this receipt's own completion do not dismiss it.
    if (changeVersion !== originalChangeVersion.current) {
      dismissed.current = true; setVisible(false); return;
    }
    if (dismissed.current) return;
    const url = new URL(window.location.href);
    id.current ??= url.searchParams.get('addition');
    if (!id.current) return;
    // This is a return receipt, not a permanent URL notification. A refresh or
    // later visit must not replay it; keep the current account tab/view intact.
    if (url.searchParams.has('addition')) {
      url.searchParams.delete('addition'); url.searchParams.delete('refresh');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    setVisible(true); setLoading(true); setError('');
    const check = async (attempt: number) => {
      if (disposed || dismissed.current) return;
      try {
        const response = await fetch('/api/account/class-additions/receipt?group=' + encodeURIComponent(id.current!), { cache: 'no-store', signal: controller.signal });
        const data = await response.json() as ClassAdditionReceipt & { error?: string };
        if (!response.ok) throw new Error(data.error ?? 'Unable to confirm this booking.');
        if (disposed || dismissed.current) return;
        setReceipt(data); setLoading(false);
        if (data.state === 'processing') {
          wasProcessing.current = true;
          // Bounded checks only after this explicit booking action. Never poll
          // normal account visits, tab switches or window-focus changes.
          const delays = [1500, 2500, 4000, 6000];
          if (attempt < delays.length) timer = setTimeout(() => void check(attempt + 1), delays[attempt]);
        } else if (data.state === 'complete' && wasProcessing.current && !notified.current) {
          notified.current = true; invalidate();
          await onCompleted();
        }
      } catch (error) { if (!disposed) { setError(error instanceof Error ? error.message : 'Unable to confirm this booking.'); setLoading(false); } }
    };
    void check(0);
    return () => { disposed = true; controller.abort(); if (timer) clearTimeout(timer); };
  }, [invalidate, onCompleted, retry, changeVersion]);
  if (!visible) return null;
  const complete = receipt?.state === 'complete';
  const failed = !!error || receipt?.state === 'failed';
  const money = (amount: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: receipt?.currency ?? 'gbp' }).format(amount / 100);
  return <section role="status" aria-live="polite" className={styles.receipt} data-state={complete && !error ? 'complete' : failed ? 'failed' : 'processing'} data-programme={receipt?.programme}>
    <button type="button" className={styles.dismiss} onClick={() => { dismissed.current = true; setVisible(false); }} aria-label="Dismiss booking confirmation"><X size={18} aria-hidden="true" /></button>
    <header className={styles.header}><span className={styles.icon}>{complete && !error ? <CheckCircle2 size={25} aria-hidden="true" /> : failed ? <CircleAlert size={25} aria-hidden="true" /> : <LoaderCircle className={styles.spin} size={25} aria-hidden="true" />}</span><div>
      <h3>{error ? 'Check your booking status' : complete ? receipt.classes.length === 1 ? 'Your class has been added' : 'Your classes have been added' : failed ? 'Your class change needs a check' : 'Confirming your added classes'}</h3>
      <p>{error || (complete ? `${receipt.childName}’s weekly schedule has been updated.` : failed ? 'Please contact the club before trying to add these classes again.' : 'We’re finishing your booking. Please don’t submit another payment.')}</p>
    </div></header>
    {!!receipt?.classes.length && <ul className={styles.classes}>{receipt.classes.map((label, index) => <li key={index}><CalendarDays size={15} aria-hidden="true" />{label}</li>)}</ul>}
    {complete && !error && <dl className={styles.amounts}>
      <div><dt>Payment today</dt><dd>{receipt.joiningAmount === 0 ? 'No payment due' : receipt.joiningAmount != null ? money(receipt.joiningAmount) : 'See billing'}</dd></div>
      <div><dt>New monthly payment</dt><dd>{receipt.monthlyAmount != null ? money(receipt.monthlyAmount) : 'See billing'}</dd></div>
      {receipt.renewalAt && <div><dt>Next payment</dt><dd>{new Date(receipt.renewalAt).toLocaleDateString('en-GB', { timeZone: 'Europe/London', dateStyle: 'long' })}</dd></div>}
    </dl>}
    <footer className={styles.actions}>{!complete && <button type="button" disabled={loading} onClick={() => setRetry(value => value + 1)}>{loading ? 'Checking…' : 'Check status'}</button>}<button type="button" onClick={onViewBilling}>View billing</button></footer>
  </section>;
}
