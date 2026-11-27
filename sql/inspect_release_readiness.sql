-- Read-only release audit. Does not execute billing RPCs or expose customer data.
with expected_tables(name) as (values
 ('Bookings'),('Children'),('ClassBookingGroups'),('ClassBookingGroupItems'),
 ('CompetitionBookingDrafts'),('BillingOperationLocks'),('AccountChangeEmails'),
 ('BookingSubscriptionLinkAudit'),('ClassChangeLog')),
expected_functions(name) as (values
 ('claim_billing_operation'),('archive_customer_child'),('finalize_competition_addition'),
 ('finalize_recreational_addition'),('create_recreational_class_booking_hold'),
 ('create_competition_class_booking_hold'),('claim_account_change_email'),
 ('staff_class_schedule_list'),('staff_update_class_details'),('link_booking_stripe_subscription'))
select jsonb_build_object(
 'missing_tables',(select coalesce(jsonb_agg(name),'[]') from expected_tables where to_regclass(format('public.%I',name)) is null),
 'missing_functions',(select coalesce(jsonb_agg(name),'[]') from expected_functions e where not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=e.name)),
 'publicly_executable_server_functions',(select coalesce(jsonb_agg(p.proname),'[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in(select name from expected_functions) and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE'))),
 'receipt_columns',(select count(*) from information_schema.columns where table_schema='public' and table_name='ClassBookingGroups' and column_name in ('additionJoiningAmount','additionMonthlyAmount','additionCurrency','additionRenewalAt')),
 'booked_duration_present',exists(select 1 from information_schema.columns where table_schema='public' and table_name='Bookings' and column_name='bookedDurationMinutes'),
 'child_archive_present',exists(select 1 from information_schema.columns where table_schema='public' and table_name='Children' and column_name='archivedAt'),
 'card_email_allowed',exists(select 1 from pg_constraint where conrelid='public."AccountChangeEmails"'::regclass and pg_get_constraintdef(oid) like '%card-updated%'),
 'subscription_group_indexes',(select jsonb_agg(indexname) from pg_indexes where schemaname='public' and tablename='ClassBookingGroups' and indexname in ('idx_class_booking_groups_subscription','uniq_class_booking_groups_initial_subscription')),
 'email_recovery_job',(select jsonb_build_object('active',active,'schedule',schedule) from cron.job where jobname='retry_account_change_emails_every_five_minutes'),
 'email_recovery_http_requests',(select count(*) from maintenance.account_email_recovery_requests),
 'email_outbox_counts',(select coalesce(jsonb_agg(to_jsonb(s)),'[]') from (select livemode,status,count(*) as records from public."AccountChangeEmails" group by livemode,status) s)
) as readiness;
