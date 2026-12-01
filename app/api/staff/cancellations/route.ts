import { bookedClassEndTime } from "@/lib/classDisplay";
import { NextResponse } from 'next/server';
import { getCurrentUserWebAccountRole } from '@/lib/server/webAccountRole';
import { supabaseAdmin } from '@/lib/admin';
import { billingStripe, cancellationPreview, type Programme } from '@/lib/server/subscriptionManagement';
import { pendingClassCancellation } from '@/lib/server/classCancellation';

export const runtime = 'nodejs';
export async function GET() {
  try {
    const access = await getCurrentUserWebAccountRole();
    if (access.status !== 'authenticated') return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    if (!['admin', 'coach'].includes(access.role ?? '')) return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    const results = await Promise.all((['competition', 'recreational'] as Programme[]).map(async programme => {
      const rows = [];
    // Stripe is the source of truth: no stale cancellation mirror when a request
    // is withdrawn, changed externally, or a webhook is delayed.

      const stripe = billingStripe(programme);
      for await (const sub of stripe.subscriptions.list({ limit: 100 })) {
        if (['canceled', 'incomplete_expired'].includes(sub.status)) continue;
        const classChange = await pendingClassCancellation(stripe, sub);
        const effectiveAt = classChange?.details.effectiveAt ?? sub.cancel_at;
        if (!effectiveAt || effectiveAt <= Date.now() / 1000 || !classChange && sub.metadata.customerCancellation !== 'true') continue;
        let query = supabaseAdmin.from('Bookings')
          .select('id,accountId,childId,bookedDurationMinutes,Accounts(accFirstName,accLastName),Children(firstName,lastName),Classes(className,weekday,startTime,endTime,durationMinutes)')
          .eq('stripeSubscriptionId', sub.id).eq('bookingType', programme).eq('status', 'active');
        if (classChange) query = query.eq('id', classChange.details.bookingId);
        const { data: bookings, error } = await query;
        if (error) throw error;
        if (!bookings?.length) continue;
        let preview = null;
        try { preview = classChange ? { payments: classChange.details.payments.filter(payment => payment.date >= Date.now() / 1000) } : await cancellationPreview(stripe, await stripe.subscriptions.retrieve(sub.id, { expand: ['latest_invoice'] })); } catch { /* Show dates with an explicit billing review state. */ }
        rows.push({ key: bookings[0].id, programme, requestedAt: classChange?.details.requestedAt ?? (Number(sub.metadata.cancellationRequestedAt) || null),
          effectiveAt, payments: preview?.payments ?? null, cancellationScope: classChange ? 'class' : 'subscription', newMonthlyAmount: classChange?.details.newMonthlyAmount ?? null,
          currency: sub.currency, paymentReview: !preview || !!classChange && sub.status !== 'active', subscriptionStatus: sub.status,
          bookings: bookings.map(row => {
            const parent = Array.isArray(row.Accounts) ? row.Accounts[0] : row.Accounts;
            const child = Array.isArray(row.Children) ? row.Children[0] : row.Children;
            const cls = Array.isArray(row.Classes) ? row.Classes[0] : row.Classes;
            return { childId: row.childId, parent: `${parent?.accFirstName ?? ''} ${parent?.accLastName ?? ''}`.trim(),
              student: `${child?.firstName ?? ''} ${child?.lastName ?? ''}`.trim(),
              className: cls?.className ?? 'Class', weekday: cls?.weekday, startTime: cls?.startTime?.slice(0, 5), endTime: bookedClassEndTime(cls?.startTime, row.bookedDurationMinutes, cls?.endTime),
              hours: Number(row.bookedDurationMinutes ?? cls?.durationMinutes ?? 0) / 60 };
          }) });
      }
      return rows;
    }));
    const rows = results.flat();
    rows.sort((a, b) => a.effectiveAt - b.effectiveAt);
    return NextResponse.json({ rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to load cancellations. Please refresh or check the billing configuration.' }, { status: 500 });
  }
}
