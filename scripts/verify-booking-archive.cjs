// Install @electric-sql/pglite in %TEMP%/EagleGym-archive-qa first. This script
// never reads environment credentials or connects to Supabase/Stripe.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { PGlite } = require(path.join(os.tmpdir(), 'EagleGym-archive-qa/node_modules/@electric-sql/pglite'));
(async () => {
 const db = new PGlite();
 try {
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
   CREATE SCHEMA maintenance; CREATE SCHEMA cron;
   CREATE TABLE cron.job(jobid bigserial PRIMARY KEY,jobname text UNIQUE,schedule text,command text,username text DEFAULT current_user);
   CREATE FUNCTION cron.schedule(n text,s text,c text) RETURNS bigint LANGUAGE plpgsql AS $$DECLARE result bigint;BEGIN INSERT INTO cron.job(jobname,schedule,command) VALUES(n,s,c) ON CONFLICT(jobname) DO UPDATE SET schedule=s,command=c RETURNING jobid INTO result;RETURN result;END$$;
   CREATE FUNCTION cron.unschedule(n text) RETURNS boolean LANGUAGE plpgsql AS $$BEGIN DELETE FROM cron.job WHERE jobname=n;RETURN found;END$$;
   SELECT cron.schedule('archive_cancelled_bookings_daily','35 2 * * *','old unsafe command');
   SELECT cron.schedule('other_job','0 3 * * *','unrelated command');
   CREATE TABLE maintenance.job_logs(id bigserial,job_name text,run_at timestamptz DEFAULT now(),deleted_completed int,deleted_stale int);
   CREATE TABLE public."Bookings"(
    "childId" uuid,"classId" uuid,"startDate" date,"endDate" date,status text,
    "waitlistPosition" int,"autoRenew" boolean,"cancelledAt" timestamptz,"cancelReason" text,
    "notifiedOfRenewal" boolean,"stripeSubscriptionId" text,"stripeCustomerId" text,"billingGroupId" uuid,
    "priceAtbooking" bigint,id uuid PRIMARY KEY DEFAULT gen_random_uuid(),"accountId" uuid,
    "bookingType" text,"autoRenewConsent" boolean NOT NULL DEFAULT true,"updatedAt" timestamptz,created_at timestamptz DEFAULT now());
   CREATE TABLE public."BookingsArchive" AS SELECT b.*,now() AS "archivedAt" FROM public."Bookings" b WITH NO DATA;
   ALTER TABLE public."BookingsArchive" ALTER COLUMN "archivedAt" SET NOT NULL;
   ALTER TABLE public."Bookings" ADD COLUMN "bookedDurationMinutes" integer;
   CREATE TABLE public."WaitlistEntries"("bookingId" uuid REFERENCES public."Bookings"(id));
  `);
  const migration = fs.readFileSync(path.join(__dirname, '../sql/archive_ended_bookings_four_months.sql'), 'utf8');
  await db.exec(migration);
  const checks = await db.query(`WITH examples(label,status,cancelled,ends,asof,expected) AS (VALUES
    ('exact four months','cancelled','2026-07-26 12:00+01'::timestamptz,NULL::date,'2026-11-26 12:00+00'::timestamptz,true),
    ('one second too early','cancelled','2026-07-26 12:00+01',NULL,'2026-11-26 11:59:59+00',false),
    ('active old booking','active','2026-01-01 00:00+00',NULL,'2026-11-26 12:00+00',false),
    ('confirmed old booking','confirmed','2026-01-01 00:00+00',NULL,'2026-11-26 12:00+00',false),
    ('current old booking','current','2026-01-01 00:00+00',NULL,'2026-11-26 12:00+00',false),
    ('pending booking','pending','2026-01-01 00:00+00',NULL,'2026-11-26 12:00+00',false),
    ('unknown actual end','cancelled',NULL,NULL,'2026-11-26 12:00+00',false),
    ('inclusive end date','cancelled',NULL,'2026-07-26','2026-11-26 23:59:59+00',false),
    ('end date fully elapsed','cancelled',NULL,'2026-07-26','2026-11-27 00:00+00',true),
    ('later end wins','cancelled','2026-01-01 00:00+00','2026-10-01','2026-11-26 12:00+00',false),
    ('future cancellation end','cancelled','2027-01-23 12:00+00',NULL,'2026-11-26 12:00+00',false),
    ('month end clamps','cancelled','2026-10-31 12:00+00',NULL,'2027-02-28 12:00+00',true),
    ('leap February','cancelled','2027-10-31 12:00+00',NULL,'2028-02-29 12:00+00',true),
    ('alternate spelling',' CANCELED ','2026-01-01 00:00+00',NULL,'2026-11-26 12:00+00',true)
   ) SELECT label,expected,maintenance.booking_ready_for_archive(status,cancelled,ends,asof) AS actual FROM examples;`);
  for (const row of checks.rows) assert.equal(row.actual, row.expected, row.label);
  console.log('14 retention/date cases passed, including inclusive dates, month ends and UK DST.');
  const add = async (status, date, duration = 120) => (await db.query(`INSERT INTO public."Bookings"(status,"cancelledAt","stripeSubscriptionId","stripeCustomerId","bookedDurationMinutes","priceAtbooking") VALUES($1,$2,'sub_fixture','cus_fixture',$3,12020) RETURNING id`, [status, date, duration])).rows[0].id;
  const old = (await db.query(`SELECT now()-interval '5 months' AS value`)).rows[0].value;
  const recent = (await db.query(`SELECT now()-interval '1 month' AS value`)).rows[0].value;
  const eligible = await add('cancelled', old), active = await add('active', old), fresh = await add('cancelled', recent), unknown = await add('cancelled', null), linked = await add('cancelled', old);
  await db.query('INSERT INTO public."WaitlistEntries" VALUES($1)', [linked]);
  const dry = (await db.query('SELECT maintenance.archive_ended_bookings() AS result')).rows[0].result;
  assert.equal(dry.eligible, 1); assert.equal(dry.archived, 0);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM public."Bookings"')).rows[0].count, 5);
  const moved = (await db.query('SELECT maintenance.archive_ended_bookings(false) AS result')).rows[0].result;
  assert.equal(moved.archived, 1);
  const archived = (await db.query('SELECT * FROM public."BookingsArchive" WHERE id=$1', [eligible])).rows[0];
  assert.equal(archived.bookedDurationMinutes, 120); assert.equal(archived.stripeSubscriptionId, 'sub_fixture'); assert.equal(archived.priceAtbooking, 12020); assert(archived.archivedAt);
  for (const id of [active, fresh, unknown, linked]) assert.equal((await db.query('SELECT count(*)::int AS count FROM public."Bookings" WHERE id=$1', [id])).rows[0].count, 1);
  assert.equal((await db.query('SELECT maintenance.archive_ended_bookings(false) AS result')).rows[0].result.archived, 0);
  // A failed archive insert must leave its original booking intact.
  const rollback = await add('cancelled', old, 180);
  await db.exec('ALTER TABLE public."BookingsArchive" ADD CONSTRAINT archive_test_failure CHECK ("bookedDurationMinutes" <> 180)');
  await assert.rejects(db.query('SELECT maintenance.archive_ended_bookings(false)'), /archive_test_failure/);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM public."Bookings" WHERE id=$1', [rollback])).rows[0].count, 1);
  await db.exec('ALTER TABLE public."BookingsArchive" DROP CONSTRAINT archive_test_failure');
  // A future field must not disappear silently from history, even if both
  // tables acquire it before the explicit archival column list is updated.
  await db.exec('ALTER TABLE public."Bookings" ADD COLUMN future_field text; ALTER TABLE public."BookingsArchive" ADD COLUMN future_field text');
  await assert.rejects(db.query('SELECT maintenance.archive_ended_bookings(false)'), /columns differ/);
  await db.exec('ALTER TABLE public."Bookings" DROP COLUMN future_field; ALTER TABLE public."BookingsArchive" DROP COLUMN future_field');
  await db.exec(migration); // Replacement is safe to reapply, with one new job.
  const jobs = (await db.query('SELECT jobname FROM cron.job ORDER BY jobname')).rows.map(r => r.jobname);
  assert.deepEqual(jobs, ['archive_ended_bookings_after_four_months_daily', 'other_job']);
  await db.query('SELECT maintenance.archive_cancelled_bookings()');
  assert.equal((await db.query('SELECT count(*)::int AS count FROM public."Bookings" WHERE id=$1', [rollback])).rows[0].count, 0);
  console.log('Dry-run, full-field preservation, active/recent/reference protections, atomic rollback, schema-drift failure, repeat runs and cron replacement passed.');
 } finally { await db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
