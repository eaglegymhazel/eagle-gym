-- Durable notifications for NEW customer actions only; no historical backfill.
create table if not exists public."AccountChangeEmails" (
  id uuid primary key,
  "accountId" uuid not null,
  livemode boolean not null,
  programme text not null check (programme in ('competition','recreational')),
  kind text not null check (kind in ('classes-added','class-cancelled','subscription-cancelled','class-restored','subscription-reactivated','card-updated')),
  proof jsonb not null,
  message jsonb not null,
  status text not null default 'pending' check (status in ('pending','sent','review','superseded')),
  "createdAt" timestamptz not null default now(),
  "nextAttemptAt" timestamptz not null default now(),
  "lockedUntil" timestamptz,
  "lockToken" uuid,
  "firstSendAt" timestamptz,
  attempts integer not null default 0,
  "sentAt" timestamptz,
  "providerId" text,
  "lastError" text
);
alter table public."AccountChangeEmails" enable row level security;
revoke all on public."AccountChangeEmails" from public, anon, authenticated;
grant select, insert, update, delete on public."AccountChangeEmails" to service_role;
create index if not exists account_change_emails_due on public."AccountChangeEmails" ("nextAttemptAt") where status='pending';

create or replace function public.claim_account_change_email(p_id uuid, p_token uuid)
returns setof public."AccountChangeEmails"
language sql security definer set search_path = public, pg_temp as $$
  update public."AccountChangeEmails"
  set "lockedUntil"=now()+interval '5 minutes', "lockToken"=p_token
  where id=p_id and status='pending' and "nextAttemptAt"<=now()
    and ("lockedUntil" is null or "lockedUntil"<now())
  returning *;
$$;
revoke all on function public.claim_account_change_email(uuid,uuid) from public, anon, authenticated;
grant execute on function public.claim_account_change_email(uuid,uuid) to service_role;
