-- Prepare the five-minute email retry scheduler WITHOUT activating it.
-- Cancellation recovery remains the separately approved daily Vercel job.
begin;
create extension if not exists pg_net with schema extensions;
create schema if not exists maintenance;
grant usage on schema maintenance to service_role;

create table if not exists maintenance.account_email_recovery_requests (
  request_id bigint primary key,
  requested_at timestamptz not null default statement_timestamp()
);
alter table maintenance.account_email_recovery_requests enable row level security;
revoke all on maintenance.account_email_recovery_requests from public, anon, authenticated;
grant select on maintenance.account_email_recovery_requests to service_role;

create or replace function maintenance.request_account_email_recovery()
returns bigint language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare token text; request_id bigint;
begin
  select decrypted_secret into token from vault.decrypted_secrets where name='account_email_recovery_cron_secret';
  if token is null or length(token)<32 then raise exception 'Email recovery secret is not configured'; end if;
  select net.http_get(
    url := 'https://www.eaglegymnastics.co.uk/api/cron/account-emails',
    headers := jsonb_build_object('Authorization', 'Bearer '||token),
    timeout_milliseconds := 270000
  ) into request_id;
  insert into maintenance.account_email_recovery_requests(request_id) values(request_id);
  delete from maintenance.account_email_recovery_requests where requested_at<statement_timestamp()-interval '30 days';
  return request_id;
end $$;
revoke all on function maintenance.request_account_email_recovery() from public, anon, authenticated;
grant execute on function maintenance.request_account_email_recovery() to service_role;

-- Service-only configuration through the existing authenticated database client.
-- The secret is sent as an RPC parameter; never place it in the cron command.
create or replace function public.configure_account_email_recovery_secret(p_secret text)
returns void language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare secret_id uuid;
begin
  if exists(select 1 from cron.job where jobname='retry_account_change_emails_every_five_minutes' and active) then
    raise exception 'Pause email recovery before changing its secret';
  end if;
  if p_secret is null or length(p_secret)<32 then raise exception 'A strong recovery secret is required'; end if;
  select id into secret_id from vault.secrets where name='account_email_recovery_cron_secret';
  if secret_id is null then
    perform vault.create_secret(p_secret,'account_email_recovery_cron_secret','Protected account email recovery endpoint');
  else
    perform vault.update_secret(secret_id,p_secret);
  end if;
end $$;
revoke all on function public.configure_account_email_recovery_secret(text) from public, anon, authenticated;
grant execute on function public.configure_account_email_recovery_secret(text) to service_role;

do $$ declare job_id bigint;
begin
  if exists(select 1 from cron.job where jobname='retry_account_change_emails_every_five_minutes' and active) then
    raise exception 'Email recovery is already active; refusing to restage it';
  end if;
  select cron.schedule('retry_account_change_emails_every_five_minutes','*/5 * * * *',
    'select maintenance.request_account_email_recovery();') into job_id;
  perform cron.alter_job(job_id,active:=false);
end $$;
commit;

-- AFTER an approved website release and endpoint authentication check ONLY:
-- select cron.alter_job(jobid,active:=true) from cron.job
--   where jobname='retry_account_change_emails_every_five_minutes';
-- Pause with the same command using active:=false.
-- Check HTTP results (cron success alone does not prove the HTTP request worked):
-- select r.request_id,r.requested_at,h.status_code,h.timed_out,h.error_msg
-- from maintenance.account_email_recovery_requests r
-- left join net._http_response h on h.id=r.request_id
-- order by r.requested_at desc limit 10;
