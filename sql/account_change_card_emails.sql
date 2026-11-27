-- Extend the existing outbox without queuing historical card updates.
alter table public."AccountChangeEmails"
  drop constraint if exists "AccountChangeEmails_kind_check";
alter table public."AccountChangeEmails"
  add constraint "AccountChangeEmails_kind_check"
  check (kind in ('classes-added','class-cancelled','subscription-cancelled','class-restored','subscription-reactivated','card-updated'));
