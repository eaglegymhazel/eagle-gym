import Link from 'next/link';
import { CircleAlert } from 'lucide-react';
import styles from './outstandingPaymentNotice.module.css';

export default function OutstandingPaymentNotice({ statuses }: { statuses: (string | null | undefined)[] }) {
  if (!statuses.some(status => status === 'past_due' || status === 'unpaid')) return null;
  return <div className={styles.notice} role="status">
    <CircleAlert size={20} aria-hidden="true" className={styles.icon} />
    <div><p className={styles.heading}>Your payment needs attention</p>
      <p className={styles.description}>There’s an outstanding payment for these classes. Please contact the club for help.</p>
      <Link href="/contact" className={styles.link}>Contact us</Link>
    </div>
  </div>;
}
