import { NextResponse } from 'next/server';
import { getBootstrapAccount } from '@/lib/server/bootstrapAccount';
import { supabaseAdmin } from '@/lib/admin';
export async function POST(request: Request) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  try {
    const context = await getBootstrapAccount();
    if (context.status !== 'existing') return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const body = await request.json();
    if (typeof body.childId !== 'string' || body.confirmDelete !== true) return NextResponse.json({ error: 'Please confirm child removal.' }, { status: 400 });
    const { data, error } = await supabaseAdmin.rpc('archive_customer_child', { p_account_id: context.account.id, p_child_id: body.childId });
    if (error) {
      console.error('[archive-child]', error.code);
      return NextResponse.json({ error: 'Unable to remove this child. Please try again or contact Eaglegym1@gmail.com.' }, { status: 409 });
    }
    if (data !== true) return NextResponse.json({ blocked: true, message: 'This child still has class bookings. Please speak to a coach or admin, or email Eaglegym1@gmail.com.' });
    return NextResponse.json({ ok: true, archived: true, childId: body.childId });
  } catch {
    return NextResponse.json({ error: 'Unable to remove this child. Please try again.' }, { status: 500 });
  }
}
