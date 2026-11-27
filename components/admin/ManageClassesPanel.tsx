'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Pencil, RefreshCw, LockKeyhole, ArrowRight } from 'lucide-react';
import AccountDialog from '@/components/AccountDialog';
import { formatClassTimeRange } from '@/lib/classDisplay';
import styles from './classManagement.module.css';

type ClassRow = { id: string; className: string | null; weekday: string | null; startTime: string | null; endTime: string | null; durationMinutes: number | null; capacity: number | null; isCompetitionClass: boolean | null; activeBookings: number; reservedPlaces: number };
const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const hours = (n: number) => `${Number((n / 60).toFixed(2))} ${n === 60 ? 'hour' : 'hours'}`;
const snapshot = (c: ClassRow) => ({ className: c.className, capacity: c.capacity });
export default function ManageClassesPanel() {
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [programme, setProgramme] = useState('all');
  const [day, setDay] = useState('all');
  const [selected, setSelected] = useState<ClassRow | null>(null);
  const [form, setForm] = useState({ capacity: '' });
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setLoadError('');
    try { const response = await fetch('/api/admin/classes', { cache: 'no-store' }); const data = await response.json(); if (!response.ok) throw new Error(data.error); setClasses(data.classes); }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Unable to load classes.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const filtered = useMemo(() => classes.filter(c => (programme === 'all' || (c.isCompetitionClass ? 'competition' : 'recreational') === programme) && (day === 'all' || c.weekday === day) && `${c.className} ${c.weekday}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b) => days.indexOf(a.weekday ?? '') - days.indexOf(b.weekday ?? '') || (a.startTime ?? '').localeCompare(b.startTime ?? '') || (a.className ?? '').localeCompare(b.className ?? '')), [classes, programme, day, search]);
  const open = (c: ClassRow) => { setSelected(c); setForm({ capacity: c.capacity == null ? '' : String(c.capacity) }); setReview(false); setError(''); };
  const validation = () => {
    if (!selected) return 'Choose a class.';
    if (form.capacity !== '' && (!/^\d+$/.test(form.capacity) || !Number.isSafeInteger(Number(form.capacity)) || Number(form.capacity) > 2147483647)) return 'Enter a whole number of places, or leave blank for no limit.';
    if (form.capacity !== '' && Number(form.capacity) < selected.activeBookings + selected.reservedPlaces) return 'Capacity cannot be below the number of booked and reserved places.';
    if ((form.capacity === '' ? null : Number(form.capacity)) === selected.capacity) return 'Make a change before reviewing.';
    return '';
  };
  async function save() {
    if (!selected || busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/admin/classes', { method: 'PATCH', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ classId: selected.id, expected: snapshot(selected), capacity: form.capacity === '' ? null : Number(form.capacity) }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error);
      setSelected(null); setMessage(`Changes saved for ${selected.className ?? 'the class'}.`); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save this class.'); }
    finally { setBusy(false); }
  }
  return <section className={styles.panel}>
    <header className={styles.intro}><div className={styles.icon}><CalendarDays size={24} aria-hidden="true" /></div><div><h2>Manage classes</h2><p>Update class capacity.</p></div></header>
    <div className={styles.filters}>
      <label>Search classes<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Class name or weekday" /></label>
      <label>Programme<select value={programme} onChange={e => setProgramme(e.target.value)}><option value="all">All programmes</option><option value="competition">Competition</option><option value="recreational">Recreational</option></select></label>
      <label>Weekday<select value={day} onChange={e => setDay(e.target.value)}><option value="all">All days</option>{days.map(day => <option key={day}>{day}</option>)}</select></label>
      <button className={styles.button} disabled={loading} onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" />Refresh</button>
    </div>
    {message && <p role="status" className={styles.success}>{message}</p>}
    {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
    {loading ? <p role="status">Loading classes…</p> : !loadError && <p className={styles.resultCount}>{filtered.length} {filtered.length === 1 ? 'class' : 'classes'}</p>}
    {!loading && !loadError && !filtered.length && <div className={styles.empty}>No classes match these filters.</div>}
    {!loading && !loadError && filtered.length > 0 && <div className={styles.tableWrap}><table className={styles.table}>
      <caption className={styles.srOnly}>Classes ordered by weekday and start time</caption>
      <thead><tr><th scope="col">Class</th><th scope="col">Schedule</th><th scope="col">Capacity</th><th scope="col"><span className={styles.srOnly}>Actions</span></th></tr></thead>
      <tbody>{filtered.map(c => {
        const occupied = c.activeBookings + c.reservedPlaces;
        const available = c.capacity === null ? null : Math.max(0, c.capacity - occupied);
        return <tr key={c.id} data-programme={c.isCompetitionClass ? 'competition' : 'recreational'}>
          <td className={styles.classCell} data-label="Class"><strong className={styles.className}>{c.className ?? 'Unnamed class'}</strong><span className={styles.programmeBadge}>{c.isCompetitionClass ? 'Competition' : 'Recreational'}</span></td>
          <td data-label="Schedule"><strong className={styles.day}>{c.weekday ?? 'Day not set'}</strong><span className={styles.secondary}>{formatClassTimeRange(c.startTime,c.endTime)}</span><span className={styles.secondary}>{c.durationMinutes ? hours(c.durationMinutes) : 'Length not recorded'}</span></td>
          <td data-label="Capacity"><div className={styles.occupancy}><strong>{occupied}<span> / {c.capacity ?? 'Unlimited'}</span></strong>{available === 0 && <span className={styles.fullBadge}>Full</span>}</div><span className={styles.secondary}>{c.activeBookings} booked &middot; {c.reservedPlaces} reserved</span>{available !== null && available > 0 && <span className={styles.availability}>{available} {available === 1 ? 'place' : 'places'} available</span>}</td>
          <td className={styles.actionCell}><button type="button" className={styles.button} onClick={() => open(c)} aria-label={'Edit capacity for ' + (c.className ?? 'class')}><Pencil size={14} aria-hidden="true" />Edit</button></td>
        </tr>;
      })}</tbody>
    </table></div>}
    <AccountDialog className={styles.editDialog} open={!!selected} busy={busy} onOpenChange={open => { if (!open && !busy) setSelected(null); }} title={review ? 'Review capacity change' : 'Edit capacity'} description={review ? 'Check the details below before saving.' : 'Update the number of places available for this class.'}>
      {selected && <form className={styles.form} onSubmit={e => { e.preventDefault(); if (review) void save(); else { const issue = validation(); setError(issue); if (!issue) setReview(true); } }}>
        <div className={styles.classContext} data-programme={selected.isCompetitionClass ? 'competition' : 'recreational'}><strong className={styles.className}>{selected.className ?? 'Unnamed class'}</strong><span className={styles.programmeBadge}>{selected.isCompetitionClass ? 'Competition' : 'Recreational'}</span><div><CalendarDays size={17} aria-hidden="true" /><strong>{selected.weekday ?? 'Day not set'}</strong><span>{formatClassTimeRange(selected.startTime, selected.endTime)}</span></div><p><LockKeyhole size={12} aria-hidden="true" />{selected.durationMinutes ? hours(selected.durationMinutes) + ' class' : 'Length not recorded'}. Schedule is read-only.</p></div>
        {review ? <>
          <div className={styles.reviewWrap}><table className={styles.reviewTable}><caption className={styles.srOnly}>Changes to be saved</caption><thead><tr><th scope="col">Field</th><th scope="col">Current</th><th scope="col">Updated</th></tr></thead><tbody>
            {(form.capacity === '' ? null : Number(form.capacity)) !== selected.capacity && <tr><th scope="row">Capacity</th><td>{selected.capacity ?? 'Unlimited'}</td><td>{form.capacity || 'Unlimited'}</td></tr>}
          </tbody></table></div>
          <p className={styles.notice}>Existing bookings and payments are unchanged. Available places will reflect the updated capacity.</p>
        </> : <>
          <div className={styles.bookingCounts}><div><span>Booked</span><strong>{selected.activeBookings}</strong></div><div><span>Reserved</span><strong>{selected.reservedPlaces}</strong></div><div><span>Minimum capacity</span><strong>{selected.activeBookings + selected.reservedPlaces}</strong></div></div>
          <label>Capacity<input type="number" min={selected.activeBookings + selected.reservedPlaces} max={2147483647} step={1} value={form.capacity} onChange={e => setForm({ ...form, capacity:e.target.value })} aria-describedby="class-capacity-help" /></label>
          <p id="class-capacity-help" className={styles.help}>Capacity must cover all booked and reserved places. Leave blank for unlimited places.</p>
        </>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.formActions}><button type="button" className={styles.button} disabled={busy} onClick={() => review ? setReview(false) : setSelected(null)}>{review ? 'Back to edit' : 'Cancel'}</button><button className={`${styles.button} ${styles.primary}`} disabled={busy}>{busy ? 'Saving…' : review ? 'Save changes' : <><span>Review changes</span><ArrowRight size={15} aria-hidden="true" /></>}</button></div>
      </form>}
    </AccountDialog>
  </section>;
}
