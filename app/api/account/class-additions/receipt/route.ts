import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBootstrapAccount } from '@/lib/server/bootstrapAccount';
import { supabaseAdmin } from '@/lib/admin';
import { customerClassLabel } from '@/lib/classDisplay';
import type { ClassAdditionReceipt } from '@/lib/classAdditionReceipt';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  try {
    const context = await getBootstrapAccount();
    if (context.status !== 'existing') return json({ error: 'Please sign in.' }, 401);
    const groupId = new URL(request.url).searchParams.get('group');
    if (!z.string().uuid().safeParse(groupId).success) return json({ error: 'Invalid booking confirmation.' }, 400);
    const { data: group, error } = await supabaseAdmin.from('ClassBookingGroups')
      .select('id,status,bookingType,additionJoiningAmount,additionMonthlyAmount,additionCurrency,additionRenewalAt,Children(firstName,lastName)')
      .eq('id', groupId!).eq('accountId', context.account.id).maybeSingle();
    if (error) throw error;
    if (!group || group.additionJoiningAmount == null || !['competition', 'recreational'].includes(group.bookingType)) return json({ error: 'Booking confirmation not found.' }, 404);
    const { data: items, error: itemsError } = await supabaseAdmin.from('ClassBookingGroupItems')
      .select('bookedDurationMinutes,Classes(className,weekday,startTime,endTime,durationMinutes)').eq('bookingGroupId', group.id);
    if (itemsError) throw itemsError;
    const child = Array.isArray(group.Children) ? group.Children[0] : group.Children;
    const state = group.status === 'paid' ? 'complete' : group.status === 'pending' ? 'processing' : 'failed';
    const result: ClassAdditionReceipt = {
      state, programme: group.bookingType as ClassAdditionReceipt['programme'],
      childName: [child?.firstName, child?.lastName].filter(Boolean).join(' ') || 'Your child',
      classes: (items ?? []).map(item => {
        const cls = Array.isArray(item.Classes) ? item.Classes[0] : item.Classes;
        return customerClassLabel({ className: cls?.className ?? null, weekday: cls?.weekday ?? null,
          startTime: cls?.startTime ?? null, endTime: cls?.endTime ?? null, bookedDurationMinutes: item.bookedDurationMinutes ?? cls?.durationMinutes });
      }), currency: group.additionCurrency ?? 'gbp',
      joiningAmount: state === 'complete' ? Number(group.additionJoiningAmount) : null,
      monthlyAmount: state === 'complete' && group.additionMonthlyAmount != null ? Number(group.additionMonthlyAmount) : null,
      renewalAt: state === 'complete' ? group.additionRenewalAt : null,
    };
    return json(result);
  } catch (error) {
    console.error('[addition-receipt]', error instanceof Error ? error.message : 'Unable to read receipt');
    return json({ error: 'We could not confirm your added classes. Check your bookings before trying to pay again.' }, 500);
  }
}
