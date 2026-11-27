-- Reservation RPCs accept trusted account/child IDs from authenticated server
-- routes. Never expose their SECURITY DEFINER writes directly to public clients.
begin;
revoke all on function public.create_recreational_class_booking_hold(uuid,uuid,uuid[],integer) from public,anon,authenticated;
revoke all on function public.create_competition_class_booking_hold(uuid,uuid,jsonb,integer) from public,anon,authenticated;
grant execute on function public.create_recreational_class_booking_hold(uuid,uuid,uuid[],integer) to service_role;
grant execute on function public.create_competition_class_booking_hold(uuid,uuid,jsonb,integer) to service_role;
commit;
