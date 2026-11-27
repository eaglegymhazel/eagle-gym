-- Local migration for review; no customer data is changed here.
-- Release prerequisites:
-- 1. Review/apply this migration before enabling subscription mutations.
--    Also apply class_booking_groups_subscription_additions.sql: historical
--    global subscription uniqueness must not reject later add-class groups.
-- 2. Configure APP_URL and the existing TEST/LIVE COMP/REC keys and webhook secrets.
-- 3. Preconfigure competition test prices tagged bookingType=competition,
--    hoursPerWeek=<hours>, pricingYear=<current season>, with amounts matching
--    CompetitionPricing. Previews never create prices or use a live catalog.
--    COMPETITION_PRICING_YEAR optionally overrides the September season boundary.
-- 4. Deliver checkout.session.completed, invoice.paid, invoice.payment_failed,
--    customer.subscription.deleted, customer.subscription.updated,
--    subscription_schedule.updated/released/completed and checkout.session.expired
--    to the existing signed webhook endpoint. Initial checkout holds remain
--    reserved until signed completion/expiry (not merely a local timestamp).
-- 4a. Configure a strong CRON_SECRET and schedule authenticated GET requests to
--     /api/cron/cancellations every 15 minutes (vercel.json supplies the schedule
--     for a compatible Vercel plan). Alert on HTTP 503/non-2xx AND missing runs.
--     This recovery job checks both LIVE accounts only in production. Local
--     testing requires CANCELLATION_RECONCILIATION_TEST_ACCOUNT_ID and TEST keys.
--     It does not cancel subscriptions or charge cards; it reconciles bookings
--     with confirmed Stripe cancellations and existing class-change schedules.
--     Resolve every ownership/resource/configuration failure before release;
--     missing Stripe records are never interpreted as a cancelled subscription.
-- 5. Reconcile ambiguous failures before releasing a BillingOperationLocks row:
--    inspect its subscription, latest invoice and pendingBookingGroupId; retry
--    the original paid invoice webhook for paid additions. Do not expire paid
--    holds (holdExpiresAt=infinity), issue a second charge, or release a lock
--    until payment and booking state have been established. No automated rollback
--    guesses at a failed network request's outcome. Card setup webhooks reuse
--    their operation token, so delivery retries can finish a previous attempt.
begin;
create table if not exists public."BillingOperationLocks" (
  subscription_id text primary key,
  account_id uuid not null references public."Accounts"(id),
  token uuid not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public."BillingOperationLocks" enable row level security;
revoke all on public."BillingOperationLocks" from anon, authenticated;
grant all on public."BillingOperationLocks" to service_role;
create or replace function public.claim_billing_operation(p_account_id uuid, p_subscription_id text, p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare claimed integer;
begin
  if not exists (select 1 from "Bookings" where "accountId" = p_account_id and "stripeSubscriptionId" = p_subscription_id and status = 'active') then return false; end if;
  insert into "BillingOperationLocks"(subscription_id, account_id, token) values (p_subscription_id, p_account_id, p_token)
    on conflict (subscription_id) do update set token = excluded.token, active = true, updated_at = now(), account_id = excluded.account_id
    where "BillingOperationLocks".active = false or "BillingOperationLocks".token = excluded.token;
  get diagnostics claimed = row_count;
  return claimed = 1;
end $$;
revoke all on function public.claim_billing_operation(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.claim_billing_operation(uuid,text,uuid) to service_role;

-- New bookings and holds lock the child row, serializing them with archival.
create or replace function public.guard_booking_child_archive()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform 1 from "Children" where id = new."childId" and coalesce("isArchived", false) = false for update;
  if not found then raise exception 'This child is archived or unavailable'; end if;
  return new;
end $$;
revoke all on function public.guard_booking_child_archive() from public, anon, authenticated;
create or replace trigger booking_archive_guard before insert or update of "childId", status on public."Bookings" for each row execute function public.guard_booking_child_archive();
create or replace trigger class_hold_archive_guard before insert or update of "childId" on public."ClassBookingGroups" for each row execute function public.guard_booking_child_archive();
create or replace trigger camp_archive_guard before insert or update of "childId", status on public."SummerCampBookings" for each row execute function public.guard_booking_child_archive();
create or replace trigger camp_hold_archive_guard before insert or update of "childId" on public."SummerCampBookingGroups" for each row execute function public.guard_booking_child_archive();

create or replace function public.archive_customer_child(p_account_id uuid, p_child_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform 1 from "Children" where id = p_child_id and "accountId" = p_account_id for update;
  if not found then raise exception 'Child not found for this account'; end if;
  -- Recurring classes have no individual dated occurrences. Every nonterminal
  -- booking, including a future startDate, blocks archival conservatively.
  if exists (select 1 from "Bookings" where "childId" = p_child_id and coalesce(status, '') not in ('cancelled','canceled','expired','completed','failed'))
    or exists (select 1 from "ClassBookingGroups" where "childId" = p_child_id and status = 'pending' and ("holdExpiresAt" is null or "holdExpiresAt" > now()))
    or exists (select 1 from "SummerCampBookings" where "childId" = p_child_id and "campDate" >= (now() at time zone 'Europe/London')::date and status in ('active','pending'))
    or exists (select 1 from "SummerCampBookingGroups" where "childId" = p_child_id and status = 'pending' and ("holdExpiresAt" is null or "holdExpiresAt" > now())) then return false;
  end if;
  update "Children" set "isArchived" = true, "archivedAt" = coalesce("archivedAt", now()) where id = p_child_id and "accountId" = p_account_id;
  return true;
end $$;
revoke all on function public.archive_customer_child(uuid,uuid) from public, anon, authenticated;
grant execute on function public.archive_customer_child(uuid,uuid) to service_role;

-- All added classes commit together. Retried paid invoices cannot duplicate
-- bookings, and a database failure leaves the held capacity available to retry.
create or replace function public.finalize_competition_addition(p_group_id uuid, p_subscription_id text, p_customer_id text)
returns void language plpgsql security definer set search_path = public as $$
declare grp public."ClassBookingGroups"%rowtype;
begin
  select * into grp from "ClassBookingGroups" where id = p_group_id for update;
  if not found then raise exception 'Booking hold not found'; end if;
  if grp.status = 'paid' then return; end if;
  if grp.status <> 'pending' or grp."bookingType" <> 'competition' or grp."stripeSubscriptionId" is distinct from p_subscription_id or grp."stripeCustomerId" is distinct from p_customer_id then
    raise exception 'Booking hold does not match the paid subscription';
  end if;
  if not exists (select 1 from "ClassBookingGroupItems" where "bookingGroupId" = grp.id and status = 'pending') then raise exception 'No held classes'; end if;
  if exists (select 1 from "ClassBookingGroupItems" i join "Bookings" b on b."childId" = i."childId" and b."classId" = i."classId" and b.status = 'active'
      where i."bookingGroupId" = grp.id and i.status = 'pending') then raise exception 'A held class is already booked'; end if;
  insert into "Bookings" ("childId", "classId", "accountId", "startDate", status, "autoRenew", "stripeSubscriptionId", "stripeCustomerId", "billingGroupId", "bookingType", "autoRenewConsent", "updatedAt", "bookedDurationMinutes")
    select grp."childId", i."classId", grp."accountId", (now() at time zone 'Europe/London')::date, 'active', true,
      p_subscription_id, p_customer_id, grp.id, 'competition', true, now(), i."bookedDurationMinutes"
      from "ClassBookingGroupItems" i where i."bookingGroupId" = grp.id and i.status = 'pending';
  update "ClassBookingGroupItems" set status = 'finalized', updated_at = now() where "bookingGroupId" = grp.id and status = 'pending';
  update "ClassBookingGroups" set status = 'paid', "paidAt" = now(), updated_at = now() where id = grp.id;
end $$;
revoke all on function public.finalize_competition_addition(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finalize_competition_addition(uuid,text,text) to service_role;
commit;
