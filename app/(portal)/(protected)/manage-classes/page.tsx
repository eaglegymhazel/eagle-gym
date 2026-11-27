import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getCurrentUserWebAccountRole } from '@/lib/server/webAccountRole';
import ManageClassesPanel from '@/components/admin/ManageClassesPanel';

export default async function ManageClassesPage() {
  const access = await getCurrentUserWebAccountRole();
  if (access.status !== 'authenticated') redirect('/login');
  if (!['admin','coach'].includes(access.role ?? '')) redirect('/account');
  return <main className="mx-auto w-full max-w-5xl px-4 py-8"><Link className="mb-6 inline-block text-sm underline" href={access.role === 'admin' ? '/admin?tab=manage-classes' : '/account'}>{access.role === 'admin' ? 'Back to admin panel' : 'Back to account'}</Link><ManageClassesPanel /></main>;
}
