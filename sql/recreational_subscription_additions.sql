-- Adds atomic paid-booking finalization for recreational quantity updates.
begin;
create or replace function public.finalize_recreational_addition(p_group_id uuid, p_subscription_id text, p_customer_id text)
returns void language plpgsql security definer set search_path = public as $$
declare grp public."ClassBookingGroups"%rowtype;
begin
  select * into grp from "ClassBookingGroups" where id = p_group_id for update;
  if not found then raise exception 'Booking hold not found'; end if;
  if grp.status = 'paid' then return; end if;
  if grp.status <> 'pending' or grp."bookingType" <> 'recreational' or grp."stripeSubscriptionId" is distinct from p_subscription_id or grp."stripeCustomerId" is distinct from p_customer_id then
    raise exception 'Booking hold does not match the paid subscription';
  end if;
  if not exists (select 1 from "ClassBookingGroupItems" where "bookingGroupId" = grp.id and status = 'pending') then raise exception 'No held classes'; end if;
  if exists (select 1 from "ClassBookingGroupItems" i join "Bookings" b on b."childId" = i."childId" and b."classId" = i."classId" and b.status = 'active'
      where i."bookingGroupId" = grp.id and i.status = 'pending') then raise exception 'A held class is already booked'; end if;
  insert into "Bookings" ("childId", "classId", "accountId", "startDate", status, "autoRenew", "stripeSubscriptionId", "stripeCustomerId", "billingGroupId", "bookingType", "autoRenewConsent", "updatedAt", "bookedDurationMinutes")
    select grp."childId", i."classId", grp."accountId", (now() at time zone 'Europe/London')::date, 'active', true,
      p_subscription_id, p_customer_id, grp.id, 'recreational', true, now(), coalesce(i."bookedDurationMinutes", c."durationMinutes")
      from "ClassBookingGroupItems" i join "Classes" c on c.id = i."classId" where i."bookingGroupId" = grp.id and i.status = 'pending';
  update "ClassBookingGroupItems" set status = 'finalized', updated_at = now() where "bookingGroupId" = grp.id and status = 'pending';
  update "ClassBookingGroups" set status = 'paid', "paidAt" = now(), updated_at = now() where id = grp.id;
end $$;
revoke all on function public.finalize_recreational_addition(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finalize_recreational_addition(uuid,text,text) to service_role;
commit;
