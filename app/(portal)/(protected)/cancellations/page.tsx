import { redirect } from 'next/navigation';
import { getCurrentUserWebAccountRole } from '@/lib/server/webAccountRole';
import UpcomingCancellations from '@/components/UpcomingCancellations';
import Link from 'next/link';
export default async function CancellationsPage() {
  const access = await getCurrentUserWebAccountRole();
  if (access.status !== 'authenticated') redirect('/login');
  if (!['admin', 'coach'].includes(access.role ?? '')) redirect('/account');
  return <main className="mx-auto w-full max-w-5xl px-4 py-8"><Link className="mb-6 inline-block underline" href="/account">Back to account</Link><UpcomingCancellations /></main>;
}
