import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/admin';
import { getCurrentUserWebAccountRole, isAdminRole } from '@/lib/server/webAccountRole';
import { ENROLLED_BOOKING_STATUSES } from '@/lib/enrolledBookingStatus';
import { bookedClassEndTime } from '@/lib/classDisplay';
import type { UnlinkedBooking } from '@/lib/adminUnlinkedBookings';

export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    const access = await getCurrentUserWebAccountRole();
    if (access.status !== 'authenticated') return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    if (!isAdminRole(access.role)) return NextResponse.json({ error: 'Admin access is required.' }, { status: 403 });
    const rows: UnlinkedBooking[] = [];
    let cursor = '';
    for (;;) {
      let query = supabaseAdmin.from('Bookings').select('id,childId,bookingType,status,bookedDurationMinutes,created_at,Children(firstName,lastName),Accounts!Bookings_accountId_fkey(accFirstName,accLastName,email),Classes(className,weekday,startTime,endTime,durationMinutes)')
        .in('status', [...ENROLLED_BOOKING_STATUSES]).is('stripeSubscriptionId', null)
        .in('bookingType', ['competition', 'recreational']).order('id').limit(200);
      if (cursor) query = query.gt('id', cursor);
      const { data, error } = await query;
      if (error) throw error;
      if (!data?.length) break;
      for (const row of data) {
        const child = Array.isArray(row.Children) ? row.Children[0] : row.Children;
        const account = Array.isArray(row.Accounts) ? row.Accounts[0] : row.Accounts;
        const cls = Array.isArray(row.Classes) ? row.Classes[0] : row.Classes;
        const minutes = row.bookedDurationMinutes ?? cls?.durationMinutes ?? null;
        rows.push({ id: row.id, childId: row.childId, programme: row.bookingType as UnlinkedBooking['programme'],
          student: [child?.firstName, child?.lastName].filter(Boolean).join(' ') || 'Student unavailable',
          parent: [account?.accFirstName, account?.accLastName].filter(Boolean).join(' ') || 'Parent unavailable',
          email: account?.email ?? '', className: cls?.className ?? 'Class unavailable', weekday: cls?.weekday ?? '',
          startTime: cls?.startTime ?? null, endTime: bookedClassEndTime(cls?.startTime, minutes, cls?.endTime),
          minutes, createdAt: row.created_at, existingClasses: [] });
      }
      cursor = data[data.length - 1].id;
    }
    const childIds = [...new Set(rows.map(row => row.childId).filter((id): id is string => !!id))];
    // Read related classes once, never call Stripe for every row on page load.
    for (let offset = 0; offset < childIds.length; offset += 100) {
      let relatedCursor = '';
      for (;;) {
        let query = supabaseAdmin.from('Bookings').select('id,childId,bookingType,Classes(className)')
          .in('childId', childIds.slice(offset, offset + 100)).in('status', [...ENROLLED_BOOKING_STATUSES])
          .not('stripeSubscriptionId', 'is', null).order('id').limit(200);
        if (relatedCursor) query = query.gt('id', relatedCursor);
        const { data, error } = await query;
        if (error) throw error;
        if (!data?.length) break;
        for (const linked of data) {
          const cls = Array.isArray(linked.Classes) ? linked.Classes[0] : linked.Classes;
          rows.filter(row => row.childId === linked.childId).forEach(row => row.existingClasses.push({ name: cls?.className ?? 'Class', programme: linked.bookingType }));
        }
        relatedCursor = data[data.length - 1].id;
      }
    }
    rows.sort((a, b) => a.student.localeCompare(b.student) || a.className.localeCompare(b.className));
    return NextResponse.json({ rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[admin-unlinked-bookings]', error instanceof Error ? error.message : 'Query failed');
    return NextResponse.json({ error: 'Unable to load unlinked bookings. Please try again.' }, { status: 500 });
  }
}
