-- Register writes must pass through the staff-authenticated server routes.
-- These grants do not alter register data or the staff-facing save workflow.
begin;
revoke all on function public.save_class_register_atomic(uuid,date,uuid,integer,integer,jsonb) from public,anon,authenticated;
revoke all on function public.save_summer_camp_register_atomic(text,date,uuid,integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_class_register_atomic(uuid,date,uuid,integer,integer,jsonb) to service_role;
grant execute on function public.save_summer_camp_register_atomic(text,date,uuid,integer,integer,jsonb) to service_role;
commit;
