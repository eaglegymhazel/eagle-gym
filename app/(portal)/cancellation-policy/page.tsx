import Link from 'next/link';
import { ArrowLeft, CalendarClock, Mail } from 'lucide-react';
import { MembershipPolicyContent } from '../book/components/TermsAcceptance';

export const metadata = { title: 'Cancellation policy | Eagle Gymnastics Academy' };

export default function CancellationPolicyPage() {
  return <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12" style={{ fontFamily: 'system-ui, sans-serif' }}>
    <Link className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-[#6737a1] hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#956bb7]" href="/account?tab=bookings&view=billing"><ArrowLeft size={16} aria-hidden="true" />Back to billing</Link>
    <article className="overflow-hidden rounded-2xl border border-[#e4d9ee] bg-white shadow-[0_4px_24px_#35263e04]">
      <header className="flex items-center gap-4 border-b border-[#e6dcef] border-t-[3px] border-t-[#7443a1] bg-[#f4eefb] px-5 py-7 sm:px-8 sm:py-8">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#e7daf3] text-[#704197]"><CalendarClock size={24} aria-hidden="true" /></span>
        <h1 className="text-2xl font-semibold tracking-tight text-[#35263e] sm:text-3xl">Cancellation policy</h1>
      </header>
      <div className="mx-5 mt-6 rounded-xl border border-[#dfd2ee] bg-[#faf7fd] px-5 py-4 sm:mx-8 sm:mt-8">
        <h2 className="text-sm font-semibold text-[#392747]">Your cancellation terms</h2>
        <p className="mt-2 text-sm leading-7 text-[#594568]">As set out in the cancellation terms accepted before booking, at least 30 days’ notice is required to end your membership. Your subscription ends after the full paid monthly period that covers this notice, and your child can continue attending classes until then.</p>
      </div>
      <MembershipPolicyContent presentation="page" />
      <footer className="border-t border-[#eee7f4] bg-[#fcfafd] px-5 py-6 sm:px-8">
        <h2 className="text-sm font-semibold text-[#392747]">Have a question?</h2>
        <p className="mt-2 text-sm leading-7 text-[#655470]">Contact the club if you need help with your membership or cancellation.</p>
        <a className="mt-2 inline-flex min-h-11 items-center gap-2 break-all rounded-lg text-sm font-medium text-[#6737a1] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#956bb7]" href="mailto:Eaglegym1@gmail.com"><Mail size={16} className="shrink-0" aria-hidden="true" />Eaglegym1@gmail.com</a>
      </footer>
    </article>
  </main>;
}
