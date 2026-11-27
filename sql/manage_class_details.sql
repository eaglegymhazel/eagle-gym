-- Restrict staff class management to name and capacity. No class data is changed.
begin;
drop function if exists public.staff_update_class_schedule(uuid,uuid,jsonb,text,text,text,integer);
create or replace function public.staff_update_class_details(
  p_actor uuid, p_class_id uuid, p_expected jsonb, p_class_name text, p_capacity integer
) returns void language plpgsql security definer set search_path = public as $$
declare cls public."Classes"%rowtype; previous jsonb; following jsonb; occupied integer;
begin
  if not exists(select 1 from web_accounts where auth_user_id=p_actor and lower(trim(role)) in ('admin','coach')) then
    raise exception 'Staff access required';
  end if;
  select * into cls from "Classes" where id=p_class_id for update;
  if not found then raise exception 'Class not found'; end if;
  previous := jsonb_build_object('className',cls."className",'capacity',cls.capacity);
  if previous is distinct from p_expected then raise exception 'This class has changed. Refresh the class list before saving.'; end if;
  if p_class_name is null or length(trim(p_class_name))=0 or length(trim(p_class_name))>200 then raise exception 'Enter a class name of up to 200 characters.'; end if;
  if p_capacity is not null and p_capacity<0 then raise exception 'Capacity must be zero or greater.'; end if;
  select (select count(*) from "Bookings" where "classId"=p_class_id and status in ('active','confirmed','current'))
    +(select count(*) from "ClassBookingGroupItems" i join "ClassBookingGroups" g on g.id=i."bookingGroupId"
      where i."classId"=p_class_id and i.status='pending' and g.status='pending' and g."holdExpiresAt">now()) into occupied;
  if p_capacity is not null and p_capacity<occupied then raise exception 'Capacity cannot be below the % booked or reserved places.', occupied; end if;
  following := jsonb_build_object('className',trim(p_class_name),'capacity',p_capacity);
  if following=previous then return; end if;
  update "Classes" set "className"=trim(p_class_name),capacity=p_capacity where id=p_class_id;
  insert into "ClassChangeLog"(class_id,actor_auth_user_id,before_values,after_values) values(p_class_id,p_actor,previous,following);
end $$;
revoke all on function public.staff_update_class_details(uuid,uuid,jsonb,text,integer) from public, anon, authenticated;
grant execute on function public.staff_update_class_details(uuid,uuid,jsonb,text,integer) to service_role;
commit;
