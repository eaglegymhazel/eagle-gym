import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { createAuthRouteClient } from '@/lib/server/authRouteClient';
import { getWebAccountRoleForUser } from '@/lib/server/webAccountRole';
import { supabaseAdmin } from '@/lib/admin';
import { z } from 'zod';

const snapshot = z.object({ className: z.string().nullable(), capacity: z.number().int().nullable() }).strict();
const payload = z.object({
  classId: z.string().uuid(), expected: snapshot,
  capacity: z.number().int().min(0).max(2147483647).nullable(),
}).strict();

async function auth(request: NextRequest) {
  const context = createAuthRouteClient(request);
  const { data, error } = await context.supabase.auth.getUser();
  if (error || !data.user) return { ...context, actor: null, status: 401 };
  const role = await getWebAccountRoleForUser({ authUserId: data.user.id });
  return { ...context, actor: ['admin','coach'].includes(role ?? '') ? data.user.id : null, status: 403 };
}

export async function GET(request: NextRequest) {
  try {
    const access = await auth(request);
    const json = (value: unknown, status = 200) => access.applyCookies(NextResponse.json(value, { status }));
    if (!access.actor) return json({ error: 'Staff access required.' }, access.status);
    const { data, error } = await supabaseAdmin.rpc('staff_class_schedule_list', { p_actor: access.actor });
    if (error) return json({ error: 'Unable to load classes and available places.' }, 500);
    return json({ classes: data ?? [] });
  } catch { return NextResponse.json({ error: 'Unable to load classes. Please try again.' }, { status: 500 }); }
}

export async function PATCH(request: NextRequest) {
  try {
    const access = await auth(request);
    const json = (value: unknown, status = 200) => access.applyCookies(NextResponse.json(value, { status }));
    if (!access.actor) return json({ error: 'Staff access required.' }, access.status);
    if (request.headers.get('origin') && request.headers.get('origin') !== request.nextUrl.origin) return json({ error: 'Invalid request origin.' }, 403);
    const parsed = payload.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Only capacity can be edited. Enter a valid capacity.' }, 400);
    const b = parsed.data;
    // The RPC verifies this snapshot against the locked database row. Reuse its
    // existing name; an editable className field is rejected by the strict payload.
    const { error } = await supabaseAdmin.rpc('staff_update_class_details', { p_actor: access.actor, p_class_id: b.classId, p_expected: b.expected, p_class_name: b.expected.className, p_capacity: b.capacity });
    if (error) return json({ error: error.code === 'P0001' ? error.message : 'Unable to save this class. Refresh and try again.' }, 409);
    // Immediate expiry: availability must reflect the saved capacity.
    revalidateTag('class-schedules', { expire: 0 });
    revalidatePath('/timetable');
    revalidatePath('/book');
    return json({ ok: true });
  } catch { return NextResponse.json({ error: 'Unable to save this class. Refresh the class list to check its current details.' }, { status: 500 }); }
}
