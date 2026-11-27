import BookingProgress from './BookingProgress';
import Link from 'next/link';
import { ArrowLeft, CalendarDays } from 'lucide-react';
import { formatClassTimeRange } from '@/lib/classDisplay';
import styles from './classBookingHeader.module.css';

type CurrentClass = { classId?: string; weekday: string | null; startTime: string | null; endTime: string | null; durationMinutes: number };
const hours = (minutes: number) => `${Number((minutes / 60).toFixed(2))} ${minutes === 60 ? 'hour' : 'hours'}`;
function bookedEnd(booking: CurrentClass) {
  const start = booking.startTime?.match(/^(\d{1,2}):(\d{2})/);
  if (!start || booking.durationMinutes <= 0) return booking.endTime;
  const end = (Number(start[1]) * 60 + Number(start[2]) + booking.durationMinutes) % 1440;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

export default function ClassBookingHeader({ programme, childName, adding = false, currentClasses = [] }: {
  programme: 'competition' | 'recreational'; childName: string; adding?: boolean; currentClasses?: CurrentClass[];
}) {
  const name = childName.trim() || 'Your child';
  const names = name.split(/\s+/);
  const initials = `${names[0]?.charAt(0) ?? ''}${names.length > 1 ? names[names.length - 1].charAt(0) : ''}`.toUpperCase();
  const title = adding ? `Add ${programme} classes` : programme === 'competition' ? 'Competition classes' : 'Recreational classes';
  const description = programme === 'competition'
    ? adding ? 'Choose additional training sessions to add to your current timetable.' : 'Choose your weekly training sessions. Select a 2-hour or 3-hour session where available; your monthly price is based on the total hours booked.'
    : adding ? 'Choose additional weekly classes. Each class has a fixed monthly price and shares your existing billing date.' : 'Choose one or more weekly classes. Your monthly total is the sum of the classes you select.';
  return <header className={styles.header} data-programme={programme}>
    <Link href="/account?tab=bookings" className={styles.backLink}><ArrowLeft size={16} aria-hidden="true" />Back to account</Link>
    <div className={styles.headingRow}>
      <div className={styles.titleBlock}><h1>{title}</h1><p>{description}</p></div>
      <div className={styles.childIdentity}><span className={styles.avatar} aria-hidden="true">{initials}</span><div><span className={styles.childLabel}>Booking for</span><strong>{name}</strong></div></div>
    </div>
    <BookingProgress step={2} />
    {adding && currentClasses.length > 0 && <section className={styles.currentClasses} aria-label="Your current classes">
      <div className={styles.currentHeading}><h2><CalendarDays size={17} aria-hidden="true" />Your current classes</h2><p>{currentClasses.length} {currentClasses.length === 1 ? 'class' : 'classes'}<span aria-hidden="true"> · </span>{hours(currentClasses.reduce((sum, booking) => sum + booking.durationMinutes, 0))} per week</p></div>
      <ul>{currentClasses.map((booking, index) => <li key={`${booking.classId ?? 'class'}-${index}`}><strong>{booking.weekday || 'Day to be confirmed'}</strong><div><span>{formatClassTimeRange(booking.startTime, bookedEnd(booking))}</span><span>{hours(booking.durationMinutes)}</span></div></li>)}</ul>
    </section>}
  </header>;
}
