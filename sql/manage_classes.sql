-- Additive schema only. Does not modify any existing class or booking.
begin;
create table if not exists public."ClassChangeLog" (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public."Classes"(id),
  actor_auth_user_id uuid not null,
  before_values jsonb not null,
  after_values jsonb not null,
  changed_at timestamptz not null default now()
);
alter table public."ClassChangeLog" enable row level security;
revoke all on public."ClassChangeLog" from anon, authenticated;
grant all on public."ClassChangeLog" to service_role;

create or replace function public.staff_class_schedule_list(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists(select 1 from web_accounts where auth_user_id=p_actor and lower(trim(role)) in ('admin','coach')) then raise exception 'Staff access required'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',c.id,'className',c."className",'weekday',c.weekday,'startTime',c."startTime",'endTime',c."endTime",
    'durationMinutes',c."durationMinutes",'capacity',c.capacity,'isCompetitionClass',c."isCompetitionClass",
    'activeBookings',(select count(*) from "Bookings" where "classId"=c.id and status in ('active','confirmed','current')),
    'reservedPlaces',(select count(*) from "ClassBookingGroupItems" i join "ClassBookingGroups" g on g.id=i."bookingGroupId" where i."classId"=c.id and i.status='pending' and g.status='pending' and g."holdExpiresAt">now())
  ) order by c.weekday,c."startTime",c.id) from "Classes" c),'[]'::jsonb);
end $$;
revoke all on function public.staff_class_schedule_list(uuid) from public, anon, authenticated;
grant execute on function public.staff_class_schedule_list(uuid) to service_role;

create or replace function public.staff_update_class_schedule(
  p_actor uuid, p_class_id uuid, p_expected jsonb,
  p_weekday text, p_start_time text, p_end_time text, p_capacity integer
) returns void language plpgsql security definer set search_path = public as $$
declare cls public."Classes"%rowtype; previous jsonb; following jsonb; occupied integer;
  start_minutes integer; end_minutes integer;
begin
  if not exists(select 1 from web_accounts where auth_user_id=p_actor and lower(trim(role)) in ('admin','coach')) then
    raise exception 'Staff access required';
  end if;
  select * into cls from "Classes" where id=p_class_id for update;
  if not found then raise exception 'Class not found'; end if;
  previous := jsonb_build_object('weekday',cls.weekday,'startTime',cls."startTime",'endTime',cls."endTime",'durationMinutes',cls."durationMinutes",'capacity',cls.capacity);
  if previous is distinct from p_expected then raise exception 'This class has changed. Refresh the class list before saving.'; end if;
  if p_weekday is null or p_weekday not in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday') then raise exception 'Choose a valid weekday.'; end if;
  if p_start_time is null or p_end_time is null or p_start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p_end_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Enter valid start and end times.'; end if;
  start_minutes := split_part(p_start_time,':',1)::integer*60+split_part(p_start_time,':',2)::integer;
  end_minutes := split_part(p_end_time,':',1)::integer*60+split_part(p_end_time,':',2)::integer;
  if end_minutes<=start_minutes then raise exception 'The end time must be after the start time on the same day.'; end if;
  if cls."durationMinutes" is null or end_minutes-start_minutes<>cls."durationMinutes" then raise exception 'Class duration cannot change. Keep the existing class length.'; end if;
  if p_capacity is not null and p_capacity<0 then raise exception 'Capacity must be zero or greater.'; end if;
  select (select count(*) from "Bookings" where "classId"=p_class_id and status in ('active','confirmed','current'))
    +(select count(*) from "ClassBookingGroupItems" i join "ClassBookingGroups" g on g.id=i."bookingGroupId"
      where i."classId"=p_class_id and i.status='pending' and g.status='pending' and g."holdExpiresAt">now()) into occupied;
  if p_capacity is not null and p_capacity<occupied then raise exception 'Capacity cannot be below the % booked or reserved places.', occupied; end if;
  following := jsonb_build_object('weekday',p_weekday,'startTime',p_start_time,'endTime',p_end_time,'durationMinutes',cls."durationMinutes",'capacity',p_capacity);
  if following=previous then return; end if;
  update "Classes" set weekday=p_weekday,"startTime"=p_start_time,"endTime"=p_end_time,capacity=p_capacity where id=p_class_id;
  insert into "ClassChangeLog"(class_id,actor_auth_user_id,before_values,after_values) values(p_class_id,p_actor,previous,following);
end $$;
revoke all on function public.staff_update_class_schedule(uuid,uuid,jsonb,text,text,text,integer) from public, anon, authenticated;
grant execute on function public.staff_update_class_schedule(uuid,uuid,jsonb,text,text,text,integer) to service_role;
commit;
